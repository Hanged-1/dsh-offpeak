import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

function loadClient() {
  const code = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  let definition
  const sandbox = {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    console,
  }
  vm.createContext(sandbox)
  vm.runInContext(code, sandbox)
  return definition.factory((id) => {
    if (id === 'react') return { createElement: (...args) => args }
    throw new Error('unexpected require: ' + id)
  })
}

const t = (key) => key
const NEXT_PEAK_WARMUP = Date.parse('2026-12-22T08:59:30+08:00')
const NOON_RELEASE = Date.parse('2026-12-21T12:00:30+08:00')

function snapshot(parking) {
  return {
    settings: { masterEnabled: true, turnParkingEnabled: true },
    enabled: true,
    inherited: false,
    waiting: 0,
    parking,
    // policy.nextChangeAt is the generic next gate change. In the valley it
    // points at tomorrow's peak start and must not be shown as a deadline.
    policy: { known: true, phase: 'valley', blockedNow: false, peakBilled: true, nextChangeAt: NEXT_PEAK_WARMUP },
  }
}

function formatTime(ms) {
  return new Intl.DateTimeFormat(undefined, {
    timeZone: 'Asia/Shanghai',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(ms))
}

test('a valley parking residue says it is resuming instead of showing the next peak as a deadline', () => {
  const { __test } = loadClient()
  const snapshotValue = snapshot({ parked: true, blockedNow: false, releaseAt: null, state: 'stale' })
  const title = __test.titleFor(snapshotValue, t)
  const status = __test.sessionStatusText(snapshotValue, t)

  assert.equal(title, 'on\nparkedValleyRecovering')
  assert.equal(status, 'parkedStatusRecovering')
  assert.doesNotMatch(title + status, /parkedTitle|parkedStatus(\b|NoTime)|parkedStatus /)
  assert.equal(title.includes(formatTime(NEXT_PEAK_WARMUP)), false)
  assert.equal(status.includes(formatTime(NEXT_PEAK_WARMUP)), false)
})

test('a valley resume failure says it will retry', () => {
  const { __test } = loadClient()
  const snapshotValue = snapshot({ parked: true, blockedNow: false, releaseAt: null, state: 'error', error: 'writer-held' })
  assert.equal(__test.titleFor(snapshotValue, t), 'on\nparkedValleyError')
  assert.equal(__test.sessionStatusText(snapshotValue, t), 'parkedStatusError')
})

test('blocked parking uses the explicit releaseAt instead of the generic nextChangeAt', () => {
  const { __test } = loadClient()
  const snapshotValue = snapshot({ parked: true, blockedNow: true, releaseAt: NOON_RELEASE, state: 'waiting' })
  const title = __test.titleFor(snapshotValue, t)
  const status = __test.sessionStatusText(snapshotValue, t)

  assert.equal(title, 'on\nparkedTitle' + formatTime(NOON_RELEASE))
  assert.equal(status, 'parkedStatus' + formatTime(NOON_RELEASE))
  assert.equal(title.includes(formatTime(NEXT_PEAK_WARMUP)), false)
})
