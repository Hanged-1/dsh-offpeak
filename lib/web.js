/** Host HTTP control surface used by the browser switch and settings page. */

export const ROUTE_PREFIX = '/dsh-offpeak'
const MAX_BODY_BYTES = 64 * 1024

function validSessionId(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 512 ? value : undefined
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('request body too large'))
        req.destroy?.()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (text.length === 0) {
        resolve({})
        return
      }
      try {
        const value = JSON.parse(text)
        resolve(value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {})
      } catch (error) {
        reject(new Error(`invalid JSON body: ${error.message}`))
      }
    })
    req.on('error', reject)
  })
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

export async function handleRoute(runtime, method, pathname, query, body) {
  const route = pathname.replace(/^\/+|\/+$/g, '')
  try {
    if (method === 'GET' && route === 'overview') {
      return { status: 200, payload: { ok: true, value: await runtime.overview() } }
    }
    if (method === 'GET' && route === 'state') {
      const sessionId = validSessionId(query?.get?.('sessionId'))
      if (sessionId === undefined) return { status: 400, payload: { ok: false, error: 'sessionId is required' } }
      return { status: 200, payload: { ok: true, value: await runtime.sessionSnapshot(sessionId) } }
    }
    if (method === 'POST' && route === 'session') {
      const sessionId = validSessionId(body?.sessionId)
      if (sessionId === undefined) return { status: 400, payload: { ok: false, error: 'sessionId is required' } }
      if (typeof body?.enabled !== 'boolean') return { status: 400, payload: { ok: false, error: 'enabled must be a boolean' } }
      return { status: 200, payload: { ok: true, value: await runtime.setSessionEnabled(sessionId, body.enabled) } }
    }
    if (method === 'POST' && route === 'settings') {
      const value = await runtime.updateSettings(body ?? {})
      return { status: 200, payload: { ok: true, value } }
    }
    if (method === 'POST' && route === 'release') {
      const released = await runtime.releaseWaiting()
      return { status: 200, payload: { ok: true, value: { released, ...(await runtime.overview()) } } }
    }
    return { status: 404, payload: { ok: false, error: `no such route: ${method} ${ROUTE_PREFIX}/${route}` } }
  } catch (error) {
    return { status: 400, payload: { ok: false, error: error instanceof Error ? error.message : String(error) } }
  }
}

export function registerOffpeakRoutes(ctx, runtime) {
  ctx.inject(['webServer'], (webCtx) => {
    const server = webCtx.webServer
    // Early dsh-offpeak builds registered this prefix without tying the
    // returned disposer to the fiber, so an already-hot-reloaded host can
    // still hold one stale `/dsh-offpeak` entry. It is our own path; remove
    // that entry before installing the cleanup-managed registration.
    if (server.prefixes instanceof Map) server.prefixes.delete(ROUTE_PREFIX)
    webCtx.effect(() => server.register({
      kind: 'prefix',
      path: ROUTE_PREFIX,
      handler: async (req, res) => {
        const url = new URL(req.url ?? '/', 'http://dsh-offpeak')
        const method = (req.method ?? 'GET').toUpperCase()
        try {
          const body = method === 'POST' || method === 'PUT' ? await readJsonBody(req) : undefined
          const outcome = await handleRoute(
            runtime,
            method,
            url.pathname.slice(ROUTE_PREFIX.length),
            url.searchParams,
            body,
          )
          sendJson(res, outcome.status, outcome.payload)
        } catch (error) {
          ctx.logger?.warn?.(`dsh-offpeak: control-plane request failed (${method} ${url.pathname}): ${error?.message ?? error}`)
          sendJson(res, 400, { ok: false, error: error instanceof Error ? error.message : String(error) })
        }
      },
    }), 'dsh-offpeak: HTTP control surface')
  })
}
