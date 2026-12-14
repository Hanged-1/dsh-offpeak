import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BUILTIN_SCHEDULE,
  builtinPolicy,
  displayWindows,
  isGateBlocked,
  isPeakAt,
  nextGateChange,
  policyFromCostMeterState,
  scheduleKey,
} from '../lib/schedule.js'

const at = (iso) => Date.parse(iso)

test('official deepseek weekday windows are half-open', () => {
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2026-09-24T08:59:59.999+08:00')), false)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2026-09-24T09:00:00+08:00')), true)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2026-09-24T11:59:59.999+08:00')), true)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2026-09-24T12:00:00+08:00')), false)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2026-09-24T13:59:59.999+08:00')), false)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2026-09-24T14:00:00+08:00')), true)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2026-09-24T17:59:59.999+08:00')), true)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2026-09-24T18:00:00+08:00')), false)
})

test('weekends and statutory holidays are valley, including the 2027 holiday table', () => {
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2026-09-26T10:00:00+08:00')), false)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2026-09-25T10:00:00+08:00')), false)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2026-09-29T10:00:00+08:00')), true)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2026-10-01T10:00:00+08:00')), false)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2026-10-08T10:00:00+08:00')), true)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2027-01-01T10:00:00+08:00')), false)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2027-01-04T10:00:00+08:00')), true)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2027-02-05T10:00:00+08:00')), false)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2027-02-15T10:00:00+08:00')), true)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2027-05-08T10:00:00+08:00')), false)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2027-10-08T10:00:00+08:00')), true)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2027-10-09T10:00:00+08:00')), false)
})

test('the built-in schedule starts when peak/off-peak pricing starts and expires loudly', () => {
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2026-08-16T10:00:00+08:00')), false)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2026-08-17T10:00:00+08:00')), true)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2027-12-31T23:59:59+08:00')), false)
  assert.equal(isPeakAt(BUILTIN_SCHEDULE, at('2028-01-01T00:00:00+08:00')), null)
  assert.equal(builtinPolicy(at('2028-01-01T00:00:00+08:00')).status, 'unavailable')
})

test('guard bands close before peak and release after it ends', () => {
  const peakStart = at('2026-09-24T09:00:00+08:00')
  const peakEnd = at('2026-09-24T12:00:00+08:00')
  assert.equal(isGateBlocked(BUILTIN_SCHEDULE, peakStart - 30_001, 30_000, 30_000), false)
  assert.equal(isGateBlocked(BUILTIN_SCHEDULE, peakStart - 30_000, 30_000, 30_000), true)
  assert.equal(isGateBlocked(BUILTIN_SCHEDULE, peakEnd + 29_999, 30_000, 30_000), true)
  assert.equal(isGateBlocked(BUILTIN_SCHEDULE, peakEnd + 30_000, 30_000, 30_000), false)
})

test('nextGateChange finds the exact guarded boundary', () => {
  const from = at('2026-09-24T10:00:00+08:00')
  const next = nextGateChange(BUILTIN_SCHEDULE, from, 30_000, 30_000)
  assert.ok(Math.abs(next - at('2026-09-24T12:00:30+08:00')) <= 1000)
  assert.equal(isGateBlocked(BUILTIN_SCHEDULE, next, 30_000, 30_000), false)

  const prePeak = at('2026-09-24T08:59:20+08:00')
  const intoPeak = nextGateChange(BUILTIN_SCHEDULE, prePeak, 30_000, 30_000)
  assert.ok(Math.abs(intoPeak - at('2026-09-24T08:59:30+08:00')) <= 1000)
})

test('cost-meter windows and holidays can be consumed without importing its internals', () => {
  const state = {
    config: {
      peakEnabled: true,
      peakWindows: [{ start: 1, end: 4 }, { start: 6, end: 10 }],
      peakHolidays: ['2026-09-25'],
      peakEffectiveAt: '2026-08-17T00:00:00+08:00',
    },
  }
  const policy = policyFromCostMeterState(state)
  assert.equal(policy.status, 'ok')
  assert.equal(policy.source, 'cost-meter')
  assert.equal(isPeakAt(policy.schedule, at('2026-09-24T10:00:00+08:00')), true)
  assert.equal(isPeakAt(policy.schedule, at('2026-09-25T10:00:00+08:00')), false)
  assert.equal(displayWindows(policy.schedule), '09:00–12:00、14:00–18:00')
  assert.equal(scheduleKey(policy), scheduleKey(policyFromCostMeterState(state)))

  const disabled = policyFromCostMeterState({ config: { ...state.config, peakEnabled: false } })
  assert.equal(disabled.status, 'disabled')
  assert.equal(disabled.reason, 'cost-meter-peak-disabled')
})

test('provider and model peak schedule overrides inherit conservatively', () => {
  const state = {
    config: {
      peakEnabled: true,
      peakWindows: [{ start: 1, end: 4 }, { start: 6, end: 10 }],
      peakHolidays: ['2026-09-25'],
      prices: {
        providers: {
          'deepseek-official': {
            peakWindows: [{ start: 1, end: 2 }],
            models: {
              'special-model': { peakHolidays: null },
            },
          },
        },
      },
    },
  }
  const inherited = policyFromCostMeterState(state, 'deepseek-official', 'deepseek-flash')
  assert.equal(isPeakAt(inherited.schedule, at('2026-09-24T10:30:00+08:00')), false)
  assert.equal(isPeakAt(inherited.schedule, at('2026-09-24T09:30:00+08:00')), true)

  const modelOverride = policyFromCostMeterState(state, 'deepseek-official', 'special-model')
  assert.equal(isPeakAt(modelOverride.schedule, at('2026-09-25T09:30:00+08:00')), true)
})
