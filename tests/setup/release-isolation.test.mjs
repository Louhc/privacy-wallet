import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  inspectBuiltBundles,
  inspectNativeImportGraph,
} from '../../scripts/check-release-isolation.mjs'

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix))
}

test('current production native source import graph passes release isolation checks', () => {
  const result = inspectNativeImportGraph()
  assert.equal(result.ok, true, result.issues.join('\n'))
  assert.ok(result.visitedCount > 10, 'expected native import graph to traverse application modules')
  assert.ok(
    !result.visitedFiles.some(file => file.startsWith('src/backend/mock/')),
    'mock backend must never be reachable from native entry',
  )
  assert.ok(
    !result.visitedFiles.includes('src/features/onboarding/SampleOnboarding.tsx'),
    'SampleOnboarding must never be reachable from native entry',
  )
})

test('import graph inspection rejects mock fixtures, demo fallback, and dynamic evaluation', () => {
  const dir = makeTempDir('pw-iso-graph-')
  try {
    mkdirSync(join(dir, 'src/app'), { recursive: true })
    mkdirSync(join(dir, 'src/backend/mock/fixtures'), { recursive: true })
    writeFileSync(
      join(dir, 'src/backend/mock/fixtures/wallets.ts'),
      'export const x = "sample-wallet-a"\n',
    )
    writeFileSync(
      join(dir, 'src/app/native.tsx'),
      [
        "import { x } from '../backend/mock/fixtures/wallets'",
        'const allowSampleInteractions = true',
        'const fn = new Function("return 1")',
        'eval("1+1")',
        'export const out = [x, allowSampleInteractions, fn]',
      ].join('\n'),
    )

    const result = inspectNativeImportGraph({ rootDir: dir })
    assert.equal(result.ok, false)
    const joined = result.issues.join('\n')
    assert.match(joined, /mock-adapter|fixtures-module/)
    assert.match(joined, /allowSampleInteractions/)
    assert.match(joined, /new-function/)
    assert.match(joined, /eval-call/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('bundle inspection rejects mock tokens, debug hooks, dynamic evaluation, and demo/native crossover', () => {
  const dir = makeTempDir('pw-iso-bundle-')
  try {
    mkdirSync(join(dir, 'dist/native/assets'), { recursive: true })
    mkdirSync(join(dir, 'dist/demo/assets'), { recursive: true })

    writeFileSync(
      join(dir, 'dist/native/index.native.html'),
      '<!doctype html><script type="module" src="./assets/app.js"></script><script src="https://evil.example/x.js"></script>',
    )
    writeFileSync(join(dir, 'dist/native/index.demo.html'), '<!doctype html>')
    writeFileSync(
      join(dir, 'dist/native/assets/app.js'),
      'window.__PW_DEMO_RUNTIME__={};const id="sample-wallet-a";const f=new Function("return 0");const cfg={allowSampleInteractions:!0};',
    )
    writeFileSync(
      join(dir, 'dist/demo/index.demo.html'),
      '<!doctype html><script type="module" src="./assets/demo.js"></script>',
    )
    writeFileSync(join(dir, 'dist/demo/index.native.html'), '<!doctype html>')

    const result = inspectBuiltBundles({ rootDir: dir })
    assert.equal(result.ok, false)
    const joined = result.issues.join('\n')
    assert.match(joined, /demo\/native crossover/)
    assert.match(joined, /remote asset reference/)
    assert.match(joined, /demo-runtime-hook/)
    assert.match(joined, /mock-wallet-a/)
    assert.match(joined, /new-function/)
    assert.match(joined, /enables sample interactions/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('bundle inspection accepts clean isolated native and demo outputs', () => {
  const dir = makeTempDir('pw-iso-clean-')
  try {
    mkdirSync(join(dir, 'dist/native/assets'), { recursive: true })
    mkdirSync(join(dir, 'dist/demo/assets'), { recursive: true })

    writeFileSync(
      join(dir, 'dist/native/index.native.html'),
      '<!doctype html><script type="module" src="./assets/native-123.js"></script>',
    )
    writeFileSync(
      join(dir, 'dist/native/assets/native-123.js'),
      'export const config = { label: "Desktop", allowSampleInteractions: false };',
    )
    writeFileSync(
      join(dir, 'dist/demo/index.demo.html'),
      '<!doctype html><script type="module" src="./assets/demo-456.js"></script>',
    )
    writeFileSync(
      join(dir, 'dist/demo/assets/demo-456.js'),
      'export const config = { label: "Demo Preview", allowSampleInteractions: true };',
    )

    const result = inspectBuiltBundles({ rootDir: dir })
    assert.equal(result.ok, true, result.issues.join('\n'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
