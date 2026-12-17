/** `/offpeak` can inspect or toggle only the current top-level session. */

const USAGE = '用法：/offpeak [on|off|status]'

function reply(kind, text) {
  return { kind, text }
}

export function registerOffpeakCommand(ctx, runtime) {
  ctx.inject(['commands'], (commandCtx) => {
    commandCtx.effect(() => commandCtx.commands.register({
      name: 'offpeak',
      description: '峰停谷续：查看或切换当前会话的峰时等待、谷时继续开关',
      input: { hint: '[on|off|status]' },
      handler: async ({ agent, rawInput }) => {
        const sessionId = agent?.session?.id ?? agent?.id
        if (typeof sessionId !== 'string' || sessionId.length === 0) {
          return reply('error', `dsh-offpeak: 该命令需要一个会话。${USAGE}`)
        }
        const action = String(rawInput ?? '').trim().toLowerCase()
        try {
          if (action === '' || action === 'status') {
            const snapshot = await runtime.sessionSnapshot(sessionId)
            return reply('success', describe(snapshot))
          }
          if (action === 'on' || action === 'off') {
            const snapshot = await runtime.setSessionEnabled(sessionId, action === 'on')
            const inherited = snapshot.inherited ? '\n这是子会话：修改的是所属顶层会话的开关。' : ''
            return reply('success', `${action === 'on' ? '峰停谷续已开启' : '峰停谷续已关闭'}。${inherited}\n${describe(snapshot)}`)
          }
          return reply('error', `dsh-offpeak: 无法识别的参数 ${JSON.stringify(String(rawInput ?? ''))}。${USAGE}`)
        } catch (error) {
          return reply('error', `dsh-offpeak: ${error instanceof Error ? error.message : String(error)}`)
        }
      },
    }), 'dsh-offpeak: /offpeak command')
  })
}

function describe(snapshot) {
  const policy = snapshot.policy
  const state = snapshot.enabled ? '已开启' : '已关闭'
  let line
  if (!snapshot.settings.masterEnabled) {
    line = '全局总开关未开启，当前不拦截模型调用。'
  } else if (!snapshot.enabled) {
    line = '这个会话未开启峰停谷续。'
  } else if (policy.status !== 'ok' || !policy.known) {
    line = '时间规则当前不可用，模型调用会直接放行。'
  } else if (snapshot.parking?.parked) {
    line = `峰时已整轮停车，下一次放行在 ${formatTime(policy.nextChangeAt)}。`
  } else if (policy.blockedNow) {
    line = `当前峰时：新模型调用会等待，下一次放行在 ${formatTime(policy.nextChangeAt)}。`
  } else if (policy.phase === 'peak') {
    line = '当前峰时，但仍在边界余量内；新调用会等待到谷时打开。'
  } else {
    line = '当前谷时：模型调用正常放行。'
  }
  return [
    `峰停谷续：${state}`,
    line,
    snapshot.waiting > 0 ? `这个会话有 ${snapshot.waiting} 个调用正在等待。` : '',
    snapshot.parking?.parked
      ? `有 1 个整轮停车${snapshot.parking.deferred > 0 ? `，暂存 ${snapshot.parking.deferred} 条输入` : ''}。`
      : '',
  ].filter((part) => part !== '').join('\n')
}

function formatTime(ms) {
  if (!Number.isFinite(ms)) return '未知时间'
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(ms))
  } catch {
    return new Date(ms).toISOString()
  }
}
