import test from 'node:test'
import assert from 'node:assert/strict'
import { registerOffpeakRoutes, ROUTE_PREFIX } from '../lib/web.js'
import { registerOffpeakCommand } from '../lib/command.js'

test('the web route uses a fiber effect, replaces a stale prefix, and is removed on cleanup', () => {
  const prefixes = new Map([[ROUTE_PREFIX, { kind: 'prefix', owner: 'stale' }]])
  const registered = []
  const webServer = {
    prefixes,
    register(route) {
      if (prefixes.has(route.path)) throw new Error('duplicate route')
      prefixes.set(route.path, route)
      registered.push(route)
      return () => prefixes.delete(route.path)
    },
  }
  const effects = []
  const webCtx = {
    webServer,
    effect(execute, label) {
      effects.push({ label, dispose: execute() })
    },
  }
  const ctx = { inject(deps, callback) { assert.deepEqual(deps, ['webServer']); callback(webCtx) } }
  registerOffpeakRoutes(ctx, {})

  assert.equal(registered.length, 1)
  assert.equal(registered[0].kind, 'prefix')
  assert.equal(registered[0].path, ROUTE_PREFIX)
  assert.equal(effects.length, 1)
  assert.match(effects[0].label, /dsh-offpeak/)
  assert.equal(prefixes.size, 1)

  effects[0].dispose()
  assert.equal(prefixes.has(ROUTE_PREFIX), false)
})

test('the command registration uses a fiber effect and is removed on cleanup', () => {
  const registered = []
  const effects = []
  const commandCtx = {
    commands: {
      register(definition) {
        registered.push(definition)
        return () => { registered.pop() }
      },
    },
    effect(execute, label) {
      effects.push({ label, dispose: execute() })
    },
  }
  const ctx = { inject(deps, callback) { assert.deepEqual(deps, ['commands']); callback(commandCtx) } }
  registerOffpeakCommand(ctx, {})

  assert.equal(registered.length, 1)
  assert.equal(registered[0].name, 'offpeak')
  assert.equal(effects.length, 1)
  assert.match(effects[0].label, /dsh-offpeak/)
  effects[0].dispose()
  assert.equal(registered.length, 0)
})
