import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, mkdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  buildBundleManifest,
  inspectFrozenTauriConfig,
  REQUIRED_PATHS,
  REQUIRED_VIEWPORTS,
  verifyBundleAgainstManifest,
  verifyPlaywrightCoverage,
} from '../../scripts/check-native-compatibility.mjs'
import { inspectBuiltBundles } from '../../scripts/check-release-isolation.mjs'

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix))
}

function createCleanNativeBundle(dir) {
  mkdirSync(join(dir, 'assets'), { recursive: true })
  writeFileSync(
    join(dir, 'index.native.html'),
    '<!doctype html><html><body><script type="module" src="./assets/native-app.js"></script></body></html>\n',
  )
  writeFileSync(
    join(dir, 'assets/native-app.js'),
    'export const runtime = { allowSampleInteractions: false };\n',
  )
  writeFileSync(join(dir, 'assets/native-app.css'), 'body { margin: 0; }\n')
}

function makeCompletePlaywrightReport(overrides = {}) {
  return {
    suites: [
      {
        title: 'tests/e2e/native-railgun.spec.ts',
        suites: [
          {
            title: 'Profile A [profile-a]',
            specs: REQUIRED_PATHS.filter(p => p.startsWith('[profile-a]')).map(pathTag => ({
              title: `${pathTag} scenario`,
              tests: REQUIRED_VIEWPORTS.map(vp => {
                const key = `${vp}:${pathTag}`
                const override = overrides[key]
                return {
                  projectName: vp,
                  status: override?.outcome ?? 'expected',
                  results: [{ status: override?.status ?? 'passed' }],
                }
              }),
            })),
          },
          {
            title: 'Profile B [profile-b]',
            specs: REQUIRED_PATHS.filter(p => p.startsWith('[profile-b]')).map(pathTag => ({
              title: `${pathTag} scenario`,
              tests: REQUIRED_VIEWPORTS.map(vp => {
                const key = `${vp}:${pathTag}`
                const override = overrides[key]
                return {
                  projectName: vp,
                  status: override?.outcome ?? 'expected',
                  results: [{ status: override?.status ?? 'passed' }],
                }
              }),
            })),
          },
        ],
      },
    ],
  }
}

test('clean frozen native bundle manifest passes sorted SHA-256 and schema verification', () => {
  const dir = makeTempDir('pw-compat-clean-')
  try {
    createCleanNativeBundle(dir)
    const manifest = buildBundleManifest({ bundleDir: dir })
    assert.equal(manifest.contractVersion, '0.3.0')
    assert.equal(manifest.files.length, 3)
    assert.deepEqual(
      manifest.files.map(f => f.path),
      ['assets/native-app.css', 'assets/native-app.js', 'index.native.html'],
    )

    const result = verifyBundleAgainstManifest({ bundleDir: dir, manifest })
    assert.equal(result.ok, true, result.issues.join('\n'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('manifest verification fails on changed, added, or missing files', () => {
  const dir = makeTempDir('pw-compat-tamper-')
  try {
    const baselineDir = join(dir, 'baseline')
    createCleanNativeBundle(baselineDir)
    const manifest = buildBundleManifest({ bundleDir: baselineDir })

    // 1. Changed file
    const changedDir = join(dir, 'changed')
    cpSync(baselineDir, changedDir, { recursive: true })
    writeFileSync(
      join(changedDir, 'assets/native-app.js'),
      'export const runtime = { allowSampleInteractions: false, tampered: true };\n',
    )
    const changedRes = verifyBundleAgainstManifest({ bundleDir: changedDir, manifest })
    assert.equal(changedRes.ok, false)
    assert.match(changedRes.issues.join('\n'), /Changed bundle file/)

    // 2. Added file
    const addedDir = join(dir, 'added')
    cpSync(baselineDir, addedDir, { recursive: true })
    writeFileSync(join(addedDir, 'assets/injected.js'), 'export const x = 1;\n')
    const addedRes = verifyBundleAgainstManifest({ bundleDir: addedDir, manifest })
    assert.equal(addedRes.ok, false)
    assert.match(addedRes.issues.join('\n'), /Unexpected added bundle file/)

    // 3. Missing file
    const missingDir = join(dir, 'missing')
    cpSync(baselineDir, missingDir, { recursive: true })
    unlinkSync(join(missingDir, 'assets/native-app.css'))
    const missingRes = verifyBundleAgainstManifest({ bundleDir: missingDir, manifest })
    assert.equal(missingRes.ok, false)
    assert.match(missingRes.issues.join('\n'), /Missing bundle file/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('manifest verification fails on mismatched schema digest or contract version', () => {
  const dir = makeTempDir('pw-compat-schema-')
  try {
    createCleanNativeBundle(dir)
    const manifest = buildBundleManifest({ bundleDir: dir })

    const badSchemaRes = verifyBundleAgainstManifest({
      bundleDir: dir,
      manifest: { ...manifest, schemaSha256: '0'.repeat(64) },
    })
    assert.equal(badSchemaRes.ok, false)
    assert.match(badSchemaRes.issues.join('\n'), /Schema SHA-256 mismatch/)

    const badVersionRes = verifyBundleAgainstManifest({
      bundleDir: dir,
      manifest: { ...manifest, contractVersion: '0.2.0' },
    })
    assert.equal(badVersionRes.ok, false)
    assert.match(badVersionRes.issues.join('\n'), /Contract version mismatch/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Playwright coverage gate fails on skipped test, skipped profile, or missing viewport path', () => {
  // Complete report passes
  const cleanReport = makeCompletePlaywrightReport()
  const okRes = verifyPlaywrightCoverage([cleanReport])
  assert.equal(okRes.ok, true, okRes.issues.join('\n'))
  assert.equal(okRes.summary.passed, REQUIRED_PATHS.length * REQUIRED_VIEWPORTS.length)
  assert.equal(okRes.summary.skipped, 0)

  // Skipped path fails
  const skippedPathReport = makeCompletePlaywrightReport({
    'compact:[profile-b][negative-controls]': { status: 'skipped', outcome: 'skipped' },
  })
  const skipRes = verifyPlaywrightCoverage([skippedPathReport])
  assert.equal(skipRes.ok, false)
  assert.match(skipRes.issues.join('\n'), /Skipped test detected/)
  assert.match(skipRes.issues.join('\n'), /negative-controls/)

  // Missing entire Profile B fails
  const missingProfileReport = {
    suites: [
      {
        title: 'tests/e2e/native-railgun.spec.ts',
        suites: [cleanReport.suites[0].suites[0]],
      },
    ],
  }
  const missingProfRes = verifyPlaywrightCoverage([missingProfileReport])
  assert.equal(missingProfRes.ok, false)
  assert.match(missingProfRes.issues.join('\n'), /Required profile did not pass any test: profile-b/)
})

test('mock dependency leak in frozen bundle fails release isolation check', () => {
  const dir = makeTempDir('pw-compat-mock-leak-')
  try {
    createCleanNativeBundle(dir)
    writeFileSync(
      join(dir, 'assets/native-app.js'),
      'export const leak = createMockService(); export const w = "sample-wallet-a";\n',
    )
    const res = inspectBuiltBundles({ nativeDir: dir, requireDemo: false })
    assert.equal(res.ok, false)
    assert.match(res.issues.join('\n'), /mock-service-factory/)
    assert.match(res.issues.join('\n'), /mock-wallet-a/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('frozen Tauri build override passes cleanly on repo and rejects weakened config', () => {
  const repoCheck = inspectFrozenTauriConfig()
  assert.equal(repoCheck.ok, true, repoCheck.issues.join('\n'))

  const dir = makeTempDir('pw-compat-tauri-')
  try {
    mkdirSync(join(dir, 'src-tauri/capabilities'), { recursive: true })
    mkdirSync(join(dir, 'src-tauri/src'), { recursive: true })
    writeFileSync(
      join(dir, 'src-tauri/tauri.conf.json'),
      JSON.stringify({
        app: {
          windows: [{ label: 'main', url: 'index.native.html', create: false }],
          security: {
            csp: "default-src 'self'; script-src 'self' 'unsafe-eval';",
          },
        },
      }),
    )
    writeFileSync(
      join(dir, 'src-tauri/tauri.frozen.conf.json'),
      JSON.stringify({
        build: { beforeBuildCommand: 'npm run build' },
        app: { security: { csp: null } },
      }),
    )
    const bad = inspectFrozenTauriConfig({ rootDir: dir })
    assert.equal(bad.ok, false)
    assert.match(bad.issues.join('\n'), /beforeBuildCommand must be ""/)
    assert.match(bad.issues.join('\n'), /must not override app/)
    assert.match(bad.issues.join('\n'), /unsafe-eval/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
