import assert from 'node:assert/strict'
import { transform } from 'esbuild'
import test from 'node:test'
import schema from '../../specs/001-privacy-wallet-frontend/contracts/ipc-schema.json' with { type: 'json' }
import { commandReference, replaceReference, validators } from '../../scripts/generate-contracts.mjs'

test('reference generation requires a single ordered marker pair', () => {
  const start = '<!-- BEGIN GENERATED IPC REFERENCE -->'
  const end = '<!-- END GENERATED IPC REFERENCE -->'
  for (const markers of ['', start, end, end + start, start + start + end, start + end + end]) {
    assert.throws(() => replaceReference(markers, 'reference'), /markers/)
  }
  const reference = commandReference(schema)
  assert.equal(reference.match(/^\| (Read|Write) \|/gm)?.length, schema.definitions.Command.enum.length)
  const result = replaceReference(start + '\r\nold\r\n' + end, reference)
  assert.equal(result, start + '\r\n' + reference.replaceAll('\n', '\r\n') + '\r\n' + end)
})

test('standalone validator generation is repeatable and needs no runtime compiler', async () => {
  const output = await validators(schema)
  assert.equal(output, await validators(schema))
  const { code } = await transform(output, { loader: 'ts', format: 'esm' })
  const guards = await import('data:text/javascript,' + encodeURIComponent(code))
  // Ajv helpers carry inert .code strings containing CommonJS snippets.
  assert.equal(/(?<!['"])\brequire\(|\beval\(|\bnew Function\(/.test(output), false)
  for (const ref of schema.oneOf) {
    const guard = guards['validate' + ref.$ref.split('/').at(-1)]
    assert.equal(typeof guard, 'function')
    assert.equal(guard(undefined), false)
  }
})
