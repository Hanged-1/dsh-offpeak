import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { OffpeakRuntime } from '../lib/runtime.js'

const PEAK = Date.parse('2026-09-24T10:00:00+08:00')
const LUNCH_OPEN = Date.parse('2026-09-24T12:00:31+08:00')
const VALLEY = Date.parse('2026-09-24T12:30:00+08:00')

function tempState() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-offpeak-test-'))
  return { dir, file: path.join(dir, 'state.json') }
}

function makeRuntime(t, { now = PEAK, costMeter, agents } = {}) {
  const temp = tempState()
  t.after(() => fs.rmSync(temp.dir, { recursive: true, force: true }))
  const clock = { now }
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    get(name) { return name === 'costMeter' ? costMeter : undefined },
    agents,
  }
  const runtime = new OffpeakRuntime(ctx, {}, { statePath: temp.file, now: () => clock.now })
  t.after(() => runtime.dispose())
  return { runtime, clock, file: temp.file }
}

function counterNext() {
  const state = { calls: 0 }
  const next = () => {
    state.calls += 1
    return (async function* () {
      yield { type: 'text-delta', index: 0, text: 'ok' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    })()
  }
  return { state, next }
}

function makeAgent(sessionId, route = { provider: 'deepseek-official', model: 'deepseek-chat' }) {
  const followups = []
  const agent = {
    id: sessionId,
    status: 'idle',
    options: route,
    session: {
      id: sessionId,
      header: { id: sessionId, createdAt: Date.now(), origin: 'root' },
      requestHeader: () => ({ config: route }),
    },
    model: { current: () => route },
    followup(message) { followups.push(message) },
    cancel() { throw new Error('safe-point parking must not cancel an active stream') },
  }
  return { agent, followups }
}

function preStepPayload(agent, { sessionId = agent.session.id, step = 1, messages = [], route } = {}) {
  return {
    agent,
    messages,
    turn: 1,
    step,
    signal: new AbortController().signal,
    modelSelection: route ?? agent.model.current(),
  }
}

async function isPending(promise) {
  let resolved = false
  promise.then(() => { resolved = true }, () => { resolved = true })
  await new Promise((resolve) => setTimeout(resolve, 25))
  return !resolved
}

test('peak wait holds next(), then sends the original request once after the boundary', async (t) => {
  const { runtime, clock } = makeRuntime(t)
  await runtime.start()
  await runtime.updateSettings({ masterEnabled: true, ruleSource: 'builtin' })
  await runtime.setSessionEnabled('session-1', true)
  const { state, next } = counterNext()
  const iterable = runtime.intercept({
    provider: 'deepseek-official', model: 'deepseek-flash', sessionId: 'session-1', purpose: 'chat',
    signal: new AbortController().signal,
  }, next)
  const pending = iterable[Symbol.asyncIterator]().next()
  assert.equal(await isPending(pending), true)
  assert.equal(state.calls, 0)
  assert.equal(runtime.waiters.size, 1)

  clock.now = LUNCH_OPEN
  runtime._recheckWaiters()
  const first = await pending
  assert.equal(first.value.type, 'text-delta')
  assert.equal(state.calls, 1)
  assert.equal(runtime.waiters.size, 0)
})

test('a session switch off immediately releases its waiting call', async (t) => {
  const { runtime } = makeRuntime(t)
  await runtime.start()
  await runtime.updateSettings({ masterEnabled: true, ruleSource: 'builtin' })
  await runtime.setSessionEnabled('session-1', true)
  const { state, next } = counterNext()
  const pending = runtime.intercept({
    provider: 'deepseek-official', model: 'deepseek-flash', sessionId: 'session-1',
    signal: new AbortController().signal,
  }, next)[Symbol.asyncIterator]().next()
  assert.equal(await isPending(pending), true)
  await runtime.setSessionEnabled('session-1', false)
  await pending
  assert.equal(state.calls, 1)
})

test('an aborted wait never sends the call', async (t) => {
  const { runtime } = makeRuntime(t)
  await runtime.start()
  await runtime.updateSettings({ masterEnabled: true, ruleSource: 'builtin' })
  await runtime.setSessionEnabled('session-1', true)
  const { state, next } = counterNext()
  const controller = new AbortController()
  const pending = runtime.intercept({
    provider: 'deepseek-official', model: 'deepseek-flash', sessionId: 'session-1', signal: controller.signal,
  }, next)[Symbol.asyncIterator]().next()
  assert.equal(await isPending(pending), true)
  controller.abort()
  await assert.rejects(pending, (error) => error.name === 'AbortError')
  assert.equal(state.calls, 0)
  assert.equal(runtime.waiters.size, 0)
})

test('valley, disabled master and non-official providers pass through', async (t) => {
  const { runtime } = makeRuntime(t, { now: VALLEY })
  await runtime.start()
  const { state, next } = counterNext()
  const normal = runtime.intercept({ provider: 'deepseek-official', sessionId: 's', signal: new AbortController().signal }, next)
  for await (const _ of normal) {}
  assert.equal(state.calls, 1)

  await runtime.updateSettings({ ruleSource: 'builtin' })
  const other = runtime.intercept({ provider: 'openai', sessionId: 's', signal: new AbortController().signal }, next)
  for await (const _ of other) {}
  assert.equal(state.calls, 2)
})

test('session-created receives the default only for sessions created after installation', async (t) => {
  const { runtime } = makeRuntime(t)
  await runtime.start()
  await runtime.updateSettings({ defaultNewSession: true, ruleSource: 'builtin' })
  const installedAt = runtime.state.installedAt
  runtime.onSessionCreated({ header: { id: 'old', createdAt: installedAt - 10_000 } })
  runtime.onSessionCreated({ header: { id: 'new', createdAt: installedAt + 10_000 } })
  runtime.onSessionCreated({ header: { id: 'child', origin: 'subagent', parentSession: 'new', createdAt: installedAt + 11_000 } })
  assert.equal(runtime.state.sessions.old, undefined)
  assert.equal(runtime.state.sessions.new, true)
  assert.equal(runtime.state.sessions.child, undefined)
  await runtime.updateSettings({ defaultNewSession: false })
  runtime.onSessionCreated({ header: { id: 'new2', createdAt: installedAt + 12_000 } })
  assert.equal(runtime.state.sessions.new, true)
  assert.equal(runtime.state.sessions.new2, false)
})

test('state survives a new runtime and explicit session choices remain intact', async (t) => {
  const { runtime, file } = makeRuntime(t)
  await runtime.start()
  await runtime.updateSettings({ masterEnabled: true, ruleSource: 'builtin' })
  await runtime.setSessionEnabled('session-1', true)
  runtime.dispose()
  const ctx = { logger: { info() {}, warn() {}, error() {} }, get() {} }
  const loaded = new OffpeakRuntime(ctx, {}, { statePath: file, now: () => PEAK })
  t.after(() => loaded.dispose())
  await loaded.start()
  assert.equal(loaded.state.settings.masterEnabled, true)
  assert.equal(loaded.state.sessions['session-1'], true)
})

test('cost-meter state is used for peak detection and the holiday exception', async (t) => {
  const getState = async () => ({
    config: {
      peakEnabled: true,
      peakWindows: [{ start: 1, end: 4 }, { start: 6, end: 10 }],
      peakHolidays: ['2026-09-25'],
      peakEffectiveAt: '2026-08-17T00:00:00+08:00',
    },
  })
  const { runtime, clock } = makeRuntime(t, { costMeter: { getState } })
  await runtime.start()
  assert.equal(runtime.policy.source, 'cost-meter')
  assert.equal(runtime.policy.status, 'ok')
  await runtime.updateSettings({ masterEnabled: true })
  await runtime.setSessionEnabled('s1', true)
  const pending = runtime.intercept({
    provider: 'deepseek-official', model: 'deepseek-flash', sessionId: 's1', signal: new AbortController().signal,
  }, () => (async function* () {})())[Symbol.asyncIterator]().next()
  assert.equal(await isPending(pending), true)
  assert.equal(runtime.waiters.size, 1)
  clock.now = Date.parse('2026-09-25T10:00:00+08:00') // holiday
  runtime._recheckWaiters()
  await pending
  assert.equal(runtime.waiters.size, 0)
})

test('a refreshed schedule wakes waiters immediately when the new rule is already off-peak', async (t) => {
  let config = {
    peakEnabled: true,
    peakWindows: [{ start: 1, end: 4 }],
    peakHolidays: [],
    peakEffectiveAt: '2026-08-17T00:00:00+08:00',
  }
  const { runtime } = makeRuntime(t, { costMeter: { getState: async () => ({ config }) } })
  await runtime.start()
  await runtime.updateSettings({ masterEnabled: true })
  await runtime.setSessionEnabled('s1', true)
  const { next } = counterNext()
  const pending = runtime.intercept({
    provider: 'deepseek-official', model: 'deepseek-flash', sessionId: 's1', signal: new AbortController().signal,
  }, next)[Symbol.asyncIterator]().next()
  assert.equal(await isPending(pending), true)
  assert.equal(runtime.waiters.size, 1)

  config = { ...config, peakWindows: [{ start: 10, end: 11 }] }
  await runtime.refreshPolicy(true)
  await pending
  assert.equal(runtime.waiters.size, 0)
})

test('disposing while a call waits releases it instead of stranding the caller', async (t) => {
  const { runtime } = makeRuntime(t)
  await runtime.start()
  await runtime.updateSettings({ masterEnabled: true, ruleSource: 'builtin' })
  await runtime.setSessionEnabled('session-1', true)
  const { state, next } = counterNext()
  const pending = runtime.intercept({
    provider: 'deepseek-official', model: 'deepseek-flash', sessionId: 'session-1', signal: new AbortController().signal,
  }, next)[Symbol.asyncIterator]().next()
  assert.equal(await isPending(pending), true)
  runtime.dispose()
  await pending
  assert.equal(state.calls, 1)
})

test('opencode-go peak-billed models use their utc-peak rule while flat models pass through', async (t) => {
  const holidayPeak = Date.parse('2026-09-25T10:00:00+08:00')
  const costState = {
    config: {
      peakEnabled: true,
      peakWindows: [{ start: 1, end: 4 }, { start: 6, end: 10 }],
      peakHolidays: ['2026-09-25'],
      peakEffectiveAt: '2026-08-17T00:00:00+08:00',
      prices: {
        providers: {
          'opencode-go': {
            models: {
              'deepseek-v4.1-flash': {
                billingMode: 'utc-peak',
                peak: { cacheMiss: 0.3, cacheHit: 0.006, output: 1.2 },
                offPeak: { cacheMiss: 0.15, cacheHit: 0.003, output: 0.6 },
              },
              'glm-5.3': { billingMode: 'flat', input: 1.4, output: 4.4 },
            },
          },
        },
      },
    },
  }
  const { runtime, clock } = makeRuntime(t, {
    now: holidayPeak,
    costMeter: { getState: async () => costState },
  })
  await runtime.start()
  await runtime.updateSettings({ masterEnabled: true })
  await runtime.setSessionEnabled('s1', true)
  assert.equal(runtime.state.settings.providers.includes('opencode-go'), true)

  const { state, next } = counterNext()
  const pending = runtime.intercept({
    provider: 'opencode-go', model: 'deepseek-v4.1-flash', sessionId: 's1',
    signal: new AbortController().signal,
  }, next)[Symbol.asyncIterator]().next()
  assert.equal(await isPending(pending), true)
  assert.equal(state.calls, 0)
  assert.equal(runtime.waiters.size, 1)

  // A flat opencode-go model is not peak-billed even during the same window.
  const flat = runtime.intercept({
    provider: 'opencode-go', model: 'glm-5.3', sessionId: 's1',
    signal: new AbortController().signal,
  }, next)
  for await (const _ of flat) {}
  assert.equal(state.calls, 1)
  assert.equal(runtime.waiters.size, 1)

  const nextChange = runtime._nextWaitChangeAt(holidayPeak)
  assert.ok(Math.abs(nextChange - Date.parse('2026-09-25T12:00:30+08:00')) <= 1000)
  clock.now = Date.parse('2026-09-25T12:30:00+08:00')
  runtime._recheckWaiters()
  await pending
  assert.equal(state.calls, 2)
  assert.equal(runtime.waiters.size, 0)
})

test('session snapshot describes the policy of the most recent model route', async (t) => {
  const holidayPeak = Date.parse('2026-09-25T10:00:00+08:00')
  const costState = {
    config: {
      peakEnabled: true,
      peakWindows: [{ start: 1, end: 4 }, { start: 6, end: 10 }],
      peakHolidays: ['2026-09-25'],
      peakEffectiveAt: '2026-08-17T00:00:00+08:00',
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
  const route = { provider: 'opencode-go', model: 'deepseek-v4.1-flash' }
  const agents = {
    get(id) {
      return { session: { header: { id }, requestHeader: () => ({ config: route }) } }
    },
  }
  const { runtime } = makeRuntime(t, {
    now: holidayPeak,
    costMeter: { getState: async () => costState },
    agents,
  })
  await runtime.start()
  await runtime.updateSettings({ masterEnabled: true })
  await runtime.setSessionEnabled('s1', true)

  let snapshot = await runtime.sessionSnapshot('s1')
  assert.equal(snapshot.policy.peakBilled, true)
  assert.equal(snapshot.policy.phase, 'peak')
  assert.equal(snapshot.policy.blockedNow, true)

  route.model = 'glm-5.3'
  snapshot = await runtime.sessionSnapshot('s1')
  assert.equal(snapshot.policy.peakBilled, false)
  assert.equal(snapshot.policy.blockedNow, false)
})

test('builtin rules and cost-meter fallback never gate opencode-go models', async (t) => {
  const { runtime } = makeRuntime(t, { now: PEAK })
  await runtime.start()
  await runtime.updateSettings({ masterEnabled: true })
  await runtime.setSessionEnabled('s1', true)

  // auto with no cost-meter falls back to the builtin DeepSeek schedule.
  assert.equal(runtime.policy.source, 'builtin')
  assert.equal(runtime._shouldHoldRoot('s1', 'opencode-go', 'deepseek-v4.1-flash'), false)
  assert.equal(runtime._shouldHoldRoot('s1', 'opencode-go', 'glm-5.3'), false)
  assert.equal(runtime._shouldHoldRoot('s1', 'deepseek-official', 'deepseek-flash'), true)

  await runtime.updateSettings({ ruleSource: 'builtin' })
  assert.equal(runtime._shouldHoldRoot('s1', 'opencode-go', 'deepseek-v4.1-flash'), false)
  assert.equal(runtime._shouldHoldRoot('s1', 'opencode-go', 'glm-5.3'), false)
})

test('a peak pre-step parks the whole turn, then replays its rejected user input at valley', async (t) => {
  const { agent, followups } = makeAgent('s1')
  const agents = { get: (id) => (id === 's1' ? agent : undefined), list: () => [agent] }
  const { runtime, clock } = makeRuntime(t, { now: PEAK, agents })
  await runtime.start()
  await runtime.updateSettings({ masterEnabled: true, ruleSource: 'builtin' })
  await runtime.setSessionEnabled('s1', true)
  assert.equal(runtime.state.settings.turnParkingEnabled, true)

  const input = {
    id: 'm1', role: 'user', content: [{ type: 'text', text: 'please continue the work' }], source: { kind: 'user' },
  }
  const next = async () => ({ kind: 'enter', messages: [input] })
  assert.deepEqual(await runtime.preStep(preStepPayload(agent, { messages: [input] }), next), { kind: 'reject' })
  assert.equal(runtime.state.parking.s1.suspended, false)
  assert.equal(runtime.state.parking.s1.deferred.length, 1)
  assert.equal(followups.length, 0)
  assert.equal((await runtime.sessionSnapshot('s1')).parking.parked, true)

  clock.now = VALLEY
  await runtime._reconcileParking('test')
  assert.equal(followups.length, 1)
  assert.deepEqual(followups[0].content, input.content)
  assert.deepEqual(followups[0].source, input.source)
  assert.notEqual(followups[0].id, input.id)
  assert.equal(runtime.state.parking.s1, undefined)
  assert.equal((await runtime.sessionSnapshot('s1')).parking.parked, false)
})

test('a mid-turn pre-step rejection is suspended and resumes with one continuation message', async (t) => {
  const { agent, followups } = makeAgent('s1')
  const agents = { get: (id) => (id === 's1' ? agent : undefined), list: () => [agent] }
  const { runtime, clock } = makeRuntime(t, { now: PEAK, agents })
  await runtime.start()
  await runtime.updateSettings({ masterEnabled: true, ruleSource: 'builtin' })
  await runtime.setSessionEnabled('s1', true)

  const steer = { id: 'm2', role: 'user', content: [{ type: 'text', text: 'new steer' }], source: { kind: 'user' } }
  const next = async () => ({ kind: 'enter', messages: [] })
  assert.deepEqual(await runtime.preStep(preStepPayload(agent, { step: 2, messages: [steer] }), next), { kind: 'reject' })
  assert.equal(runtime.state.parking.s1.suspended, true)
  assert.equal(runtime.state.parking.s1.deferred.length, 1)
  assert.equal(runtime.state.parking.s1.provider, 'deepseek-official')
  assert.equal(followups.length, 0)

  clock.now = VALLEY
  await runtime._reconcileParking('test')
  assert.equal(followups.length, 2)
  assert.match(followups[0].content[0].text, /峰停谷续/)
  assert.equal(followups[0].source.kind, 'plugin')
  assert.deepEqual(followups[1].content, steer.content)
  assert.equal(runtime.state.parking.s1, undefined)
})

test('parking passes through at valley, for flat routes, and when its switches are off', async (t) => {
  const { agent } = makeAgent('s1')
  const agents = { get: (id) => (id === 's1' ? agent : undefined), list: () => [agent] }
  const { runtime, clock } = makeRuntime(t, { now: PEAK, agents })
  await runtime.start()
  await runtime.updateSettings({ masterEnabled: true, ruleSource: 'builtin' })
  await runtime.setSessionEnabled('s1', true)
  const next = async () => ({ kind: 'enter', messages: [] })

  await runtime.updateSettings({ turnParkingEnabled: false })
  assert.deepEqual(await runtime.preStep(preStepPayload(agent), next), { kind: 'enter', messages: [] })
  await runtime.updateSettings({ turnParkingEnabled: true })
  await runtime.setSessionEnabled('s1', false)
  assert.deepEqual(await runtime.preStep(preStepPayload(agent), next), { kind: 'enter', messages: [] })
  await runtime.setSessionEnabled('s1', true)
  assert.deepEqual(await runtime.preStep(preStepPayload(agent, { route: { provider: 'opencode-go', model: 'glm-5.3' } }), next), { kind: 'enter', messages: [] })
  clock.now = VALLEY
  assert.deepEqual(await runtime.preStep(preStepPayload(agent), next), { kind: 'enter', messages: [] })
})

test('turning the parking setting off, the master switch off, or the session switch off immediately resumes parked work', async (t) => {
  for (const kind of ['turnParkingEnabled', 'masterEnabled', 'session']) {
    const { agent, followups } = makeAgent('s1')
    const agents = { get: (id) => (id === 's1' ? agent : undefined), list: () => [agent] }
    const { runtime } = makeRuntime(t, { now: PEAK, agents })
    await runtime.start()
    await runtime.updateSettings({ masterEnabled: true, ruleSource: 'builtin' })
    await runtime.setSessionEnabled('s1', true)
    const next = async () => ({ kind: 'enter', messages: [] })
    await runtime.preStep(preStepPayload(agent, { step: 2 }), next)
    assert.equal(runtime.state.parking.s1.suspended, true)

    if (kind === 'turnParkingEnabled') await runtime.updateSettings({ turnParkingEnabled: false })
    else if (kind === 'masterEnabled') await runtime.updateSettings({ masterEnabled: false })
    else await runtime.setSessionEnabled('s1', false)
    assert.equal(followups.length, 1, kind)
    assert.equal(runtime.state.parking.s1, undefined, kind)
  }
})

test('parking state survives a restart and is released when the agent is adopted at valley', async (t) => {
  const first = makeAgent('s1')
  const firstAgents = { get: (id) => (id === 's1' ? first.agent : undefined), list: () => [first.agent] }
  const a = makeRuntime(t, { now: PEAK, agents: firstAgents })
  await a.runtime.start()
  await a.runtime.updateSettings({ masterEnabled: true, ruleSource: 'builtin' })
  await a.runtime.setSessionEnabled('s1', true)
  const next = async () => ({ kind: 'enter', messages: [] })
  await a.runtime.preStep(preStepPayload(first.agent, { step: 2 }), next)
  const saved = JSON.parse(fs.readFileSync(a.file, 'utf8'))
  assert.equal(saved.parking.s1.suspended, true)
  a.runtime.dispose()
  await new Promise((resolve) => setTimeout(resolve, 0))

  const second = makeAgent('s1')
  const live = new Map()
  const secondAgents = { get: (id) => live.get(id), list: () => [...live.values()] }
  const b = new OffpeakRuntime({
    logger: { info() {}, warn() {}, error() {} },
    get() {},
    agents: secondAgents,
  }, {}, { statePath: a.file, now: () => VALLEY })
  t.after(() => b.dispose())
  await b.start()
  assert.equal(b.state.parking.s1.suspended, true)
  live.set('s1', second.agent)
  b.onAgentCreated(second.agent)
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(second.followups.length, 1)
  assert.equal(b.state.parking.s1, undefined)
  await b._reconcileParking('test')
  assert.equal(second.followups.length, 1)
})
