import assert from 'node:assert/strict'
import test from 'node:test'
import { boundaryError } from '../../scripts/import-boundaries.mjs'

test('only composition selects adapters and only through the matching entry', () => {
  for (const [from, to] of [
    ['features/send/Form.tsx', '../../backend/client'],
    ['app/demo.tsx', '../backend/mock/service'],
    ['app/native.tsx', '../backend/native/client'],
    ['backend/mock/service.ts', './fixtures/sample'],
    ['backend/native/client.ts', '@tauri-apps/api/core'],
    ['backend/native/client.ts', '../validation'],
  ]) assert.equal(boundaryError(from, to), undefined, from + ' -> ' + to)
})

test('business code cannot bypass the client or switch adapters', () => {
  for (const [from, to] of [
    ['app/demo.tsx', '../backend/native/client'],
    ['app/native.tsx', '../backend/mock/service'],
    ['app/demo.tsx', '../backend/mock/fixtures/sample'],
    ['features/send/Form.tsx', '../../backend/generated/messages'],
    ['features/send/Form.tsx', '@/backend/native/client'],
    ['session/state.ts', '../backend/mock/../native/client.ts?raw'],
    ['backend/client.ts', './mock/service'],
    ['backend/native/client.ts', '../mock/service'],
    ['backend/mock/service.ts', '@tauri-apps/api/core'],
    ['ui/Shell.tsx', '../app/demo.tsx'],
    ['app/App.tsx', undefined],
  ]) assert.ok(boundaryError(from, to), from + ' -> ' + to)
})
