/**
 * Pure peak/off-peak arithmetic shared by the gate, the web state and tests.
 *
 * A schedule is a plain object:
 *   { kind: 'deepseek' | 'daily' | 'utc-weekdays',
 *     windows: [{ start, end }]  // UTC decimal hours, half-open
 *     holidays: string[],        // Beijing calendar dates (YYYY-MM-DD)
 *     effectiveAtMs?, coverageEndExclusiveMs? }
 *
 * The default windows are the two DeepSeek official peak windows expressed in
 * UTC: 01:00-04:00 and 06:00-10:00, i.e. 09:00-12:00 and 14:00-18:00 in
 * Beijing. Weekends and listed statutory holidays are always off-peak.
 */

export const HOUR_MS = 3_600_000
export const DAY_MS = 86_400_000
const BEIJING_OFFSET_MS = 8 * HOUR_MS

/** Inclusive YYYY-MM-DD range to individual calendar dates. */
function dates(start, end) {
  const out = []
  const at = Date.parse(start + 'T00:00:00Z')
  const last = Date.parse(end + 'T00:00:00Z')
  if (!Number.isFinite(at) || !Number.isFinite(last) || at > last) return out
  for (let t = at; t <= last; t += DAY_MS) out.push(new Date(t).toISOString().slice(0, 10))
  return out
}

/**
 * Mainland China statutory holiday dates, including the weekend days inside
 * each published holiday span.  Adjusted weekend workdays deliberately stay
 * off-peak: the official pricing wording exempts "Mon-Fri excluding statutory
 * holidays" and says all weekend time is off-peak.
 *
 * Sources (checked 2026-12-14):
 *   https://www.gov.cn/zhengce/content/202511/content_7047090.htm  (2026)
 *   https://www.gov.cn/zhengce/zhengceku/202611/content_7085102.htm (2027)
 */
export const BUILTIN_HOLIDAYS = [
  ...dates('2026-01-01', '2026-01-03'),
  ...dates('2026-02-15', '2026-02-23'),
  ...dates('2026-04-04', '2026-04-06'),
  ...dates('2026-05-01', '2026-05-05'),
  ...dates('2026-06-19', '2026-06-21'),
  ...dates('2026-09-25', '2026-09-27'),
  ...dates('2026-10-01', '2026-10-07'),
  ...dates('2027-01-01', '2027-01-03'),
  ...dates('2027-02-05', '2027-02-13'),
  ...dates('2027-04-03', '2027-04-05'),
  ...dates('2027-05-01', '2027-05-05'),
  ...dates('2027-06-09', '2027-06-09'),
  ...dates('2027-09-15', '2027-09-15'),
  ...dates('2027-10-01', '2027-10-07'),
]

/** The built-in official rule, available through the end of 2027. */
export const BUILTIN_SCHEDULE = {
  kind: 'deepseek',
  windows: [{ start: 1, end: 4 }, { start: 6, end: 10 }],
  holidays: BUILTIN_HOLIDAYS,
  holidaySet: new Set(BUILTIN_HOLIDAYS),
  effectiveAtMs: Date.parse('2026-08-17T00:00:00+08:00'),
  coverageEndExclusiveMs: Date.parse('2028-01-01T00:00:00+08:00'),
  coverageThrough: '2027-12-31',
}

/** Return a validated copy of helper-supplied peak windows, or null. */
export function normalizeWindows(raw) {
  if (!Array.isArray(raw)) return null
  const out = []
  for (const item of raw) {
    const start = Number(item?.start)
    const end = Number(item?.end)
    if (!Number.isFinite(start) || !Number.isFinite(end)) return null
    if (start < 0 || start >= 24 || end < 0 || end > 24 || start === end) return null
    out.push({ start, end })
  }
  return out
}

function beijingDate(ms) {
  return new Date(ms + BEIJING_OFFSET_MS).toISOString().slice(0, 10)
}

function utcDay(ms) {
  return new Date(ms).getUTCDay()
}

function beijingDay(ms) {
  return new Date(ms + BEIJING_OFFSET_MS).getUTCDay()
}

function hourOfUtcDay(ms) {
  return (((ms % DAY_MS) + DAY_MS) % DAY_MS) / HOUR_MS
}

/**
 * Whether an instant is inside the schedule's peak windows.
 * @returns true for peak, false for off-peak, or null when the rule cannot
 *   answer (invalid rule or the holiday table no longer covers the date).
 */
export function isPeakAt(schedule, atMs) {
  if (!schedule || !Array.isArray(schedule.windows) || !Number.isFinite(atMs)) return null
  if (Number.isFinite(schedule.coverageEndExclusiveMs) && atMs >= schedule.coverageEndExclusiveMs) return null
  if (Number.isFinite(schedule.effectiveAtMs) && atMs < schedule.effectiveAtMs) return false

  const day = schedule.kind === 'deepseek' ? beijingDay(atMs) : utcDay(atMs)
  if (schedule.kind === 'deepseek') {
    if (day === 0 || day === 6) return false
    const holidays = schedule.holidaySet ?? (schedule.holidaySet = new Set(schedule.holidays ?? []))
    if (holidays.has(beijingDate(atMs))) return false
  } else if (schedule.kind === 'utc-weekdays') {
    if (day === 0 || day === 6) return false
  } else if (schedule.kind !== 'daily') {
    return null
  }

  const hour = hourOfUtcDay(atMs)
  return schedule.windows.some(({ start, end }) => (
    start < end ? hour >= start && hour < end : hour >= start || hour < end
  ))
}

/**
 * Apply the small guard bands used at transitions.
 *
 * We close the gate `beforeMs` before a peak window starts and release
 * `afterMs` after it ends. That makes a local clock that is slightly fast or
 * slow much less likely to launch a request which the server timestamps in
 * the expensive window.
 */
export function isGateBlocked(schedule, atMs, beforeMs = 0, afterMs = 0) {
  const nowPeak = isPeakAt(schedule, atMs)
  if (nowPeak === null) return false
  if (nowPeak === true) return true
  if (beforeMs > 0 && isPeakAt(schedule, atMs + beforeMs) === true) return true
  if (afterMs > 0 && isPeakAt(schedule, atMs - afterMs) === true) return true
  return false
}

/**
 * First future instant at which the *gate* changes between blocked and open.
 * Returns null if no transition is found in the next `horizonDays`.
 */
export function nextGateChange(schedule, atMs, beforeMs = 0, afterMs = 0, horizonDays = 45) {
  const start = isGateBlocked(schedule, atMs, beforeMs, afterMs)
  const limit = atMs + horizonDays * DAY_MS
  let previous = atMs
  let current = atMs
  while (current < limit) {
    current = Math.min(limit, current + 60_000)
    const state = isGateBlocked(schedule, current, beforeMs, afterMs)
    if (state !== start) {
      // The first sample is within a minute of the real transition. Refine it
      // to ~1 second so callers wake just after the boundary, not up to a
      // minute late.
      let lo = previous
      let hi = current
      while (hi - lo > 1000) {
        const mid = Math.floor((lo + hi) / 2)
        if (isGateBlocked(schedule, mid, beforeMs, afterMs) === start) lo = mid
        else hi = mid
      }
      return hi
    }
    previous = current
  }
  return null
}

/**
 * Build the policy returned by dsh-cost-meter from its public getState().
 * Returns a policy-shaped object with an explicit reason when it cannot be
 * used. It does not decide whether the user selected this source.
 */
export function policyFromCostMeterState(state, provider, model) {
  const config = state?.config
  if (!config || typeof config !== 'object') {
    return { status: 'unavailable', source: 'cost-meter', reason: 'cost-meter-invalid-state', schedule: null }
  }
  if (config.peakEnabled !== true) {
    return { status: 'disabled', source: 'cost-meter', reason: 'cost-meter-peak-disabled', schedule: null }
  }

  let windows = normalizeWindows(config.peakWindows)
  if (windows === null) {
    return { status: 'unavailable', source: 'cost-meter', reason: 'cost-meter-invalid-windows', schedule: null }
  }
  let holidays = Array.isArray(config.peakHolidays) ? config.peakHolidays.slice() : []
  let kind = costMeterKind(undefined, undefined)
  let billingMode = null
  let hasPeakFields = false
  let hasExplicitPeakOverride = false

  // dsh-cost-meter supports provider and per-model overrides. Read the public
  // state shape conservatively: absent fields inherit, null holidays disable
  // the holiday table. A route the cost plugin does not price specially simply
  // inherits the global rule.
  const prices = config.prices && typeof config.prices === 'object' ? config.prices : {}
  const candidates = []
  const add = (record) => { if (record && typeof record === 'object') candidates.push(record) }
  add(prices.providers?.[provider])
  add(prices.providers?.[String(provider).replace(/^llm-/, '')])
  add(prices.providers?.[provider]?.models?.[model])
  add(prices.providers?.[String(provider).replace(/^llm-/, '')]?.models?.[model])
  add(prices.models?.[model])
  add(prices.custom?.[`${provider}:${model}`])

  for (const record of candidates) {
    if (Object.prototype.hasOwnProperty.call(record, 'peakWindows')
      || Object.prototype.hasOwnProperty.call(record, 'peakHolidays')
      || Object.prototype.hasOwnProperty.call(record, 'peakSchedule')) {
      hasExplicitPeakOverride = true
    }
    if (Object.prototype.hasOwnProperty.call(record, 'peakWindows')) {
      const next = normalizeWindows(record.peakWindows)
      if (next !== null) windows = next
    }
    if (Object.prototype.hasOwnProperty.call(record, 'peakHolidays')) {
      holidays = Array.isArray(record.peakHolidays) ? record.peakHolidays.slice() : []
    }
    if (Object.prototype.hasOwnProperty.call(record, 'peakSchedule') || Object.prototype.hasOwnProperty.call(record, 'billingMode')) {
      kind = costMeterKind(record.peakSchedule, record.billingMode)
    }
    if (typeof record.billingMode === 'string') billingMode = record.billingMode
    if (record.peak !== undefined || record.offPeak !== undefined) hasPeakFields = true
  }

  let effectiveAtMs = Number.isFinite(Date.parse(config.peakEffectiveAt))
    ? Date.parse(config.peakEffectiveAt)
    : undefined
  // dsh-cost-meter's tierFor() handles a non-overridden utc-peak entry before
  // it considers the global editable DeepSeek windows: UTC weekdays, fixed
  // 01:00-04:00 and 06:00-10:00, no holidays and no peakEffectiveAt gate.
  // Copy that branch exactly, otherwise editing the global schedule in the
  // cost plugin would silently make this gate disagree with its billing.
  if (billingMode === 'utc-peak' && !hasExplicitPeakOverride) {
    kind = 'utc-weekdays'
    windows = [{ start: 1, end: 4 }, { start: 6, end: 10 }]
    holidays = []
    effectiveAtMs = undefined
  }
  // `flat` is dsh-cost-meter's explicit "this model has no peak price".
  // Missing data (null) keeps the previous provider-level behaviour: a managed
  // provider is treated as peak-billed by default.
  const peakBilled = billingMode === 'flat'
    ? false
    : (billingMode === 'deepseek-peak' || billingMode === 'utc-peak' || hasPeakFields ? true : null)

  return {
    status: 'ok',
    source: 'cost-meter',
    reason: null,
    billingMode,
    peakBilled,
    schedule: {
      kind,
      windows,
      holidays,
      holidaySet: new Set(holidays),
      ...(effectiveAtMs === undefined ? {} : { effectiveAtMs }),
    },
  }
}

function costMeterKind(schedule, billingMode) {
  if (schedule === 'daily') return 'daily'
  if (schedule === 'utc-weekdays' || schedule === 'ollama') return 'utc-weekdays'
  if (schedule === 'deepseek' || schedule === 'volcengine') return 'deepseek'
  if (billingMode === 'utc-peak') return 'utc-weekdays'
  return 'deepseek'
}

/** Built-in official policy, or an explicit unknown-rule marker after expiry. */
export function builtinPolicy(now = Date.now()) {
  if (Number.isFinite(BUILTIN_SCHEDULE.coverageEndExclusiveMs) && now >= BUILTIN_SCHEDULE.coverageEndExclusiveMs) {
    return { status: 'unavailable', source: 'builtin', reason: 'builtin-coverage-expired', schedule: null }
  }
  return { status: 'ok', source: 'builtin', reason: null, schedule: BUILTIN_SCHEDULE }
}

/** A human-readable Beijing-time window summary for settings. */
export function displayWindows(schedule) {
  const windows = schedule?.windows ?? []
  const fmt = (hour) => {
    let minutes = Math.round((Number(hour) * 60 + 8 * 60) % 1440)
    if (minutes < 0) minutes += 1440
    const h = Math.floor(minutes / 60)
    const m = minutes % 60
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0')
  }
  return windows.map(({ start, end }) => fmt(start) + '–' + fmt(end)).join('、')
}

/** A stable identity for deciding whether a schedule result changed. */
export function scheduleKey(policy) {
  if (!policy || policy.status !== 'ok' || !policy.schedule) return `${policy?.status ?? 'none'}:${policy?.reason ?? ''}`
  const s = policy.schedule
  const kind = s.kind
  const windows = (s.windows ?? []).map(({ start, end }) => `${start}-${end}`).join(',')
  const holidays = (s.holidays ?? []).join(',')
  return [policy.source, policy.status, kind, windows, holidays, s.effectiveAtMs ?? '', s.coverageEndExclusiveMs ?? ''].join('|')
}
