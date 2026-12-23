import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

test('the manifest DSH compatibility range covers the 0.3 line and 0.4.0-alpha.1', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const range = manifest.engines?.dsh
  assert.equal(typeof range, 'string')
  assert.ok(range.includes('^0.3.0-rc.2'), range)
  assert.ok(range.includes('^0.4.0-alpha.1'), range)
  assert.equal(manifest.dsh?.bundle?.patch, './cordis.patch.yml')
  assert.equal(manifest.dsh?.client?.platform, 'web')
})
