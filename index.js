import { createOffpeakRuntime } from './lib/runtime.js'
import { registerOffpeakRoutes } from './lib/web.js'
import { registerOffpeakCommand } from './lib/command.js'

export const name = 'offpeak'

/**
 * Mount the host plugin and return its runtime. Tests call this directly;
 * Cordis' normal plugin entry point is apply() below.
 */
export function mount(ctx, config = {}, deps = {}) {
  const runtime = createOffpeakRuntime(ctx, config, deps)

  // llm/stream wraps every model call before an adapter is selected, including
  // retries and auxiliary calls. Withholding next() means no request is made.
  ctx.on('llm/stream', (options, next) => runtime.intercept(options, next))
  ctx.on('session/created', (session) => runtime.onSessionCreated(session))
  // Turn parking is a separate, optional layer on top of the request gate.
  // Rejecting a pre-step ends the turn as `blocked` so the agent becomes idle.
  ctx.on('agent/pre-step', (payload, next) => runtime.preStep(payload, next), { prepend: true })
  ctx.on('agent/created', ({ agent }) => runtime.onAgentCreated(agent))
  ctx.on('agent/status', (payload) => runtime.onAgentStatus(payload))
  registerOffpeakCommand(ctx, runtime)
  registerOffpeakRoutes(ctx, runtime)

  ctx.effect(() => () => runtime.dispose(), 'dsh-offpeak: runtime')
  runtime.configure?.(ctx, config)
  void runtime.start()
  return runtime
}

export function apply(ctx, config = {}) {
  mount(ctx, config)
}
