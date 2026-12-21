import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { OffpeakRuntime } from '../lib/runtime.js'

const SESSION = 'session-1'
const ROUTE = { provider: 'opencode-go', model: 'deepseek-v4.1-flash' }
// Monday 2026-12-21: utc-peak for 09:00-12:00 and 14:00-18:00 Asia/Shanghai.
const PEAK_START = Date.parse('2026-12-21T09:07:21+08:00')
const NOON_RELEASE = Date.parse('2026-12-21T12:00:30+08:00')
const EVENING_AFTER = Date.parse('2026-12-21T19:05:00+08:00')
const LATE_NIGHT = Date.parse('2026-12-21T23:24:00+08:00')
const NEXT_PEAK_WARMUP = Date.parse('2026-12-22T08:59:30+08:00')

const COST_STATE = {
  config: {
    peakEnabled: true,
    peakWindows: [{ start: 1, end: 4 }, { start: 6, end: 10 }],
    peakHolidays: [],
    peakEffectiveAt: '2026-08-01T00:00:00Z',
    prices: {
      providers: {
        'opencode-go': {
          models: {
            'deepseek-v4.1-flash': { billingMode: 'utc-peak' },
            'glm-5.3': { billingMode: 'flat' },
          },
        },
      },
    },
  },
}

function tempFile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-offpeak-recovery-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return path.join(dir, 'state.json')
}

function makeAgent(route = ROUTE) {
  const followups = []
  const idleWaiters = []
  const agent = {
    id: SESSION,
    status: 'idle',
    options: route,
    session: {
      id: SESSION,
      header: { id: SESSION, createdAt: 1, origin: 'root' },
      requestHeader: () => ({ config: route }),
    },
    model: { current: () => route },
    followup(message) { followups.push(message) },
    whenIdle() { return new Promise((resolve) => idleWaiters.push(resolve)) },
  }
  return {
    agent,
    followups,
    idleWaiterCount: () => idleWaiters.length,
    releaseIdle() {
      agent.status = 'idle'
      for (const resolve of idleWaiters.splice(0)) resolve()
    },
  }
}

function newRuntime(t, file, { now, live = new Map(), controller } = {}) {
  const clock = { now }
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    get(name) {
      if (name === 'costMeter') return { getState: async () => COST_STATE }
      if (name === 'sessionController') return controller?.current
      return undefined
    },
    agents: { get: (id) => live.get(id), list: () => [...live.values()] },
  }
  const runtime = new OffpeakRuntime(ctx, {}, { statePath: file, now: () => clock.now })
  t.after(() => runtime.dispose())
  return { runtime, clock, live, controller }
}

async function parkAtPeak(runtime) {
  await runtime.updateSettings({ masterEnabled: true })
  await runtime.setSessionEnabled(SESSION, true)
  const payload = {
    agent: { session: { id: SESSION } },
    messages: [],
    turn: 3,
    step: 2,
    signal: new AbortController().signal,
    modelSelection: ROUTE,
  }
  const decision = await runtime.preStep(payload, async () => ({ kind: 'enter', messages: [] }))
  assert.deepEqual(decision, { kind: 'reject' })
  const entry = runtime.state.parking[SESSION]
  assert.equal(entry.suspended, true)
  assert.equal(entry.provider, 'opencode-go')
  assert.equal(entry.model, 'deepseek-v4.1-flash')
}

async function until(check, tries = 200) {
  for (let i = 0; i < tries; i += 1) {
    if (check()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('condition was not reached')
}

function flush() {
  return new Promise((resolve) => setImmediate(resolve))
}

test('a turn parked at 09:07:21 waits for the same-day 12:00:30 release boundary, not the next peak', async (t) => {
  const file = tempFile(t)
  const env = newRuntime(t, file, { now: PEAK_START })
  await env.runtime.start()
  await parkAtPeak(env.runtime)

  const expectedDelay = NOON_RELEASE - PEAK_START + 50
  const delay = env.runtime._parkingWakeDelay(PEAK_START)
  // nextGateChange refines its boundary to within one second.
  assert.ok(delay >= expectedDelay - 1000 && delay <= expectedDelay + 1500, `delay=${delay}`)
  assert.equal(env.runtime.parkingTimer?._idleTimeout, delay)
  assert.ok(expectedDelay < NEXT_PEAK_WARMUP - PEAK_START)

  const snapshot = await env.runtime.sessionSnapshot(SESSION)
  assert.equal(snapshot.parking.blockedNow, true)
  assert.equal(snapshot.parking.state, 'waiting')
  assert.ok(snapshot.parking.releaseAt >= NOON_RELEASE && snapshot.parking.releaseAt <= NOON_RELEASE + 1000)

  // A stale parking item observed at 23:24 is already past the gate: retry
  // soon instead of scheduling the next morning's peak start.
  assert.equal(env.runtime._parkingWakeDelay(LATE_NIGHT), 30_000)
  env.clock.now = LATE_NIGHT
  env.runtime._scheduleParkingWake()
  assert.equal(env.runtime.parkingTimer?._idleTimeout, 30_000)
})

test('a host restarted at 23:24 resumes a cold parked session through sessionController', async (t) => {
  const file = tempFile(t)
  const first = newRuntime(t, file, { now: PEAK_START })
  await first.runtime.start()
  await parkAtPeak(first.runtime)
  first.runtime.dispose()

  const restored = makeAgent()
  const live = new Map()
  const controller = {
    current: {
      calls: 0,
      async resolveAgent(sessionId) {
        this.calls += 1
        assert.equal(sessionId, SESSION)
        live.set(SESSION, restored.agent)
        return { agent: restored.agent }
      },
    },
  }
  const second = newRuntime(t, file, { now: LATE_NIGHT, live, controller })
  await second.runtime.start()
  await until(() => restored.followups.length > 0)
  await flush()

  assert.equal(controller.current.calls, 1)
  assert.equal(restored.followups.length, 1)
  assert.match(restored.followups[0].content[0].text, /峰停谷续/)
  assert.equal(second.runtime.state.parking[SESSION], undefined)
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).parking, {})
  assert.equal(second.runtime.parkingTimer, null)
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(restored.followups.length, 1)
})

test('a host stopped across both valley periods still resumes after a late-evening restart', async (t) => {
  const file = tempFile(t)
  const first = newRuntime(t, file, { now: PEAK_START })
  await first.runtime.start()
  await parkAtPeak(first.runtime)
  first.runtime.dispose()

  const restored = makeAgent()
  const live = new Map()
  const controller = {
    current: {
      async resolveAgent() {
        live.set(SESSION, restored.agent)
        return { agent: restored.agent }
      },
    },
  }
  const second = newRuntime(t, file, { now: EVENING_AFTER, live, controller })
  await second.runtime.start()
  await until(() => restored.followups.length > 0)
  assert.equal(restored.followups.length, 1)
  assert.equal(second.runtime.state.parking[SESSION], undefined)
})

test('a running agent is released only after it becomes idle at the boundary', async (t) => {
  const file = tempFile(t)
  const env = newRuntime(t, file, { now: PEAK_START })
  await env.runtime.start()
  await parkAtPeak(env.runtime)

  const restored = makeAgent()
  restored.agent.status = 'running'
  env.live.set(SESSION, restored.agent)
  env.clock.now = NOON_RELEASE
  await env.runtime._reconcileParking('parking-boundary')
  await flush()

  assert.equal(restored.followups.length, 0)
  assert.ok(env.runtime.state.parking[SESSION])
  assert.equal(env.runtime.parkingIdleWaits.get(SESSION), restored.agent)
  assert.equal(restored.idleWaiterCount(), 1)

  // Another boundary reconcile while the agent is still running must not
  // register a second whenIdle callback.
  await env.runtime._reconcileParking('parking-boundary')
  await flush()
  assert.equal(restored.idleWaiterCount(), 1)

  restored.releaseIdle()
  await until(() => restored.followups.length === 1)
  assert.equal(env.runtime.state.parking[SESSION], undefined)
})

test('concurrent startup, agent/created, policy and boundary triggers deliver the resume once', async (t) => {
  const file = tempFile(t)
  const first = newRuntime(t, file, { now: PEAK_START })
  await first.runtime.start()
  await parkAtPeak(first.runtime)
  first.runtime.dispose()

  const restored = makeAgent()
  const live = new Map()
  let releaseResolve
  let calls = 0
  const controller = {
    current: {
      resolveAgent() {
        calls += 1
        return new Promise((resolve) => {
          releaseResolve = () => {
            live.set(SESSION, restored.agent)
            resolve({ agent: restored.agent })
          }
        })
      },
    },
  }
  const second = newRuntime(t, file, { now: LATE_NIGHT, live, controller })
  const starting = second.runtime.start()
  second.runtime.onAgentCreated(restored.agent)
  const a = second.runtime._reconcileParking('concurrent-a')
  const b = second.runtime._reconcileParking('concurrent-b')
  const c = second.runtime._reconcileParking('concurrent-c')
  await flush()
  await flush()
  assert.equal(calls, 1)
  releaseResolve()
  await Promise.all([starting, a, b, c])
  await flush()

  assert.equal(calls, 1)
  assert.equal(restored.followups.length, 1)
  assert.equal(second.runtime.state.parking[SESSION], undefined)
})

test('a missing sessionController or a failed resume keeps the parking record and retries after 30s', async (t) => {
  const file = tempFile(t)
  const first = newRuntime(t, file, { now: PEAK_START })
  await first.runtime.start()
  await parkAtPeak(first.runtime)
  first.runtime.dispose()

  const controller = { current: undefined }
  const second = newRuntime(t, file, { now: LATE_NIGHT, controller })
  await second.runtime.start()
  await flush()

  assert.ok(second.runtime.state.parking[SESSION])
  let snapshot = await second.runtime.sessionSnapshot(SESSION)
  assert.equal(snapshot.parking.parked, true)
  assert.equal(snapshot.parking.blockedNow, false)
  assert.equal(snapshot.parking.state, 'error')
  assert.match(snapshot.parking.error, /sessionController/)
  assert.equal(snapshot.parking.releaseAt, null)
  assert.equal(second.runtime._parkingWakeDelay(LATE_NIGHT), 30_000)
  assert.equal(second.runtime.parkingTimer?._idleTimeout, 30_000)

  // A failing resolveAgent has the same retryable error state.
  controller.current = { async resolveAgent() { return { error: { message: 'writer-held' } } } }
  await second.runtime._reconcileParking('retry')
  snapshot = await second.runtime.sessionSnapshot(SESSION)
  assert.equal(snapshot.parking.state, 'error')
  assert.match(snapshot.parking.error, /writer-held/)
  assert.equal(second.runtime.state.parking[SESSION].suspended, true)

  // When the service becomes available the same record is restored.
  const restored = makeAgent()
  controller.current = { async resolveAgent() { return { agent: restored.agent } } }
  await second.runtime._reconcileParking('retry')
  assert.equal(restored.followups.length, 1)
  assert.equal(second.runtime.state.parking[SESSION], undefined)
})

test('switching the live route to a flat model releases a parked turn even during peak', async (t) => {
  const file = tempFile(t)
  const env = newRuntime(t, file, { now: PEAK_START })
  await env.runtime.start()
  await parkAtPeak(env.runtime)

  const restored = makeAgent()
  restored.agent.model = { current: () => ({ provider: 'opencode-go', model: 'glm-5.3' }) }
  env.live.set(SESSION, restored.agent)
  await env.runtime._reconcileParking('route-changed')

  assert.equal(restored.followups.length, 1)
  assert.equal(env.runtime.state.parking[SESSION], undefined)
})

test('agent/status idle re-checks a parked session after a running agent settles', async (t) => {
  const file = tempFile(t)
  const env = newRuntime(t, file, { now: PEAK_START })
  await env.runtime.start()
  await parkAtPeak(env.runtime)

  const restored = makeAgent()
  restored.agent.status = 'running'
  env.live.set(SESSION, restored.agent)
  env.clock.now = NOON_RELEASE
  await env.runtime._reconcileParking('parking-boundary')
  await flush()
  assert.equal(restored.followups.length, 0)

  restored.agent.status = 'idle'
  env.runtime.onAgentStatus({ agent: restored.agent, status: 'idle' })
  await until(() => restored.followups.length === 1)
  assert.equal(env.runtime.state.parking[SESSION], undefined)
})
