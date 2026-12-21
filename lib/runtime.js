import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
import {
  builtinPolicy,
  displayWindows,
  isGateBlocked,
  isPeakAt,
  nextGateChange,
  policyFromCostMeterState,
  scheduleKey,
} from './schedule.js'

// deepseek-official / deepseek-account are DeepSeek's own routes. opencode-go
// also carries DeepSeek models with peak pricing (UTC weekday windows, no
// mainland-holiday exception). Which opencode-go models are actually
// peak-billed is narrowed per model from dsh-cost-meter's `billingMode`; the
// provider list stays the outer allowlist.
const DEFAULT_PROVIDERS = ['deepseek-official', 'deepseek-account', 'opencode-go']
// These routes only have a trustworthy peak schedule when dsh-cost-meter tells
// us which models are `utc-peak`; the built-in DeepSeek calendar must never be
// used as a fallback for their flat models.
const COST_CLASSIFIED_PROVIDERS = new Set(['opencode-go'])
const SOURCES = new Set(['auto', 'cost-meter', 'builtin'])
const POLICY_TTL_MS = 30_000
const POLICY_REFRESH_MS = 60_000
const COST_STATE_TIMEOUT_MS = 3_000
// A parked session that cannot be restored right now (e.g. a cold session and
// no sessionController yet) is retried on this short interval. Never let a
// stale valley parking item fall through to the next peak boundary.
const PARKING_RETRY_MS = 30_000
const PARKING_RESUME_FRAMING = [
  '[峰停谷续 — 继续]',
  '此前被峰时停车暂停的轮次现在可以继续。',
  '请从当前会话历史、工作区状态和已有工具结果接着做未完成的部分；不要重复已经完成的内容，先用一句简短的话告诉用户你正在继续什么。',
].join('\n')

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function defaults(config = {}) {
  const numberOr = (value, fallback) => (Number.isFinite(value) && value >= 0 ? value : fallback)
  const providers = Array.isArray(config.providers)
    ? config.providers.filter((item) => typeof item === 'string' && item.length > 0)
    : DEFAULT_PROVIDERS
  return {
    masterEnabled: false,
    defaultNewSession: false,
    ruleSource: 'auto',
    providers: providers.length > 0 ? [...new Set(providers)] : [...DEFAULT_PROVIDERS],
    paddingBeforeMs: numberOr(config.paddingBeforeMs, 30_000),
    paddingAfterMs: numberOr(config.paddingAfterMs, 30_000),
    // Whole-turn parking is the behavior that makes a gated session visibly
    // idle instead of keeping its turn active while llm/stream waits.
    turnParkingEnabled: true,
  }
}

function normalizeParking(raw) {
  const parking = {}
  if (!raw || typeof raw !== 'object') return parking
  for (const [sessionId, value] of Object.entries(raw)) {
    if (typeof sessionId !== 'string' || sessionId.length === 0 || !value || typeof value !== 'object') continue
    const deferred = []
    if (Array.isArray(value.deferred)) {
      for (const item of value.deferred) {
        if (!item || typeof item !== 'object' || !Array.isArray(item.content) || item.content.length === 0) continue
        deferred.push({
          content: item.content,
          source: item.source && typeof item.source === 'object' ? item.source : { kind: 'user' },
          ...(Number.isFinite(item.at) ? { at: item.at } : {}),
        })
      }
    }
    const suspended = value.suspended === true
    if (!suspended && deferred.length === 0) continue
    parking[sessionId] = {
      suspended,
      deferred,
      ...(value.goalBlocked === true ? { goalBlocked: true } : {}),
      ...(typeof value.provider === 'string' ? { provider: value.provider } : {}),
      ...(typeof value.model === 'string' ? { model: value.model } : {}),
      ...(Number.isFinite(value.parkedAt) ? { parkedAt: value.parkedAt } : {}),
    }
  }
  return parking
}

function userMessageFromParking(content, source) {
  return {
    id: randomUUID(),
    role: 'user',
    content,
    source: source && typeof source === 'object' ? source : { kind: 'user' },
  }
}

function parkingResumeMessage() {
  return userMessageFromParking(
    [{ type: 'text', text: PARKING_RESUME_FRAMING }],
    { kind: 'plugin', plugin: 'offpeak', form: 'notice' },
  )
}

function normalizeState(raw, config) {
  const base = defaults(config)
  const state = raw && typeof raw === 'object' ? raw : {}
  const source = state.settings && typeof state.settings === 'object' ? state.settings : {}
  const settings = {
    ...base,
    masterEnabled: typeof source.masterEnabled === 'boolean' ? source.masterEnabled : base.masterEnabled,
    defaultNewSession: typeof source.defaultNewSession === 'boolean' ? source.defaultNewSession : base.defaultNewSession,
    ruleSource: SOURCES.has(source.ruleSource) ? source.ruleSource : base.ruleSource,
    turnParkingEnabled: typeof source.turnParkingEnabled === 'boolean' ? source.turnParkingEnabled : base.turnParkingEnabled,
  }
  const sessions = {}
  if (state.sessions && typeof state.sessions === 'object') {
    for (const [id, enabled] of Object.entries(state.sessions)) {
      if (typeof id === 'string' && id.length > 0 && typeof enabled === 'boolean') sessions[id] = enabled
    }
  }
  return {
    version: 1,
    installedAt: Number.isFinite(state.installedAt) ? state.installedAt : Date.now(),
    settings,
    sessions,
    parking: normalizeParking(state.parking),
  }
}

/** Small atomic JSON store for plugin-owned settings and per-session flags. */
export class StateStore {
  constructor(filePath, config = {}) {
    this.filePath = filePath
    this.config = config
  }

  load(log = () => {}) {
    let raw
    try {
      raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'))
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        log('warn', `state file is not readable (${error?.message ?? error}); starting with an empty state`)
        try {
          const backup = `${this.filePath}.corrupt-${Date.now()}`
          fs.renameSync(this.filePath, backup)
        } catch {}
      }
      raw = undefined
    }
    return normalizeState(raw, this.config)
  }

  save(state) {
    const dir = path.dirname(this.filePath)
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    const temp = `${this.filePath}.${process.pid}.tmp`
    fs.writeFileSync(temp, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 })
    fs.renameSync(temp, this.filePath)
  }
}

function withTimeout(promise, ms, label) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
    timer.unref?.()
  })
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer))
}

function localStatePath() {
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, 'offpeak', 'state.json')
}

function costPolicyFor(source, snapshot, beforeMs, afterMs, now, provider, model) {
  if (source === 'builtin') return builtinPolicy(now)
  const cost = snapshot?.status === 'ok'
    ? policyFromCostMeterState(snapshot.state, provider, model)
    : { status: 'unavailable', source: 'cost-meter', reason: `cost-meter-${snapshot?.status ?? 'unavailable'}`, schedule: null }
  if (source === 'cost-meter') return cost

  // auto: use cost-meter whenever it supplied a usable rule. Missing/error
  // data is a reason to fall back visibly, not a reason to stop the user.
  if (snapshot?.status === 'ok' && cost.status === 'ok') return cost
  if (cost.status === 'disabled') return cost
  if (snapshot?.status === 'missing' || snapshot?.status === 'error' || cost.status !== 'ok') {
    return { ...builtinPolicy(now), fallbackFrom: cost.reason ?? `cost-meter-${snapshot?.status ?? 'unavailable'}` }
  }
  return cost
}

export class OffpeakRuntime {
  constructor(ctx, config = {}, deps = {}) {
    this.ctx = ctx
    this.config = config
    this.now = deps.now ?? Date.now
    this.logger = ctx?.logger
    this.stateFile = deps.statePath ?? config.statePath ?? localStatePath()
    this.store = deps.store ?? new StateStore(this.stateFile, config)
    this.state = this.store.load((level, message) => this._log(level, message))
    this.waiters = new Set()
    this.policy = builtinPolicy(this.now())
    this.policyFreshAt = 0
    this.policyTask = null
    this.costSnapshot = { status: 'unknown' }
    this.costPresent = false
    this.wakeTimer = null
    this.policyTimer = null
    this.parkingTimer = null
    // One in-flight reconciliation per session. A concurrent trigger awaits
    // the existing claim instead of delivering the resume a second time.
    this.parkingClaims = new Map()
    this.parkingIdleWaits = new Map()
    this.parkingErrors = new Map()
    this.disposed = false
    this.started = false
    this.ready = Promise.resolve()
    this.headerCache = new Map()
    this.rootCache = new Map()
    this.routePolicies = new Map()
    this.nextChangeCache = new Map()
  }

  _log(level, message, error) {
    const logger = this.logger
    const fn = logger && typeof logger[level] === 'function' ? logger[level].bind(logger) : undefined
    if (fn) fn(error === undefined ? message : `${message}: ${error?.message ?? error}`)
  }

  async start() {
    if (this.started) return this.ready
    this.started = true
    this.ready = this.refreshPolicy(true)
      .catch((error) => {
        this._log('warn', 'initial policy refresh failed', error)
      })
      .then(() => this._reconcileParking('startup'))
      .catch((error) => {
        this._log('warn', 'initial parking reconciliation failed', error)
      })
    this.policyTimer = setInterval(() => {
      if (this.disposed) return
      const settings = this.state.settings
      if (settings.masterEnabled && settings.ruleSource !== 'builtin') {
        void this.refreshPolicy(true).catch((error) => this._log('warn', 'policy refresh failed', error))
      }
    }, POLICY_REFRESH_MS)
    this.policyTimer.unref?.()
    return this.ready
  }

  configure(ctx, config) {
    this.ctx = ctx
    this.config = config
    this.logger = ctx.logger
  }

  _save() {
    try {
      this.store.save(this.state)
    } catch (error) {
      this._log('warn', 'could not persist offpeak state', error)
    }
  }

  _managesProvider(provider) {
    return typeof provider === 'string' && this.state.settings.providers.includes(provider)
  }

  _setPolicy(policy) {
    this.policy = policy
    // Per-route rules all come from the same cost-meter snapshot; refreshing
    // the snapshot can change a route policy even when the default policy's
    // scheduleKey did not change. Rebuild both caches and re-evaluate every
    // waiter against its own rule.
    this.routePolicies.clear()
    this.nextChangeCache.clear()
    this._recheckWaiters()
    // A background cost-meter refresh can change the next boundary while
    // callers are still waiting. Rebuild the one timer against the new rule.
    this._scheduleWake()
    if (this.state.parking && Object.keys(this.state.parking).length > 0) {
      void this._reconcileParking('policy').catch((error) => {
        this._log('warn', 'could not reconcile parking after policy change', error)
      })
    }
  }

  /**
   * The peak/off-peak policy for one model route.
   *
   * dsh-cost-meter exposes `billingMode` per provider/model: DeepSeek's own
   * routes are `deepseek-peak`, OpenCode Go's peak-billed models are
   * `utc-peak` (UTC weekdays, no Chinese-holiday exception), and its flat
   * models are `flat`. Without a usable snapshot the shared policy is only
   * valid for natively peak-billed DeepSeek routes; opencode-go is left
   * unmanaged because its flat/utc-peak split cannot be inferred.
   */
  _policyFor(provider, model) {
    if (this.state.settings.ruleSource === 'builtin' || this.costSnapshot?.status !== 'ok') {
      if (COST_CLASSIFIED_PROVIDERS.has(provider)) {
        return {
          ...this.policy,
          status: 'unavailable',
          reason: 'cost-meter-required',
          schedule: null,
          peakBilled: null,
        }
      }
      return this.policy
    }
    const key = `${typeof provider === 'string' ? provider : ''}\u0000${typeof model === 'string' ? model : ''}`
    let policy = this.routePolicies.get(key)
    if (policy === undefined) {
      policy = costPolicyFor(
        this.state.settings.ruleSource,
        this.costSnapshot,
        this.state.settings.paddingBeforeMs,
        this.state.settings.paddingAfterMs,
        this.now(),
        provider,
        model,
      )
      this.routePolicies.set(key, policy)
    }
    return policy
  }

  /** Whether this route's policy has enough billing evidence to hold it. */
  _routeIsPeakBilled(provider, policy) {
    if (policy.peakBilled === false) return false
    if (COST_CLASSIFIED_PROVIDERS.has(provider)) return policy.peakBilled === true
    return true
  }

  async refreshPolicy(force = false) {
    const now = this.now()
    if (!force && this.policyFreshAt !== 0 && now - this.policyFreshAt < POLICY_TTL_MS) return this.policy
    if (this.policyTask) return this.policyTask
    this.policyTask = (async () => {
      const source = this.state.settings.ruleSource
      if (source === 'builtin') {
        this.costSnapshot = { status: 'not-read' }
        this._setPolicy(builtinPolicy(this.now()))
        this.policyFreshAt = this.now()
        return this.policy
      }

      const costMeter = typeof this.ctx?.get === 'function' ? this.ctx.get('costMeter') : undefined
      this.costPresent = Boolean(costMeter && typeof costMeter.getState === 'function')
      let snapshot
      if (!this.costPresent) {
        snapshot = { status: 'missing' }
      } else {
        try {
          const state = await withTimeout(costMeter.getState(), COST_STATE_TIMEOUT_MS, 'dsh-cost-meter getState')
          snapshot = { status: 'ok', state }
        } catch (error) {
          snapshot = { status: 'error', message: String(error?.message ?? error) }
        }
      }
      this.costSnapshot = snapshot
      // A settings edit can change the source while getState() is in flight.
      // Never publish that result as the current policy; the next overview /
      // settings response will refresh for the newly selected source.
      if (this.state.settings.ruleSource !== source) {
        this.policyFreshAt = 0
        return this.policy
      }
      const next = costPolicyFor(source, snapshot, this.state.settings.paddingBeforeMs, this.state.settings.paddingAfterMs, this.now())
      this._setPolicy(next)
      this.policyFreshAt = this.now()
      return this.policy
    })().finally(() => {
      this.policyTask = null
    })
    return this.policyTask
  }

  _nextChangeAtFor(policy, now = this.now()) {
    if (policy.status !== 'ok' || !policy.schedule) return null
    const key = scheduleKey(policy) + `|${this.state.settings.paddingBeforeMs}|${this.state.settings.paddingAfterMs}`
    const cached = this.nextChangeCache.get(key)
    if (cached && cached.key === key && cached.at <= now && (cached.value === null || cached.value > now)) return cached.value
    const value = nextGateChange(
      policy.schedule,
      now,
      this.state.settings.paddingBeforeMs,
      this.state.settings.paddingAfterMs,
    )
    this.nextChangeCache.set(key, { key, at: now, value })
    return value
  }

  _nextChangeAt(now = this.now()) {
    return this._nextChangeAtFor(this.policy, now)
  }

  /** Earliest boundary among the waiting calls' own route rules. */
  _nextWaitChangeAt(now = this.now()) {
    let next = null
    for (const waiter of this.waiters) {
      const value = this._nextChangeAtFor(this._policyFor(waiter.provider, waiter.model), now)
      if (value !== null && (next === null || value < next)) next = value
    }
    return next
  }

  _describePolicy(now = this.now(), policy = this.policy) {
    const schedule = policy.schedule
    const peakBilled = policy.peakBilled ?? null
    let known = false
    let phase = 'unavailable'
    let blockedNow = false
    let nextChangeAt = null
    if (policy.status === 'ok' && schedule) {
      const peak = isPeakAt(schedule, now)
      if (peak !== null) {
        known = true
        phase = peak ? 'peak' : 'valley'
        blockedNow = isGateBlocked(schedule, now, this.state.settings.paddingBeforeMs, this.state.settings.paddingAfterMs)
        nextChangeAt = this._nextChangeAtFor(policy, now)
      }
    }
    if (peakBilled === false) {
      // dsh-cost-meter marks this model `flat`: the provider is allowed, but
      // the model itself has no peak price, so nothing will be held.
      known = true
      phase = 'valley'
      blockedNow = false
      nextChangeAt = null
    }
    return {
      status: policy.status,
      source: policy.source ?? null,
      reason: policy.reason ?? null,
      fallbackFrom: policy.fallbackFrom ?? null,
      peakBilled,
      known,
      phase,
      blockedNow,
      nextChangeAt,
      windows: schedule?.windows ?? [],
      windowsLabel: schedule ? displayWindows(schedule) : '',
      coverageThrough: schedule?.coverageThrough ?? null,
      holidayCount: schedule?.holidays?.length ?? 0,
    }
  }

  _costInfo() {
    return {
      present: this.costPresent,
      status: this.costSnapshot?.status ?? 'unknown',
      message: this.costSnapshot?.message ?? null,
    }
  }

  async overview() {
    await this.ready
    if (this.now() - this.policyFreshAt >= POLICY_TTL_MS && this.state.settings.ruleSource !== 'builtin') {
      try {
        await this.refreshPolicy(true)
      } catch (error) {
        this._log('warn', 'could not refresh schedule for status', error)
      }
    }
    const settings = this.state.settings
    return {
      now: this.now(),
      settings: { ...clone(settings) },
      policy: this._describePolicy(),
      waitingTotal: this.waiters.size,
      parkedTotal: Object.keys(this.state.parking ?? {}).length,
      costMeter: this._costInfo(),
    }
  }

  async headerOf(sessionId) {
    const cached = this.headerCache.get(sessionId)
    if (cached !== undefined) return cached
    let header
    try {
      const agent = typeof this.ctx?.agents?.get === 'function' ? this.ctx.agents.get(sessionId) : undefined
      header = agent?.session?.header
    } catch {}
    if (!header) {
      const query = typeof this.ctx?.get === 'function' ? this.ctx.get('sessionQuery') : undefined
      if (query && typeof query.readSession === 'function') {
        try {
          const snapshot = await query.readSession(sessionId)
          header = snapshot?.session ?? snapshot?.header
        } catch {}
      }
    }
    if (header) this.headerCache.set(sessionId, header)
    return header
  }

  async resolveRoot(sessionId) {
    const known = this.rootCache.get(sessionId)
    if (known !== undefined) return known
    const trail = []
    let current = sessionId
    const seen = new Set()
    while (typeof current === 'string' && current.length > 0 && !seen.has(current)) {
      seen.add(current)
      trail.push(current)
      const header = await this.headerOf(current)
      if (!header || header.origin !== 'subagent' || !header.parentSession) break
      current = header.parentSession
    }
    const root = trail[trail.length - 1] ?? sessionId
    for (const id of trail) this.rootCache.set(id, root)
    return root
  }

  async sessionEnabled(sessionId) {
    const root = await this.resolveRoot(sessionId)
    return { root, enabled: this.state.sessions[root] === true }
  }

  onSessionCreated(session) {
    const header = session?.header ?? session?.session?.header
    if (!header || typeof header.id !== 'string') return
    this.headerCache.set(header.id, header)
    if (header.origin === 'subagent') return
    if (Object.prototype.hasOwnProperty.call(this.state.sessions, header.id)) return
    // The same event can accompany a resumed old session. Only a session whose
    // creation post-dates this plugin installation receives the current new-
    // session default. Existing sessions stay explicitly off until chosen.
    if (!Number.isFinite(header.createdAt) || header.createdAt < this.state.installedAt) return
    this.state.sessions[header.id] = this.state.settings.defaultNewSession
    this._save()
  }

  /**
   * A pre-step was refused because this turn reached its safe parking point.
   * The rejected messages were claimed by DSH and will not be logged by the
   * aborted turn, so keep them and replay them when the valley opens.
   */
  _recordRefusal(sessionId, payload) {
    const parking = this.state.parking ?? (this.state.parking = {})
    let entry = parking[sessionId]
    if (entry === undefined) entry = parking[sessionId] = { suspended: false, deferred: [] }
    this.parkingErrors.delete(sessionId)
    this.parkingIdleWaits.delete(sessionId)
    const messages = Array.isArray(payload?.messages) ? payload.messages : []
    for (const message of messages) {
      if (message?.role !== 'user' || !Array.isArray(message.content) || message.content.length === 0) continue
      entry.deferred.push({
        content: message.content,
        source: message.source && typeof message.source === 'object' ? message.source : { kind: 'user' },
        at: this.now(),
      })
    }
    // A rejected step after step 1 means a turn was in progress. Step 1 is a
    // fresh user input that has not entered the session log yet.
    if (payload?.step !== 1) entry.suspended = true
    if (messages.some((message) => message?.source?.kind === 'goal')) entry.goalBlocked = true
    const selection = payload?.modelSelection
    if (typeof selection?.provider === 'string') entry.provider = selection.provider
    if (typeof selection?.model === 'string') entry.model = selection.model
    entry.parkedAt ??= this.now()
    this._save()
    return entry
  }

  /**
   * `agent/pre-step` waterfall: at a peak, reject before DSH builds the model
   * request. DSH closes the turn as `blocked`, so the agent becomes idle.
   * A step already in progress is allowed to finish naturally; parking happens
   * at the next safe step boundary.
   */
  async preStep(payload, next) {
    if (this.disposed) return next()
    const settings = this.state.settings
    if (!settings.masterEnabled || !settings.turnParkingEnabled) return next()
    const agent = payload?.agent
    const sessionId = agent?.session?.id ?? agent?.id
    const selection = payload?.modelSelection
    if (typeof sessionId !== 'string' || sessionId.length === 0 || !selection) return next()
    if (payload.signal?.aborted) return next()
    let session
    try {
      session = await this.sessionEnabled(sessionId)
    } catch {
      return next()
    }
    if (this.disposed || payload.signal?.aborted) return next()
    if (!this.state.settings.masterEnabled || !this.state.settings.turnParkingEnabled) return next()
    if (!session.enabled) return next()
    if (!this._shouldHoldRoot(session.root, selection.provider, selection.model)) return next()
    this._recordRefusal(sessionId, payload)
    this._scheduleParkingWake()
    return { kind: 'reject' }
  }

  /** A cold session may be resumed during a valley; release any parked work. */
  onAgentCreated(agent) {
    const header = agent?.session?.header
    if (header && typeof header.id === 'string') this.headerCache.set(header.id, header)
    const sessionId = agent?.session?.id ?? agent?.id
    if (this.state.parking?.[sessionId] !== undefined) {
      void this._reconcileParking('agent-created').catch((error) => {
        this._log('warn', 'could not reconcile parking for created agent', error)
      })
    }
  }

  /**
   * A running parked agent may not be ready for a continuation yet. Wait for
   * its next idle boundary once per agent instead of polling or registering
   * the same callback on every reconcile pass.
   */
  _waitForParkingIdle(sessionId, agent) {
    if (this.parkingIdleWaits.get(sessionId) === agent) return
    if (typeof agent?.whenIdle !== 'function') return
    this.parkingIdleWaits.set(sessionId, agent)
    void Promise.resolve()
      .then(() => agent.whenIdle())
      .then(() => {
        if (this.parkingIdleWaits.get(sessionId) === agent) this.parkingIdleWaits.delete(sessionId)
        if (this.disposed) return
        void this._reconcileParking('agent-idle').catch((error) => {
          this._log('warn', 'could not reconcile parking after agent idle', error)
        })
      }, () => {
        if (this.parkingIdleWaits.get(sessionId) === agent) this.parkingIdleWaits.delete(sessionId)
      })
  }

  /** `agent/status` transition: reconcile as soon as a parked agent is idle again. */
  onAgentStatus(payload) {
    if (payload?.status !== 'idle') return
    const agent = payload?.agent
    const sessionId = agent?.session?.id ?? agent?.id
    if (typeof sessionId !== 'string' || sessionId.length === 0) return
    if (this.state.parking?.[sessionId] === undefined) return
    this.parkingIdleWaits.delete(sessionId)
    void this._reconcileParking('agent-idle').catch((error) => {
      this._log('warn', 'could not reconcile parking after agent became idle', error)
    })
  }

  _liveAgent(sessionId) {
    try {
      return typeof this.ctx?.agents?.get === 'function' ? this.ctx.agents.get(sessionId) : undefined
    } catch {
      return undefined
    }
  }

  _agentRoute(agent) {
    try {
      const current = typeof agent?.model?.current === 'function' ? agent.model.current() : undefined
      if (typeof current?.provider === 'string' && typeof current?.model === 'string') {
        return { provider: current.provider, model: current.model }
      }
    } catch {}
    try {
      const logged = typeof agent?.session?.requestHeader === 'function' ? agent.session.requestHeader()?.config : undefined
      if (typeof logged?.provider === 'string' && typeof logged?.model === 'string') {
        return { provider: logged.provider, model: logged.model }
      }
    } catch {}
    try {
      if (typeof agent?.options?.provider === 'string' && typeof agent?.options?.model === 'string') {
        return { provider: agent.options.provider, model: agent.options.model }
      }
    } catch {}
    return undefined
  }

  /** Re-arm a goal round that the goals plugin may have parked when pre-step was rejected. */
  _rearmGoal(agent) {
    const goals = typeof this.ctx?.get === 'function' ? this.ctx.get('goals') : undefined
    if (!goals || typeof goals.get !== 'function' || typeof goals.resume !== 'function') return
    try {
      const goal = goals.get(agent)
      if (goal === undefined || goal.phase !== 'active' || goal.activation === 'armed') return
      goals.resume(agent, { id: goal.id, revision: goal.revision })
    } catch (error) {
      this._log('warn', 'could not re-arm goal after parking', error)
    }
  }

  async _parkingStillNeeded(sessionId, entry, agent) {
    const settings = this.state.settings
    if (!settings.masterEnabled || !settings.turnParkingEnabled) return false
    let session
    try {
      session = await this.sessionEnabled(sessionId)
    } catch {
      return true
    }
    if (!session.enabled) return false
    // Prefer the live agent's actual route: the user may have switched models
    // or the route may now be flat/unmanaged since the refusal was recorded.
    let route = agent ? this._agentRoute(agent) : undefined
    if ((typeof route?.provider !== 'string' || typeof route?.model !== 'string')
      && typeof entry.provider === 'string' && typeof entry.model === 'string') {
      route = { provider: entry.provider, model: entry.model }
    }
    if (typeof route?.provider !== 'string' || typeof route?.model !== 'string') return true
    return this._shouldHoldRoot(session.root, route.provider, route.model)
  }

  _recordParkingFailure(sessionId, message) {
    const text = typeof message === 'string' && message.length > 0 ? message : String(message ?? 'unknown')
    this.parkingErrors.set(sessionId, { message: text, at: this.now() })
    this._log('warn', `could not resume parked session "${sessionId}": ${text}`)
  }

  _releaseParkedAgent(agent, sessionId, entry) {
    if (entry.goalBlocked) this._rearmGoal(agent)
    let sentSuspended = false
    let delivered = 0
    try {
      if (typeof agent?.followup !== 'function') throw new Error('agent has no followup method')
      if (entry.suspended) {
        agent.followup(parkingResumeMessage())
        sentSuspended = true
      }
      for (const item of entry.deferred) {
        agent.followup(userMessageFromParking(item.content, item.source))
        delivered += 1
      }
    } catch (error) {
      this._log('warn', `could not release parked turn for session "${sessionId}"`, error)
      this._recordParkingFailure(sessionId, error?.message ?? String(error))
      if (sentSuspended) entry.suspended = false
      if (delivered > 0) entry.deferred.splice(0, delivered)
      if (!entry.suspended && entry.deferred.length === 0) delete this.state.parking[sessionId]
      this._save()
      return false
    }
    delete this.state.parking[sessionId]
    this.parkingErrors.delete(sessionId)
    this.parkingIdleWaits.delete(sessionId)
    this._save()
    return true
  }

  _parkingRoute(sessionId, entry, agent = this._liveAgent(sessionId)) {
    const live = agent ? this._agentRoute(agent) : undefined
    if (typeof live?.provider === 'string' && typeof live?.model === 'string') return live
    if (typeof entry?.provider === 'string' && typeof entry?.model === 'string') {
      return { provider: entry.provider, model: entry.model }
    }
    return undefined
  }

  /**
   * Delay until the next useful parking reconciliation. A parked session that
   * is blocked by the current peak gate waits for the *release* boundary
   * (`nextGateChange` from a blocked state is block→open). A valley/stale
   * record, a disabled setting, or an unknown rule gets a short retry instead
   * of being scheduled to tomorrow's peak start.
   */
  _parkingWakeDelay(now = this.now()) {
    const settings = this.state.settings
    let delay = null
    for (const [sessionId, entry] of Object.entries(this.state.parking ?? {})) {
      if (!entry.suspended && (entry.deferred?.length ?? 0) === 0) return 0
      if (!settings.masterEnabled || !settings.turnParkingEnabled) continue
      const route = this._parkingRoute(sessionId, entry)
      if (route === undefined) continue
      const policy = this._policyFor(route.provider, route.model)
      if (policy.status !== 'ok' || !policy.schedule || !this._routeIsPeakBilled(route.provider, policy)) continue
      if (!isGateBlocked(policy.schedule, now, settings.paddingBeforeMs, settings.paddingAfterMs)) continue
      const releaseAt = this._nextChangeAtFor(policy, now)
      if (releaseAt === null) continue
      const candidate = Math.max(250, releaseAt - now + 50)
      if (delay === null || candidate < delay) delay = candidate
    }
    return Math.min(delay ?? PARKING_RETRY_MS, 2_147_000_000)
  }

  _scheduleParkingWake() {
    if (this.parkingTimer !== null) {
      clearTimeout(this.parkingTimer)
      this.parkingTimer = null
    }
    if (this.disposed || Object.keys(this.state.parking ?? {}).length === 0) return
    const delay = this._parkingWakeDelay(this.now())
    this.parkingTimer = setTimeout(() => {
      this.parkingTimer = null
      void this._reconcileParking('parking-boundary').catch((error) => {
        this._log('warn', 'parking reconciliation failed at boundary', error)
      })
    }, delay)
    this.parkingTimer.unref?.()
  }

  /**
   * Reconcile every parked session against the current instant. Each session
   * has an in-flight claim so startup, boundary, rule-refresh, and agent
   * triggers cannot deliver a resume twice.
   */
  async _reconcileParking(reason = 'tick') {
    if (this.disposed) return
    const sessionIds = Object.keys(this.state.parking ?? {})
    if (sessionIds.length > 0) {
      await Promise.all(sessionIds.map((sessionId) =>
        this._reconcileParkedSession(sessionId, reason).catch((error) => {
          this._log('warn', `parking reconciliation failed for session "${sessionId}" (${reason})`, error)
        })))
    }
    if (!this.disposed) this._scheduleParkingWake()
  }

  async _reconcileParkedSession(sessionId, reason) {
    for (;;) {
      const existing = this.parkingClaims.get(sessionId)
      if (existing !== undefined) {
        // Coalesce with the in-flight pass, then run one more check for this
        // trigger: the state may have changed while that pass was awaiting.
        try {
          await existing
        } catch {}
        if (this.disposed || this.state.parking?.[sessionId] === undefined) return
        continue
      }
      const task = (async () => {
        try {
          await this._reconcileParkedSessionNow(sessionId)
        } finally {
          if (this.parkingClaims.get(sessionId) === task) this.parkingClaims.delete(sessionId)
        }
      })()
      this.parkingClaims.set(sessionId, task)
      await task
      return
    }
  }

  /** Resolve or resume a cold Session through the public Session Controller. */
  async _resolveParkedAgent(sessionId) {
    const controller = typeof this.ctx?.get === 'function' ? this.ctx.get('sessionController') : undefined
    if (controller === undefined || typeof controller.resolveAgent !== 'function') {
      this._recordParkingFailure(sessionId, 'sessionController-unavailable: cannot resume a cold session')
      return undefined
    }
    try {
      const result = await controller.resolveAgent(sessionId)
      if (result !== null && typeof result === 'object' && result.agent !== undefined) return result.agent
      const failure = result?.error
      this._recordParkingFailure(sessionId,
        typeof failure?.message === 'string' ? failure.message : (failure?.code ?? 'resolveAgent-failed'))
    } catch (error) {
      this._recordParkingFailure(sessionId, error?.message ?? String(error))
    }
    return undefined
  }

  async _reconcileParkedSessionNow(sessionId) {
    if (this.disposed) return
    const entry = this.state.parking?.[sessionId]
    if (entry === undefined) return
    if (!entry.suspended && (entry.deferred?.length ?? 0) === 0) {
      delete this.state.parking[sessionId]
      this.parkingErrors.delete(sessionId)
      this.parkingIdleWaits.delete(sessionId)
      this._save()
      return
    }
    let agent = this._liveAgent(sessionId)
    let needed = true
    try {
      needed = await this._parkingStillNeeded(sessionId, entry, agent)
    } catch (error) {
      this._log('warn', `could not evaluate parked session "${sessionId}"`, error)
      return
    }
    if (this.disposed) return

    if (needed) {
      // Still peak-blocked: wait for the next real release boundary. If the
      // agent is mid-turn, come back once it is idle.
      this.parkingErrors.delete(sessionId)
      if (agent?.status === 'running') this._waitForParkingIdle(sessionId, agent)
      return
    }

    // Off-peak, or the route / settings changed so parking is no longer wanted.
    if (agent === undefined) {
      agent = await this._resolveParkedAgent(sessionId)
      if (this.disposed || agent === undefined) return
    }
    if (agent.status === 'running') {
      this._waitForParkingIdle(sessionId, agent)
      return
    }
    this._releaseParkedAgent(agent, sessionId, entry)
  }

  _waitForRelease(record, signal) {
    return new Promise((resolve) => {
      let settled = false
      const waiter = {
        sessionId: record.sessionId,
        rootId: record.rootId,
        provider: record.provider,
        model: record.model,
        purpose: record.purpose,
        enqueuedAt: this.now(),
        signal,
        finish: (outcome) => {
          if (settled) return
          settled = true
          if (signal) signal.removeEventListener('abort', onAbort)
          this.waiters.delete(waiter)
          resolve(outcome)
          this._scheduleWake()
        },
      }
      const onAbort = () => waiter.finish('aborted')
      if (signal) signal.addEventListener('abort', onAbort, { once: true })
      this.waiters.add(waiter)
      this._scheduleWake()
    })
  }

  _stillManaged(waiter) {
    const settings = this.state.settings
    if (this.disposed || !settings.masterEnabled) return false
    if (!this._managesProvider(waiter.provider)) return false
    if (!this._routeIsPeakBilled(waiter.provider, this._policyFor(waiter.provider, waiter.model))) return false
    if (this.state.sessions[waiter.rootId] !== true) return false
    return true
  }

  _shouldHoldNow(waiter) {
    if (!this._stillManaged(waiter)) return false
    const policy = this._policyFor(waiter.provider, waiter.model)
    if (policy.status !== 'ok' || !policy.schedule) return false
    return isGateBlocked(
      policy.schedule,
      this.now(),
      this.state.settings.paddingBeforeMs,
      this.state.settings.paddingAfterMs,
    )
  }

  _recheckWaiters() {
    if (this.disposed) return
    for (const waiter of [...this.waiters]) {
      if (waiter.signal?.aborted) waiter.finish('aborted')
      else if (!this._stillManaged(waiter)) waiter.finish('released')
      else if (!this._shouldHoldNow(waiter)) waiter.finish('allowed')
    }
  }

  _scheduleWake() {
    if (this.wakeTimer !== null) {
      clearTimeout(this.wakeTimer)
      this.wakeTimer = null
    }
    if (this.disposed || this.waiters.size === 0) return
    const now = this.now()
    const next = this._nextWaitChangeAt(now)
    if (next === null) {
      queueMicrotask(() => this._recheckWaiters())
      return
    }
    let delay = next === null ? 15 * 60_000 : Math.max(250, next - now + 50)
    if (delay > 2_147_000_000) delay = 2_147_000_000
    this.wakeTimer = setTimeout(() => {
      this.wakeTimer = null
      this._recheckWaiters()
      this._scheduleWake()
    }, delay)
    this.wakeTimer.unref?.()
  }

  async _wait(record) {
    if (record.signal?.aborted) return 'aborted'
    return this._waitForRelease(record, record.signal)
  }

  async *_gatedStream(options, next) {
    await this.ready
    const signal = options?.signal
    if (this.disposed || !this.state.settings.masterEnabled || !this._managesProvider(options?.provider)) {
      yield* next()
      return
    }
    if (signal?.aborted) {
      signal.throwIfAborted()
      return
    }
    let session
    try {
      session = await this.sessionEnabled(options.sessionId)
    } catch (error) {
      this._log('warn', 'could not resolve session toggle', error)
      yield* next()
      return
    }
    if (!session.enabled) {
      yield* next()
      return
    }
    if (signal?.aborted) {
      signal.throwIfAborted()
      return
    }
    if (!this._shouldHoldRoot(session.root, options.provider, options.model)) {
      yield* next()
      return
    }

    const outcome = await this._wait({
      sessionId: options.sessionId,
      rootId: session.root,
      provider: options.provider,
      model: options.model,
      purpose: options.purpose,
      signal,
    })
    if (outcome === 'aborted' || signal?.aborted) {
      if (signal) signal.throwIfAborted()
      const error = new Error('dsh-offpeak: request canceled while waiting')
      error.name = 'AbortError'
      throw error
    }
    // A disposal releases the wait rather than stranding a caller. Other
    // outcomes all mean the original request can be sent unchanged.
    yield* next()
  }

  _shouldHoldRoot(rootId, provider, model) {
    const settings = this.state.settings
    if (!settings.masterEnabled || !this._managesProvider(provider)) return false
    if (this.state.sessions[rootId] !== true) return false
    const policy = this._policyFor(provider, model)
    if (!this._routeIsPeakBilled(provider, policy)) return false
    if (policy.status !== 'ok' || !policy.schedule) return false
    return isGateBlocked(
      policy.schedule,
      this.now(),
      settings.paddingBeforeMs,
      settings.paddingAfterMs,
    )
  }

  /** llm/stream waterfall handler. Returns the original iterable unless gated. */
  intercept(options, next) {
    if (this.disposed) return next()
    if (!this.state.settings.masterEnabled) return next()
    if (!this._managesProvider(options?.provider)) return next()
    if (typeof options?.sessionId !== 'string' || options.sessionId.length === 0) return next()
    return this._gatedStream(options, next)
  }

  async releaseWaiting() {
    const count = this.waiters.size
    for (const waiter of [...this.waiters]) waiter.finish('released')
    this._scheduleWake()
    return count
  }

  async setSessionEnabled(sessionId, enabled) {
    const { root } = await this.sessionEnabled(sessionId)
    this.state.sessions[root] = enabled === true
    this._save()
    this._recheckWaiters()
    this._scheduleWake()
    await this._reconcileParking('session-toggle')
    return this.sessionSnapshot(sessionId)
  }

  async sessionSnapshot(sessionId) {
    const overview = await this.overview()
    const { root, enabled } = await this.sessionEnabled(sessionId)
    let waiting = 0
    for (const waiter of this.waiters) if (waiter.rootId === root) waiting += 1
    // The toggle text should follow this session's most recent model route:
    // an OpenCode Go DeepSeek call does not share official DeepSeek's holiday
    // exception. Without a recorded route we keep showing the shared policy.
    let policy = this.policy
    const parked = this.state.parking?.[sessionId]
    let agent
    try {
      agent = this._liveAgent(sessionId)
    } catch {}
    let route = this._agentRoute(agent)
    if (typeof route?.provider !== 'string' && parked !== undefined) {
      route = this._parkingRoute(sessionId, parked, undefined)
    }
    if (typeof route?.provider === 'string') policy = this._policyFor(route.provider, route.model)
    let blockedNow = false
    if (parked !== undefined) {
      try {
        blockedNow = await this._parkingStillNeeded(sessionId, parked, agent)
      } catch {}
    }
    const now = this.now()
    const releaseAt = blockedNow ? this._nextChangeAtFor(policy, now) : null
    const failure = this.parkingErrors.get(sessionId)
    let state = 'idle'
    if (parked !== undefined) {
      if (blockedNow) state = 'waiting'
      else if (this.parkingClaims.has(sessionId)) state = 'releasing'
      else if (failure !== undefined) state = 'error'
      else state = 'stale'
    }
    return {
      ...overview,
      policy: this._describePolicy(now, policy),
      sessionId,
      rootId: root,
      inherited: root !== sessionId,
      enabled,
      waiting,
      parking: {
        enabled: this.state.settings.turnParkingEnabled === true,
        parked: parked !== undefined,
        suspended: parked?.suspended === true,
        deferred: parked?.deferred?.length ?? 0,
        blockedNow,
        releaseAt,
        state,
        ...(failure === undefined ? {} : { error: failure.message, errorAt: failure.at }),
      },
    }
  }

  async updateSettings(patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('invalid settings payload')
    const prevSource = this.state.settings.ruleSource
    const wasMaster = this.state.settings.masterEnabled
    for (const key of ['masterEnabled', 'defaultNewSession', 'turnParkingEnabled']) {
      if (key in patch && typeof patch[key] !== 'boolean') throw new Error(`${key} must be a boolean`)
    }
    if ('ruleSource' in patch && !SOURCES.has(patch.ruleSource)) throw new Error('ruleSource must be auto, cost-meter or builtin')
    if ('masterEnabled' in patch) this.state.settings.masterEnabled = patch.masterEnabled
    if ('defaultNewSession' in patch) this.state.settings.defaultNewSession = patch.defaultNewSession
    if ('turnParkingEnabled' in patch) this.state.settings.turnParkingEnabled = patch.turnParkingEnabled
    if ('ruleSource' in patch) this.state.settings.ruleSource = patch.ruleSource
    this._save()
    if (this.state.settings.ruleSource !== prevSource || (!wasMaster && this.state.settings.masterEnabled && this.policyFreshAt === 0)) {
      this.policyFreshAt = 0
      await this.refreshPolicy(true)
    }
    this._recheckWaiters()
    this._scheduleWake()
    await this._reconcileParking('settings')
    return this.overview()
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    if (this.wakeTimer !== null) {
      clearTimeout(this.wakeTimer)
      this.wakeTimer = null
    }
    if (this.policyTimer !== null) {
      clearInterval(this.policyTimer)
      this.policyTimer = null
    }
    if (this.parkingTimer !== null) {
      clearTimeout(this.parkingTimer)
      this.parkingTimer = null
    }
    for (const waiter of [...this.waiters]) waiter.finish('disposed')
  }
}

export function createOffpeakRuntime(ctx, config = {}, deps = {}) {
  return new OffpeakRuntime(ctx, config, deps)
}
