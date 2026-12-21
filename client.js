window.__ModuleLoader__.load({
  id: 'dsh-offpeak',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'dsh-offpeak'

    const zh = {
      label: '峰停谷续',
      loading: '峰停谷续…',
      turnOn: '点击开启峰停谷续',
      turnOff: '点击关闭峰停谷续',
      on: '已开启峰停谷续',
      off: '未开启峰停谷续',
      waitingTitle: '峰时等待中，下一次放行：',
      valleyTitle: '当前谷时，模型调用正常放行',
      peakWarmupTitle: '即将进入峰时，新模型调用会等待',
      flatModel: '当前模型不按峰谷计费，调用直接放行',
      masterOff: '全局总开关未开启，峰停谷续暂不生效',
      inherited: '这是子会话：开关跟随所属顶层会话',
      waitingSuffix: ' 个调用等待中',
      unknownTime: '时间未知',
      masterTitle: '启用峰停谷续',
      masterDesc: '总开关开启后，只有同时打开了本会话开关的会话受管。关闭会立即放行所有等待中的模型调用。',
      defaultTitle: '新会话默认开启',
      defaultDesc: '只影响之后新建的顶层会话。已有会话和用户单独设置过的开关不会被改写。',
      turnParkingTitle: '峰时整轮停车',
      turnParkingDesc: '开启后，峰时会等当前步骤安全结束，再在下个步骤入口停住整轮，界面回到空闲，谷时自动继续。关闭本项、总开关或会话开关会立即继续已停车的轮次。',
      sourceTitle: '峰谷规则来源',
      sourceDesc: '时段和节假日在这一个来源中决定。自动：优先使用 dsh-cost-meter，读不到时回退到内置官方规则。',
      sourceAuto: '自动：优先 dsh-cost-meter',
      sourceCost: '只使用 dsh-cost-meter',
      sourceBuiltin: '只使用内置官方规则',
      statusTitle: '当前状态',
      phasePeak: '峰时',
      phaseValley: '谷时',
      phaseUnknown: '无法判断',
      phaseUnavailable: '规则未生效',
      nowBlocking: '新模型调用会等待',
      nowAllowing: '模型调用放行',
      nextChange: '下一次变化：',
      none: '无',
      sourceUsing: '正在使用：',
      sourceCostLabel: 'dsh-cost-meter',
      sourceBuiltinLabel: '内置官方规则',
      fallbackNote: 'dsh-cost-meter 的规则当前不可用，已回退到内置官方规则。',
      windows: '北京时间峰时窗口：',
      coverage: '规则覆盖至：',
      holidays: '节假日条目：',
      countUnit: ' 条',
      waitingTotal: '正在等待的模型调用：',
      releaseAction: '放行当前等待',
      releaseDone: '已放行当前等待的调用。',
      releaseFailed: '放行失败',
      refresh: '刷新',
      retry: '重试',
      masterOffNote: '总开关未开启：任何会话都不会被拦截。',
      unavailableNote: '当前规则不能判断峰谷：模型调用会直接放行。',
      costHint: '要修改时段或节假日，请到 设置 → 费用 → 价格 → 同步与规则。',
      saveFailed: '保存失败',
      summaryOff: '峰停谷续：总开关关闭',
      summaryOn: '峰停谷续：总开关开启',
      summaryDefault: '新会话默认开启',
      summaryDefaultOff: '新会话默认关闭',
      parkedStatus: '已停车 · 等待至 ',
      parkedStatusNoTime: '已停车 · 等待谷时',
      parkedTitle: '峰时整轮已停车，下一次放行：',
      parkedTotal: '已停车的轮次：',
      parkedValleyRecovering: '谷时已到，正在恢复…',
      parkedValleyError: '谷时已到，恢复失败，将自动重试',
      parkedStatusRecovering: '谷时已到 · 正在恢复',
      parkedStatusError: '谷时已到 · 恢复失败，将重试',
      sessionSwitchLabel: '本会话峰停谷续开关',
      statusDisabled: '未开启',
      statusValley: '谷时 · 已开启',
      statusPeak: '峰时 · 已开启',
      statusFlat: '不按峰谷计费 · 已开启',
      statusWaiting: '峰时等待至 ',
      statusWarmup: '即将峰时 · 已开启',
      statusUnavailable: '规则不可用 · 放行',
      statusLoadFailedShort: '状态不可用',
      masterOffStatus: '总开关关闭',
      masterOffSessionOn: '总开关关闭 · 本会话已开启',
      masterOffHint: '请到 插件 → 峰停谷续 的插件页面开启总开关',
      statusSuffix: ' · ',
      openSettings: '打开峰停谷续设置',
      settingsHeading: '峰停谷续设置',
      reasonCostDisabled: 'dsh-cost-meter 的“启用峰谷计价”没有开启。',
      reasonCostMissing: '没有连接到 dsh-cost-meter。',
      reasonCostError: '读取 dsh-cost-meter 的状态失败。',
      reasonInvalid: 'dsh-cost-meter 返回的峰谷规则无法使用。',
      reasonExpired: '内置规则已超出覆盖日期。',
      statusLoadFailed: '状态读取失败',
      busy: '处理中…',
    }

    const en = {
      label: 'Peak pause',
      loading: 'Peak pause…',
      turnOn: 'Turn peak pause on for this session',
      turnOff: 'Turn peak pause off for this session',
      on: 'Peak pause is on',
      off: 'Peak pause is off',
      waitingTitle: 'Waiting for off-peak; next release: ',
      valleyTitle: 'Off-peak now; model calls pass through',
      peakWarmupTitle: 'Peak is about to start; new model calls will wait',
      flatModel: 'The current model is flat priced; calls pass through',
      masterOff: 'The master switch is off; peak pause has no effect',
      inherited: 'This is a subagent session; its switch belongs to the top-level session',
      waitingSuffix: ' call(s) waiting',
      unknownTime: 'time unknown',
      masterTitle: 'Enable peak pause',
      masterDesc: 'When on, only sessions with their own switch on are gated. Turning it off releases all waiting model calls immediately.',
      defaultTitle: 'On by default for new sessions',
      defaultDesc: 'Affects top-level sessions created afterwards. Existing sessions and explicit choices are never rewritten.',
      turnParkingTitle: 'Park the whole turn at peak',
      turnParkingDesc: 'At peak, let the current step finish safely, then stop the turn at the next step boundary so the agent becomes idle; resume automatically off-peak. Turning off this setting, the master switch, or the session switch releases parked turns immediately.',
      sourceTitle: 'Peak schedule source',
      sourceDesc: 'One source decides the windows and holidays. Auto prefers dsh-cost-meter and falls back to the built-in official schedule when it cannot be read.',
      sourceAuto: 'Auto: prefer dsh-cost-meter',
      sourceCost: 'Only dsh-cost-meter',
      sourceBuiltin: 'Only the built-in official schedule',
      statusTitle: 'Current state',
      phasePeak: 'Peak',
      phaseValley: 'Off-peak',
      phaseUnknown: 'Unknown',
      phaseUnavailable: 'Rule inactive',
      nowBlocking: 'New model calls wait',
      nowAllowing: 'Model calls pass through',
      nextChange: 'Next change: ',
      none: 'none',
      sourceUsing: 'Using: ',
      sourceCostLabel: 'dsh-cost-meter',
      sourceBuiltinLabel: 'Built-in official schedule',
      fallbackNote: 'dsh-cost-meter is unavailable; the built-in official schedule is in use.',
      windows: 'Beijing peak windows: ',
      coverage: 'Rule covers through: ',
      holidays: 'Holiday entries: ',
      countUnit: '',
      waitingTotal: 'Model calls waiting: ',
      releaseAction: 'Release waiting calls now',
      releaseDone: 'Released the current waiting calls.',
      releaseFailed: 'Could not release waiting calls',
      refresh: 'Refresh',
      retry: 'Retry',
      masterOffNote: 'Master switch is off: no session is gated.',
      unavailableNote: 'The current rule cannot determine the window; model calls pass through.',
      costHint: 'Change windows or holidays in Settings → Cost → Pricing → Sync & rules.',
      saveFailed: 'Could not save',
      summaryOff: 'Peak pause: master off',
      summaryOn: 'Peak pause: master on',
      summaryDefault: 'New sessions default on',
      summaryDefaultOff: 'New sessions default off',
      parkedStatus: 'Parked · until ',
      parkedStatusNoTime: 'Parked · waiting for off-peak',
      parkedTitle: 'Whole turn parked for peak; next release: ',
      parkedTotal: 'Parked turns: ',
      parkedValleyRecovering: 'Off-peak reached; resuming…',
      parkedValleyError: 'Off-peak reached; resume failed, will retry',
      parkedStatusRecovering: 'Off-peak · resuming',
      parkedStatusError: 'Off-peak · resume failed, retrying',
      sessionSwitchLabel: 'Peak pause for this session',
      statusDisabled: 'Off',
      statusValley: 'Off-peak · on',
      statusPeak: 'Peak · on',
      statusFlat: 'Flat priced · on',
      statusWaiting: 'Peak wait until ',
      statusWarmup: 'Peak soon · on',
      statusUnavailable: 'Rule unavailable · pass through',
      statusLoadFailedShort: 'Status unavailable',
      masterOffStatus: 'Master switch off',
      masterOffSessionOn: 'Master off · this session is on',
      masterOffHint: 'Open the Peak pause plugin page and turn on the master switch',
      statusSuffix: ' · ',
      openSettings: 'Open peak pause settings',
      settingsHeading: 'Peak pause settings',
      reasonCostDisabled: '“Enable peak pricing” is off in dsh-cost-meter.',
      reasonCostMissing: 'dsh-cost-meter is not connected.',
      reasonCostError: 'Could not read dsh-cost-meter state.',
      reasonInvalid: 'The peak schedule returned by dsh-cost-meter is unusable.',
      reasonExpired: 'The built-in schedule is past its coverage date.',
      statusLoadFailed: 'Could not load status',
      busy: 'Working…',
    }

    const FALLBACK = zh
    const STYLE = [
      '.offp-toggle{display:inline-flex;align-items:center;gap:7px;padding:2px 4px;border:0;border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;line-height:1;cursor:pointer;user-select:none}',
      '.offp-toggle:disabled{cursor:default;opacity:.55}',
      '.offp-toggle:not(:disabled):hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 9%,transparent);color:var(--dsw-alias-label-primary)}',
      '.offp-toggle:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '.offp-toggle-track{position:relative;display:block;flex:none;width:34px;height:19px;border-radius:999px;background:var(--dsw-alias-border-l3,var(--dsw-alias-border-l2));transition:background .18s ease}',
      '.offp-toggle-knob{position:absolute;top:2px;left:2px;width:15px;height:15px;border-radius:50%;background:var(--dsw-alias-switch-thumb,var(--dsw-alias-bg-base));transition:transform .18s ease}',
      '.offp-toggle.is-on .offp-toggle-track{background:var(--dsw-alias-brand-primary)}',
      '.offp-toggle.is-on .offp-toggle-knob{background:var(--dsw-alias-label-primary-foreground,var(--dsw-alias-bg-base))}',
      '.offp-toggle.is-on .offp-toggle-knob{transform:translateX(15px)}',
      '.offp-toggle.is-peak .offp-toggle-track{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 72%,var(--dsw-alias-label-primary))}',
      '.offp-toggle.is-on{color:var(--dsw-alias-label-primary)}',
      '.offp-toggle-label{font-size:11px;font-weight:600;white-space:nowrap}',
      '.offp-toggle-state{font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap}',
      '.offp-settings{display:flex;flex-direction:column;gap:12px;padding:2px 0 16px;color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5}',
      '.offp-settings-heading{font-size:15px;font-weight:600;margin:0}',
      '.offp-setting{display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:8px 24px;padding:11px 0;border-bottom:1px solid var(--dsw-alias-border-l1)}',
      '.offp-setting-main{min-width:0;flex:1 1 260px}',
      '.offp-setting-title{font-weight:600}',
      '.offp-setting-desc{margin-top:2px;color:var(--dsw-alias-label-secondary);font-size:12px}',
      '.offp-switch{flex:none;position:relative;width:36px;height:20px;border:0;border-radius:999px;background:var(--dsw-alias-border-l3,var(--dsw-alias-border-l2));cursor:pointer;padding:0}',
      '.offp-switch:disabled{opacity:.55;cursor:default}',
      '.offp-switch:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '.offp-switch span{position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-switch-thumb,var(--dsw-alias-bg-base));transition:transform .18s ease}',
      '.offp-switch[aria-checked=true]{background:var(--dsw-alias-brand-primary)}',
      '.offp-switch[aria-checked=true] span{background:var(--dsw-alias-label-primary-foreground,var(--dsw-alias-bg-base))}',
      '.offp-switch[aria-checked=true] span{transform:translateX(16px)}',
      '.offp-status{margin-top:4px;padding:12px 14px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}',
      '.offp-status-title{font-weight:600;margin-bottom:3px}',
      '.offp-status-row{color:var(--dsw-alias-label-secondary);font-size:12px}',
      '.offp-status ul{margin:4px 0 0;padding-left:18px}',
      '.offp-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-top:8px}',
      '.offp-button{border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;padding:4px 10px;cursor:pointer}',
      '.offp-button:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}',
      '.offp-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '.offp-button:disabled{opacity:.55;cursor:default}',
      '.offp-select{max-width:100%;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;padding:4px 8px}',
      '.offp-error{color:var(--dsw-alias-state-error-primary);font-size:12px}',
      '.offp-muted{color:var(--dsw-alias-label-secondary);font-size:12px}',
      '.offp-summary{font-size:12px;color:var(--dsw-alias-label-secondary)}',
      '@media (max-width:480px){.offp-setting{gap:8px 16px}.offp-setting-main{flex-basis:180px}.offp-select{max-width:100%}}',
      '@media (prefers-reduced-motion:reduce){.offp-toggle-track,.offp-toggle-knob,.offp-switch,.offp-switch span{transition:none}}',
    ].join('')

    function useT(props) {
      return typeof props?.t === 'function' ? props.t : (key) => FALLBACK[key] ?? key
    }

    async function api(path, options) {
      const response = await fetch(path, {
        ...options,
        headers: {
          accept: 'application/json',
          ...(options?.body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(options?.headers ?? {}),
        },
      })
      let body
      try {
        body = await response.json()
      } catch {
        throw new Error(`HTTP ${response.status}`)
      }
      if (!response.ok || !body?.ok) throw new Error(body?.error || `HTTP ${response.status}`)
      return body.value
    }

    function usePolling(path, intervalMs) {
      const [value, setValue] = React.useState(null)
      const [error, setError] = React.useState('')
      const [nonce, setNonce] = React.useState(0)
      const load = React.useCallback(async () => {
        try {
          const next = await api(path)
          setValue(next)
          setError('')
          return next
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
          return undefined
        }
      }, [path])
      React.useEffect(() => {
        let live = true
        const run = () => {
          if (!live) return
          void load()
        }
        run()
        const timer = setInterval(run, intervalMs)
        return () => {
          live = false
          clearInterval(timer)
        }
      }, [load, intervalMs, nonce])
      const refresh = React.useCallback(() => {
        void load()
        setNonce((value) => value + 1)
      }, [load])
      return { value, setValue, error, setError, refresh }
    }

    function formatTime(ms) {
      if (!Number.isFinite(ms)) return ''
      try {
        return new Intl.DateTimeFormat(undefined, {
          timeZone: 'Asia/Shanghai',
          month: 'numeric',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        }).format(new Date(ms))
      } catch {
        return new Date(ms).toLocaleTimeString()
      }
    }

    function titleFor(snapshot, t) {
      if (!snapshot) return t('loading')
      if (!snapshot.settings?.masterEnabled) {
        return t('masterOff') + '\n' + t('masterOffHint') + (snapshot.inherited ? '\n' + t('inherited') : '')
      }
      const parts = []
      if (snapshot.inherited) parts.push(t('inherited'))
      if (!snapshot.enabled) {
        parts.push(t('turnOn'))
        return parts.join('\n')
      }
      parts.push(t('on'))
      if (snapshot.parking?.parked) {
        const parking = snapshot.parking
        if (parking.blockedNow && Number.isFinite(parking.releaseAt)) {
          parts.push(t('parkedTitle') + formatTime(parking.releaseAt))
        } else if (parking.blockedNow) {
          parts.push(t('parkedStatusNoTime'))
        } else if (parking.state === 'error') {
          parts.push(t('parkedValleyError'))
        } else {
          parts.push(t('parkedValleyRecovering'))
        }
      } else if (snapshot.policy?.peakBilled === false) parts.push(t('flatModel'))
      else if (snapshot.policy?.blockedNow) parts.push(t('waitingTitle') + formatTime(snapshot.policy.nextChangeAt))
      else if (snapshot.policy?.phase === 'peak') parts.push(t('peakWarmupTitle'))
      else if (snapshot.policy?.known) parts.push(t('valleyTitle'))
      else parts.push(t('unavailableNote'))
      if (snapshot.waiting > 0) parts.push(String(snapshot.waiting) + t('waitingSuffix'))
      return parts.join('\n')
    }

    function sessionStatusText(snapshot, t) {
      if (!snapshot) return t('loading')
      if (snapshot.settings?.masterEnabled !== true) {
        return snapshot.enabled ? t('masterOffSessionOn') : t('masterOffStatus')
      }
      if (!snapshot.enabled) return t('statusDisabled')
      const policy = snapshot.policy
      if (snapshot.parking?.parked) {
        const parking = snapshot.parking
        let text
        if (parking.blockedNow && Number.isFinite(parking.releaseAt)) {
          text = t('parkedStatus') + formatTime(parking.releaseAt)
        } else if (parking.blockedNow) {
          text = t('parkedStatusNoTime')
        } else if (parking.state === 'error') {
          text = t('parkedStatusError')
        } else {
          text = t('parkedStatusRecovering')
        }
        if (snapshot.waiting > 0) text += t('statusSuffix') + String(snapshot.waiting) + t('waitingSuffix')
        return text
      }
      if (!policy || policy.status !== 'ok' || !policy.known) return t('statusUnavailable')
      let text
      if (policy.peakBilled === false) {
        text = t('statusFlat')
      } else if (policy.blockedNow) {
        text = policy.phase === 'valley'
          ? t('statusWarmup')
          : t('statusWaiting') + formatTime(policy.nextChangeAt)
      } else {
        text = policy.phase === 'peak' ? t('statusPeak') : t('statusValley')
      }
      if (snapshot.waiting > 0) text += t('statusSuffix') + String(snapshot.waiting) + t('waitingSuffix')
      return text
    }

    function SessionToggle(props) {
      const t = useT(props)
      const sessionId = props?.sessionId === undefined || props?.sessionId === null ? '' : String(props.sessionId)
      const poll = usePolling('/dsh-offpeak/state?sessionId=' + encodeURIComponent(sessionId), 15000)
      const [busy, setBusy] = React.useState(false)
      const [actionError, setActionError] = React.useState('')
      const snapshot = poll.value
      const enabled = snapshot?.enabled === true
      const masterOn = snapshot?.settings?.masterEnabled === true
      const classes = ['offp-toggle', enabled ? 'is-on' : '', enabled && masterOn && snapshot?.policy?.blockedNow ? 'is-peak' : ''].filter(Boolean).join(' ')
      const loading = !snapshot || sessionId === ''
      const hardDisabled = busy || loading
      const softDisabled = !hardDisabled && !masterOn
      const labelledBy = 'offp-session-' + sessionId.replace(/[^a-zA-Z0-9_-]/g, '_') + '-label'
      const describedBy = 'offp-session-' + sessionId.replace(/[^a-zA-Z0-9_-]/g, '_') + '-status'
      const click = async () => {
        if (hardDisabled || softDisabled) return
        setBusy(true)
        try {
          const next = await api('/dsh-offpeak/session', {
            method: 'POST',
            body: JSON.stringify({ sessionId, enabled: !enabled }),
          })
          poll.setValue(next)
          poll.setError('')
          setActionError('')
        } catch (cause) {
          setActionError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(false)
        }
      }
      return h('button', {
        type: 'button',
        role: 'switch',
        className: classes,
        'aria-checked': enabled,
        'aria-labelledby': labelledBy,
        'aria-describedby': describedBy,
        'aria-disabled': softDisabled ? true : undefined,
        'aria-busy': busy || undefined,
        title: actionError || poll.error || titleFor(snapshot, t),
        disabled: hardDisabled,
        onClick: click,
        'data-dsh-offpeak-session': sessionId,
      }, [
        h('span', { className: 'offp-toggle-track', key: 'track' }, h('span', { className: 'offp-toggle-knob' })),
        h('span', { className: 'offp-toggle-label', id: labelledBy, key: 'label' }, t('label')),
        h('span', {
          className: 'offp-toggle-state',
          id: describedBy,
          role: 'status',
          key: 'state',
        }, actionError ? t('saveFailed') + t('statusSuffix') + actionError : sessionStatusText(snapshot, t)),
      ])
    }

    function Switch({ checked, disabled, onChange, label }) {
      return h('button', {
        type: 'button',
        role: 'switch',
        className: 'offp-switch',
        'aria-checked': checked,
        'aria-label': label,
        disabled,
        onClick: () => onChange(!checked),
      }, h('span'))
    }

    function reasonText(reason, t) {
      if (reason === 'cost-meter-peak-disabled') return t('reasonCostDisabled')
      if (reason === 'cost-meter-missing') return t('reasonCostMissing')
      if (reason === 'cost-meter-error') return t('reasonCostError')
      if (reason === 'cost-meter-invalid-state' || reason === 'cost-meter-invalid-windows') return t('reasonInvalid')
      if (reason === 'builtin-coverage-expired') return t('reasonExpired')
      return reason || ''
    }

    function SettingsPage(props) {
      const t = useT(props)
      const poll = usePolling('/dsh-offpeak/overview', 15000)
      const [busy, setBusy] = React.useState(false)
      const [actionError, setActionError] = React.useState('')
      const [notice, setNotice] = React.useState('')
      const data = poll.value
      const update = async (patch) => {
        setBusy(true)
        setNotice('')
        try {
          const next = await api('/dsh-offpeak/settings', { method: 'POST', body: JSON.stringify(patch) })
          poll.setValue(next)
          poll.setError('')
          setActionError('')
        } catch (cause) {
          setActionError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(false)
        }
      }
      const release = async () => {
        setBusy(true)
        setNotice('')
        try {
          await api('/dsh-offpeak/release', { method: 'POST', body: '{}' })
          setNotice(t('releaseDone'))
          setActionError('')
          poll.refresh()
        } catch (cause) {
          setActionError(t('releaseFailed') + ': ' + (cause instanceof Error ? cause.message : String(cause)))
        } finally {
          setBusy(false)
        }
      }
      if (props.view === 'summary') {
        if (!data) return h('span', { className: 'offp-summary' }, poll.error ? t('statusLoadFailed') : t('loading'))
        return h('span', { className: 'offp-summary' }, [
          data.settings.masterEnabled ? t('summaryOn') : t('summaryOff'),
          ' · ',
          data.settings.defaultNewSession ? t('summaryDefault') : t('summaryDefaultOff'),
        ])
      }
      if (!data) {
        return h('section', {
          className: 'offp-settings',
          'data-dsh-offpeak-settings': '',
          'aria-label': t('settingsHeading'),
        }, [
          h('h3', { className: 'offp-settings-heading' }, t('settingsHeading')),
          poll.error ? h('div', { className: 'offp-error', role: 'alert' }, t('statusLoadFailed') + ': ' + poll.error) : h('div', { className: 'offp-muted' }, t('loading')),
          h('button', { type: 'button', className: 'offp-button', onClick: poll.refresh }, t('retry')),
        ])
      }
      const policy = data.policy
      const s = data.settings
      let phaseText = t('phaseUnavailable')
      if (policy.known) phaseText = policy.phase === 'peak' ? t('phasePeak') : t('phaseValley')
      else if (policy.phase === 'unknown') phaseText = t('phaseUnknown')
      const blockingText = policy.known ? (policy.blockedNow ? t('nowBlocking') : t('nowAllowing')) : t('unavailableNote')
      const sourceLabel = policy.source === 'cost-meter' ? t('sourceCostLabel') : policy.source === 'builtin' ? t('sourceBuiltinLabel') : '—'
      const rows = []
      if (!s.masterEnabled) rows.push(h('div', { className: 'offp-status-row', key: 'master-off' }, t('masterOffNote')))
      if (policy.reason) rows.push(h('div', { className: 'offp-status-row', key: 'reason' }, reasonText(policy.reason, t)))
      if (policy.fallbackFrom) rows.push(h('div', { className: 'offp-status-row', key: 'fallback' }, t('fallbackNote')))
      rows.push(h('div', { className: 'offp-status-row', key: 'source' }, t('sourceUsing') + sourceLabel))
      if (policy.windowsLabel) rows.push(h('div', { className: 'offp-status-row', key: 'windows' }, t('windows') + policy.windowsLabel))
      if (policy.coverageThrough) rows.push(h('div', { className: 'offp-status-row', key: 'coverage' }, t('coverage') + policy.coverageThrough))
      if (policy.holidayCount) rows.push(h('div', { className: 'offp-status-row', key: 'holidays' }, t('holidays') + String(policy.holidayCount) + t('countUnit')))
      if (policy.known && Number.isFinite(policy.nextChangeAt)) {
        rows.push(h('div', { className: 'offp-status-row', key: 'next-change' }, t('nextChange') + formatTime(policy.nextChangeAt)))
      }
      return h('section', {
        className: 'offp-settings',
        'data-dsh-offpeak-settings': '',
        'aria-label': t('settingsHeading'),
      }, [
        h('h3', { className: 'offp-settings-heading' }, t('settingsHeading')),
        h('div', { className: 'offp-setting', key: 'master' }, [
          h('div', { className: 'offp-setting-main' }, [
            h('div', { className: 'offp-setting-title' }, t('masterTitle')),
            h('div', { className: 'offp-setting-desc' }, t('masterDesc')),
          ]),
          h(Switch, { checked: s.masterEnabled, disabled: busy, label: t('masterTitle'), onChange: (value) => void update({ masterEnabled: value }) }),
        ]),
        h('div', { className: 'offp-setting', key: 'default' }, [
          h('div', { className: 'offp-setting-main' }, [
            h('div', { className: 'offp-setting-title' }, t('defaultTitle')),
            h('div', { className: 'offp-setting-desc' }, t('defaultDesc')),
          ]),
          h(Switch, { checked: s.defaultNewSession, disabled: busy, label: t('defaultTitle'), onChange: (value) => void update({ defaultNewSession: value }) }),
        ]),
        h('div', { className: 'offp-setting', key: 'parking' }, [
          h('div', { className: 'offp-setting-main' }, [
            h('div', { className: 'offp-setting-title' }, t('turnParkingTitle')),
            h('div', { className: 'offp-setting-desc' }, t('turnParkingDesc')),
          ]),
          h(Switch, { checked: s.turnParkingEnabled === true, disabled: busy, label: t('turnParkingTitle'), onChange: (value) => void update({ turnParkingEnabled: value }) }),
        ]),
        h('div', { className: 'offp-setting', key: 'source' }, [
          h('div', { className: 'offp-setting-main' }, [
            h('div', { className: 'offp-setting-title' }, t('sourceTitle')),
            h('div', { className: 'offp-setting-desc' }, t('sourceDesc')),
            h('div', { className: 'offp-setting-desc' }, t('costHint')),
          ]),
          h('select', {
            className: 'offp-select',
            'aria-label': t('sourceTitle'),
            value: s.ruleSource,
            disabled: busy,
            onChange: (event) => void update({ ruleSource: event.target.value }),
          }, [
            h('option', { value: 'auto', key: 'auto' }, t('sourceAuto')),
            h('option', { value: 'cost-meter', key: 'cost' }, t('sourceCost')),
            h('option', { value: 'builtin', key: 'builtin' }, t('sourceBuiltin')),
          ]),
        ]),
        h('div', { className: 'offp-status', key: 'status', 'aria-live': 'polite' }, [
          h('div', { className: 'offp-status-title', key: 'title' }, t('statusTitle') + ' · ' + phaseText + ' · ' + blockingText),
          ...rows,
          h('div', { className: 'offp-status-row', key: 'waiting' }, t('waitingTotal') + String(data.waitingTotal)),
          h('div', { className: 'offp-status-row', key: 'parked' }, t('parkedTotal') + String(data.parkedTotal ?? 0)),
          (actionError || poll.error) ? h('div', { className: 'offp-error', role: 'alert', key: 'error' }, actionError || poll.error) : null,
          notice ? h('div', { className: 'offp-status-row', role: 'status', key: 'notice' }, notice) : null,
          h('div', { className: 'offp-actions', key: 'actions' }, [
            data.waitingTotal > 0 ? h('button', {
              type: 'button',
              className: 'offp-button',
              disabled: busy,
              key: 'release',
              onClick: () => void release(),
            }, t('releaseAction')) : null,
            h('button', { type: 'button', className: 'offp-button', disabled: busy, key: 'refresh', onClick: poll.refresh }, t('refresh')),
          ]),
        ]),
      ])
    }

    function DetailSettingsJump(props) {
      const t = useT(props)
      const subject = props?.subject
      const packageName = subject?.pkg?.name
      if (packageName !== 'dsh-offpeak') return null
      const jump = () => {
        const section = document.querySelector('[data-dsh-offpeak-settings]')
        if (!section) return
        section.scrollIntoView({ block: 'start' })
        const firstSwitch = section.querySelector('button[role="switch"]')
        if (firstSwitch) firstSwitch.focus({ preventScroll: true })
      }
      return h('button', {
        type: 'button',
        className: 'offp-button',
        title: t('openSettings'),
        onClick: jump,
      }, t('openSettings'))
    }

    return {
      inject: ['slots', 'locale'],
      // Pure display helpers, exposed for the Node-side client regression test.
      __test: { titleFor, sessionStatusText },
      apply(ctx) {
        ctx.effect(() => {
          const style = document.createElement('style')
          style.setAttribute('data-plugin', 'dsh-offpeak')
          style.textContent = STYLE
          document.head.append(style)
          return () => style.remove()
        }, 'dsh-offpeak: styles')
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-offpeak: locale')
        ctx.effect(() => ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left',
          id: 'dsh-offpeak',
          order: 96,
          locale: NS,
          inject: (sessionId) => ({ sessionId }),
        }, SessionToggle)), 'dsh-offpeak: session toggle')
        ctx.effect(() => ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config',
          key: 'dsh-offpeak',
          locale: NS,
        }, SettingsPage)), 'dsh-offpeak: settings page')
        ctx.effect(() => ctx.slots.inject('plugins.detail.actions', () => ctx.slots.register({
          name: 'plugins.detail.actions',
          id: 'dsh-offpeak-settings-jump',
          locale: NS,
        }, DetailSettingsJump)), 'dsh-offpeak: settings shortcut')
      },
    }
  },
})
