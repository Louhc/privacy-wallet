import { Buffer } from 'node:buffer'
import { execFileSync, spawn } from 'node:child_process'
import console from 'node:console'
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, join, relative, resolve } from 'node:path'
import process from 'node:process'
import { setTimeout } from 'node:timers'
import { fileURLToPath } from 'node:url'
import { inspectBuiltBundles, inspectNativeImportGraph } from './check-release-isolation.mjs'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const SCHEMA_REL_PATH = 'specs/001-privacy-wallet-frontend/contracts/ipc-schema.json'
export const FROZEN_TAURI_CONFIG_REL_PATH = 'src-tauri/tauri.frozen.conf.json'
export const DEFAULT_ARTIFACT_DIR = resolve(
  REPO_ROOT,
  '..',
  'privacy-wallet-release-artifacts',
  '001-privacy-wallet-frontend-0.3.0',
)

export const REQUIRED_PROFILES = ['profile-a', 'profile-b']
export const REQUIRED_VIEWPORTS = ['desktop', 'compact']
export const REQUIRED_PATHS = [
  '[profile-a][lifecycle-receive-contacts-prefs]',
  '[profile-a][shield-self-and-third-party]',
  '[profile-a][private-spend-both-methods-full-input]',
  '[profile-b][changed-config-view-only-broadcaster-fee]',
  '[profile-b][eligibility-and-addressing]',
  '[profile-b][fresh-interface-cold-restart]',
  '[profile-b][negative-controls]',
  '[profile-b][incompatible-fixture-detection]',
]

function toPosix(filePath) {
  return filePath.replaceAll('\\', '/')
}

function listFilesRecursive(dirPath) {
  const results = []
  if (!existsSync(dirPath)) return results
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    const full = join(dirPath, entry.name)
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(full))
    } else if (entry.isFile()) {
      results.push(full)
    }
  }
  return results
}

export function hashBufferSha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

export function hashFileSha256(filePath) {
  return hashBufferSha256(readFileSync(filePath))
}

export function readSchemaInfo({ rootDir = REPO_ROOT, schemaRelPath = SCHEMA_REL_PATH } = {}) {
  const schemaAbs = resolve(rootDir, schemaRelPath)
  if (!existsSync(schemaAbs)) {
    throw new Error(`Missing IPC schema at ${schemaRelPath}`)
  }
  const raw = readFileSync(schemaAbs)
  const parsed = JSON.parse(raw.toString('utf8'))
  const contractVersion = parsed?.definitions?.Version?.const ?? parsed?.$defs?.Version?.const
  if (typeof contractVersion !== 'string' || contractVersion.length === 0) {
    throw new Error(`Unable to read definitions.Version.const from ${schemaRelPath}`)
  }
  return {
    schemaPath: toPosix(schemaRelPath),
    contractVersion,
    schemaSha256: hashBufferSha256(raw),
  }
}

export function buildBundleManifest({
  bundleDir,
  rootDir = REPO_ROOT,
  schemaRelPath = SCHEMA_REL_PATH,
  frozenAt = new Date().toISOString(),
}) {
  const absBundle = resolve(bundleDir)
  if (!existsSync(absBundle)) {
    throw new Error(`Native bundle directory does not exist: ${absBundle}`)
  }
  const schema = readSchemaInfo({ rootDir, schemaRelPath })
  const absFiles = listFilesRecursive(absBundle)
  const files = absFiles
    .map(absFile => {
      const relPath = toPosix(relative(absBundle, absFile))
      const buf = readFileSync(absFile)
      return {
        path: relPath,
        sha256: hashBufferSha256(buf),
        bytes: buf.length,
      }
    })
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))

  if (!files.some(file => file.path === 'index.native.html')) {
    throw new Error(`Native bundle at ${absBundle} is missing index.native.html`)
  }

  const rootMaterial = files.map(file => `${file.path}:${file.sha256}\n`).join('')
  const bundleRootDigest = hashBufferSha256(Buffer.from(rootMaterial, 'utf8'))
  const artifactIdHash = hashBufferSha256(
    Buffer.from(`${schema.contractVersion}:${schema.schemaSha256}:${bundleRootDigest}`, 'utf8'),
  ).slice(0, 12)

  return {
    manifestVersion: '1.0.0',
    artifactId: `privacy-wallet-native-ipc-${schema.contractVersion}-${artifactIdHash}`,
    contractVersion: schema.contractVersion,
    schemaPath: schema.schemaPath,
    schemaSha256: schema.schemaSha256,
    bundleRootDigest,
    frozenAt,
    files,
  }
}

export function verifyBundleAgainstManifest({
  bundleDir,
  manifest,
  rootDir = REPO_ROOT,
  schemaRelPath = SCHEMA_REL_PATH,
  checkSchema = true,
}) {
  const issues = []
  const absBundle = resolve(bundleDir)

  if (!manifest || typeof manifest !== 'object') {
    return { ok: false, issues: ['Manifest is missing or invalid'], checkedFiles: 0 }
  }
  if (!existsSync(absBundle)) {
    return { ok: false, issues: [`Native bundle directory missing: ${absBundle}`], checkedFiles: 0 }
  }
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    issues.push('Manifest contains no files')
    return { ok: false, issues, checkedFiles: 0 }
  }

  if (checkSchema) {
    try {
      const currentSchema = readSchemaInfo({ rootDir, schemaRelPath })
      if (manifest.contractVersion !== currentSchema.contractVersion) {
        issues.push(
          `Contract version mismatch: manifest=${manifest.contractVersion} schema=${currentSchema.contractVersion}`,
        )
      }
      if (manifest.schemaSha256 !== currentSchema.schemaSha256) {
        issues.push(
          `Schema SHA-256 mismatch: manifest=${manifest.schemaSha256} schema=${currentSchema.schemaSha256}`,
        )
      }
    } catch (error) {
      issues.push(error instanceof Error ? error.message : String(error))
    }
  }

  const actualFiles = listFilesRecursive(absBundle)
    .map(absFile => ({
      path: toPosix(relative(absBundle, absFile)),
      absFile,
    }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))

  const expectedByPath = new Map(manifest.files.map(entry => [entry.path, entry]))
  const actualByPath = new Map(actualFiles.map(entry => [entry.path, entry]))

  for (const expected of manifest.files) {
    const actual = actualByPath.get(expected.path)
    if (!actual) {
      issues.push(`Missing bundle file: ${expected.path}`)
      continue
    }
    const buf = readFileSync(actual.absFile)
    const sha256 = hashBufferSha256(buf)
    if (sha256 !== expected.sha256) {
      issues.push(`Changed bundle file (SHA-256 mismatch): ${expected.path}`)
    }
    if (buf.length !== expected.bytes) {
      issues.push(`Changed bundle file (byte size mismatch): ${expected.path}`)
    }
  }

  for (const actual of actualFiles) {
    if (!expectedByPath.has(actual.path)) {
      issues.push(`Unexpected added bundle file: ${actual.path}`)
    }
  }

  const recomputedRoot = hashBufferSha256(
    Buffer.from(
      [...manifest.files]
        .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
        .map(file => `${file.path}:${file.sha256}\n`)
        .join(''),
      'utf8',
    ),
  )
  if (manifest.bundleRootDigest !== recomputedRoot) {
    issues.push('Manifest bundleRootDigest does not match manifest file entries')
  }

  const expectedArtifactId = `privacy-wallet-native-ipc-${manifest.contractVersion}-${hashBufferSha256(
    Buffer.from(`${manifest.contractVersion}:${manifest.schemaSha256}:${recomputedRoot}`, 'utf8'),
  ).slice(0, 12)}`
  if (manifest.artifactId !== expectedArtifactId) {
    issues.push(`Manifest artifactId mismatch: expected ${expectedArtifactId}, got ${manifest.artifactId}`)
  }

  return {
    ok: issues.length === 0,
    issues,
    checkedFiles: actualFiles.length,
  }
}

function collectTestsFromSuite(suite, parentTitles, out) {
  const titles = suite.title ? [...parentTitles, suite.title] : parentTitles
  if (Array.isArray(suite.specs)) {
    for (const spec of suite.specs) {
      const fullTitle = [...titles, spec.title].join(' › ')
      for (const testEntry of spec.tests ?? []) {
        const projectName = testEntry.projectName ?? 'unknown'
        const results = Array.isArray(testEntry.results) ? testEntry.results : []
        const latest = results[results.length - 1]
        const status = latest?.status ?? testEntry.status ?? 'unknown'
        out.push({
          title: spec.title,
          fullTitle,
          projectName,
          status,
          outcome: testEntry.status ?? status,
        })
      }
    }
  }
  if (Array.isArray(suite.suites)) {
    for (const child of suite.suites) {
      collectTestsFromSuite(child, titles, out)
    }
  }
}

export function verifyPlaywrightCoverage(
  reports,
  {
    requiredProfiles = REQUIRED_PROFILES,
    requiredPaths = REQUIRED_PATHS,
    requiredViewports = REQUIRED_VIEWPORTS,
  } = {},
) {
  const issues = []
  const records = []
  for (const report of reports) {
    if (!report || !Array.isArray(report.suites)) {
      issues.push('Missing or malformed Playwright JSON report')
      continue
    }
    for (const suite of report.suites) {
      collectTestsFromSuite(suite, [], records)
    }
  }

  let passed = 0
  let failed = 0
  let skipped = 0
  const perViewport = {}
  const perProfile = {}
  const perPath = {}

  for (const vp of requiredViewports) {
    perViewport[vp] = { passed: 0, failed: 0, skipped: 0 }
  }
  for (const profile of requiredProfiles) {
    perProfile[profile] = { passed: 0, failed: 0, skipped: 0 }
  }
  for (const reqPath of requiredPaths) {
    perPath[reqPath] = { viewports: {} }
  }

  for (const rec of records) {
    const isSkipped = rec.status === 'skipped' || rec.outcome === 'skipped'
    const isPassed = !isSkipped && (rec.status === 'passed' || rec.outcome === 'expected')

    if (isSkipped) {
      skipped += 1
      issues.push(`Skipped test detected [${rec.projectName}]: ${rec.title}`)
    } else if (isPassed) {
      passed += 1
    } else {
      failed += 1
      issues.push(`Failed test detected [${rec.projectName}] (${rec.status}): ${rec.title}`)
    }

    if (perViewport[rec.projectName]) {
      if (isSkipped) perViewport[rec.projectName].skipped += 1
      else if (isPassed) perViewport[rec.projectName].passed += 1
      else perViewport[rec.projectName].failed += 1
    }

    for (const profile of requiredProfiles) {
      if (rec.fullTitle.includes(`[${profile}]`)) {
        if (isSkipped) perProfile[profile].skipped += 1
        else if (isPassed) perProfile[profile].passed += 1
        else perProfile[profile].failed += 1
      }
    }

    for (const reqPath of requiredPaths) {
      if (rec.title.includes(reqPath)) {
        perPath[reqPath].viewports[rec.projectName] = isPassed
          ? 'passed'
          : isSkipped
            ? 'skipped'
            : 'failed'
      }
    }
  }

  for (const profile of requiredProfiles) {
    if ((perProfile[profile]?.passed ?? 0) === 0) {
      issues.push(`Required profile did not pass any test: ${profile}`)
    }
  }

  for (const reqPath of requiredPaths) {
    for (const vp of requiredViewports) {
      const state = perPath[reqPath]?.viewports?.[vp]
      if (state !== 'passed') {
        issues.push(`Required path missing or not passed [${vp}]: ${reqPath} (state=${state ?? 'missing'})`)
      }
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    summary: {
      total: records.length,
      passed,
      failed,
      skipped,
      perViewport,
      perProfile,
      perPath,
    },
  }
}

export function inspectFrozenTauriConfig({
  rootDir = REPO_ROOT,
  frozenConfigRelPath = FROZEN_TAURI_CONFIG_REL_PATH,
} = {}) {
  const issues = []
  const basePath = resolve(rootDir, 'src-tauri/tauri.conf.json')
  const frozenPath = resolve(rootDir, frozenConfigRelPath)
  const capPath = resolve(rootDir, 'src-tauri/capabilities/main.json')
  const libPath = resolve(rootDir, 'src-tauri/src/lib.rs')

  if (!existsSync(basePath)) {
    issues.push('Missing src-tauri/tauri.conf.json')
    return { ok: false, issues }
  }
  if (!existsSync(frozenPath)) {
    issues.push(`Missing frozen Tauri config override: ${frozenConfigRelPath}`)
    return { ok: false, issues }
  }

  const baseConf = JSON.parse(readFileSync(basePath, 'utf8'))
  const frozenConf = JSON.parse(readFileSync(frozenPath, 'utf8'))

  if (frozenConf?.build?.beforeBuildCommand !== '') {
    issues.push(`${frozenConfigRelPath}: build.beforeBuildCommand must be "" to skip frontend rebuild`)
  }
  if (frozenConf?.app !== undefined) {
    issues.push(`${frozenConfigRelPath}: must not override app window or security settings`)
  }

  const csp = baseConf?.app?.security?.csp ?? ''
  for (const requiredDirective of [
    "default-src 'self'",
    "script-src 'self'",
    "object-src 'none'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ]) {
    if (!csp.includes(requiredDirective)) {
      issues.push(`src-tauri/tauri.conf.json: CSP missing required directive ${requiredDirective}`)
    }
  }
  if (/unsafe-eval|unsafe-inline/i.test(csp)) {
    issues.push('src-tauri/tauri.conf.json: CSP must never permit unsafe-eval or unsafe-inline')
  }

  const mainWin = baseConf?.app?.windows?.[0]
  if (!mainWin || mainWin.label !== 'main' || mainWin.create !== false || mainWin.url !== 'index.native.html') {
    issues.push('src-tauri/tauri.conf.json: main window must have label "main", create=false, url="index.native.html"')
  }

  if (existsSync(capPath)) {
    const cap = JSON.parse(readFileSync(capPath, 'utf8'))
    const sortedPerms = [...(cap.permissions ?? [])].sort()
    const expected = [
      'allow-get-app-health',
      'allow-get-capabilities',
      'core:event:allow-listen',
      'core:event:allow-unlisten',
    ]
    if (cap.local !== true || JSON.stringify(cap.windows) !== JSON.stringify(['main'])) {
      issues.push('src-tauri/capabilities/main.json: capability scope weakened')
    }
    if (JSON.stringify(sortedPerms) !== JSON.stringify(expected)) {
      issues.push('src-tauri/capabilities/main.json: unexpected capability permissions')
    }
  } else {
    issues.push('Missing src-tauri/capabilities/main.json')
  }

  if (existsSync(libPath)) {
    const libRs = readFileSync(libPath, 'utf8')
    if (!libRs.includes('.on_navigation(is_allowed_navigation)')) {
      issues.push('src-tauri/src/lib.rs: missing navigation guard')
    }
    if (!libRs.includes('.on_new_window(|_url, _features| NewWindowResponse::Deny)')) {
      issues.push('src-tauri/src/lib.rs: missing new-window denial guard')
    }
  } else {
    issues.push('Missing src-tauri/src/lib.rs')
  }

  return { ok: issues.length === 0, issues }
}

function checkContractDrift(rootDir) {
  try {
    execFileSync(process.execPath, [resolve(rootDir, 'scripts/generate-contracts.mjs'), '--check'], {
      cwd: rootDir,
      stdio: 'pipe',
      encoding: 'utf8',
    })
    return { ok: true, issues: [] }
  } catch (error) {
    const stderr = error?.stderr?.toString?.() ?? error?.message ?? 'Contract drift check failed'
    return { ok: false, issues: [`Generated contract drift detected: ${stderr.trim()}`] }
  }
}

export function checkStaticPrerequisites({ rootDir = REPO_ROOT, bundleDir }) {
  const issues = []
  const drift = checkContractDrift(rootDir)
  issues.push(...drift.issues)

  const graph = inspectNativeImportGraph({ rootDir })
  issues.push(...graph.issues)

  const bundles = inspectBuiltBundles({
    rootDir,
    nativeDir: bundleDir,
    requireDemo: false,
  })
  issues.push(...bundles.issues)

  const tauriConf = inspectFrozenTauriConfig({ rootDir })
  issues.push(...tauriConf.issues)

  return { ok: issues.length === 0, issues, graph, bundles }
}

function runPlaywrightPass({ rootDir, bundleDir, grepTag }) {
  const tmpDir = mkdtempSync(join(tmpdir(), 'pw-native-accept-'))
  const reportFile = join(tmpDir, 'report.json')
  try {
    const pwCli = resolve(rootDir, 'node_modules/playwright/cli.js')
    const env = {
      ...process.env,
      PW_NATIVE_DIST_DIR: resolve(bundleDir),
      PW_NATIVE_ONLY: '1',
      PW_NO_AUTO_BUILD: '1',
      PLAYWRIGHT_JSON_OUTPUT_FILE: reportFile,
    }
    let exitCode = 0
    try {
      execFileSync(
        process.execPath,
        [pwCli, 'test', 'tests/e2e/native-railgun.spec.ts', '--grep', grepTag, '--reporter=json'],
        {
          cwd: rootDir,
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
          encoding: 'utf8',
        },
      )
    } catch (err) {
      exitCode = typeof err?.status === 'number' ? err.status : 1
    }
    if (!existsSync(reportFile)) {
      throw new Error(`Playwright JSON report was not written for ${grepTag} (exit=${exitCode})`)
    }
    const report = JSON.parse(readFileSync(reportFile, 'utf8'))
    return { exitCode, report }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
}

function formatCargoEnv() {
  const cargoBin = join(homedir(), '.cargo', 'bin')
  return {
    ...process.env,
    PATH: existsSync(cargoBin) ? `${cargoBin}${delimiter}${process.env.PATH ?? ''}` : (process.env.PATH ?? ''),
  }
}

function assertNoIssues(stage, issues) {
  if (issues.length > 0) {
    throw new Error(`${stage} FAILED:\n${issues.map(item => `  - ${item}`).join('\n')}`)
  }
}

function delay(ms) {
  return new Promise(resolveDelay => setTimeout(resolveDelay, ms))
}

async function verifyWindowsPackagedLaunch(exePath) {
  if (process.platform !== 'win32') return { checked: false, reason: 'non-windows' }
  if (!existsSync(exePath)) {
    throw new Error(`Packaged desktop executable not found at ${exePath}`)
  }
  const child = spawn(exePath, [], {
    cwd: REPO_ROOT,
    stdio: 'ignore',
    windowsHide: true,
  })
  try {
    if (!child.pid) {
      throw new Error('Failed to start packaged desktop executable')
    }
    await delay(1500)
    if (child.exitCode !== null) {
      throw new Error(`Packaged desktop executable exited unexpectedly with code ${child.exitCode}`)
    }
    return { checked: true, pid: child.pid }
  } finally {
    if (child.pid) {
      try {
        execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      } catch {
        // Already exited.
      }
    }
  }
}

export function runFreeze({
  rootDir = REPO_ROOT,
  sourceBundleDir = resolve(rootDir, 'dist/native'),
  artifactDir = DEFAULT_ARTIFACT_DIR,
} = {}) {
  console.log(`[acceptance:native --freeze] Inspecting unchanged native bundle at ${sourceBundleDir}`)
  const prereqs = checkStaticPrerequisites({ rootDir, bundleDir: sourceBundleDir })
  assertNoIssues('Static prerequisites', prereqs.issues)

  const candidateManifest = buildBundleManifest({ bundleDir: sourceBundleDir, rootDir })
  mkdirSync(artifactDir, { recursive: true })
  const candidatePath = join(artifactDir, 'candidate-manifest.json')
  writeFileSync(candidatePath, `${JSON.stringify(candidateManifest, null, 2)}\n`, 'utf8')
  console.log(
    `[acceptance:native --freeze] Candidate manifest hashed (${candidateManifest.files.length} files, artifactId=${candidateManifest.artifactId})`,
  )

  const before = verifyBundleAgainstManifest({
    bundleDir: sourceBundleDir,
    manifest: candidateManifest,
    rootDir,
  })
  assertNoIssues('Pre-run manifest check', before.issues)

  console.log('[acceptance:native --freeze] Running Pass 1: [profile-a] on desktop + compact viewports...')
  const passA = runPlaywrightPass({ rootDir, bundleDir: sourceBundleDir, grepTag: '\\[profile-a\\]' })

  const between = verifyBundleAgainstManifest({
    bundleDir: sourceBundleDir,
    manifest: candidateManifest,
    rootDir,
  })
  assertNoIssues('Between-runs manifest check', between.issues)

  console.log('[acceptance:native --freeze] Running Pass 2: [profile-b] on desktop + compact viewports...')
  const passB = runPlaywrightPass({ rootDir, bundleDir: sourceBundleDir, grepTag: '\\[profile-b\\]' })

  const after = verifyBundleAgainstManifest({
    bundleDir: sourceBundleDir,
    manifest: candidateManifest,
    rootDir,
  })
  assertNoIssues('Post-run manifest check', after.issues)

  const coverage = verifyPlaywrightCoverage([passA.report, passB.report])
  if (passA.exitCode !== 0 || passB.exitCode !== 0 || !coverage.ok) {
    assertNoIssues('Playwright dual-profile coverage', [
      ...coverage.issues,
      ...(passA.exitCode !== 0 ? [`Pass 1 ([profile-a]) exited with code ${passA.exitCode}`] : []),
      ...(passB.exitCode !== 0 ? [`Pass 2 ([profile-b]) exited with code ${passB.exitCode}`] : []),
    ])
  }

  const retainedBundleDir = join(artifactDir, 'bundle')
  rmSync(retainedBundleDir, { recursive: true, force: true })
  cpSync(sourceBundleDir, retainedBundleDir, { recursive: true })

  const retainedCheck = verifyBundleAgainstManifest({
    bundleDir: retainedBundleDir,
    manifest: candidateManifest,
    rootDir,
  })
  assertNoIssues('Retained artifact copy verification', retainedCheck.issues)

  const acceptedManifest = {
    ...candidateManifest,
    coverage: coverage.summary,
  }
  const acceptedPath = join(artifactDir, 'manifest.json')
  writeFileSync(acceptedPath, `${JSON.stringify(acceptedManifest, null, 2)}\n`, 'utf8')
  rmSync(candidatePath, { force: true })

  console.log(
    `[acceptance:native --freeze] PASSED: preserved ${acceptedManifest.files.length} files at ${retainedBundleDir} (${coverage.summary.passed}/${coverage.summary.total} tests passed, 0 skipped, artifactId=${acceptedManifest.artifactId})`,
  )
  return { manifest: acceptedManifest, artifactDir, retainedBundleDir, acceptedPath }
}

export function runVerify({
  rootDir = REPO_ROOT,
  artifactDir = DEFAULT_ARTIFACT_DIR,
} = {}) {
  const manifestPath = join(artifactDir, 'manifest.json')
  const retainedBundleDir = join(artifactDir, 'bundle')
  if (!existsSync(manifestPath)) {
    throw new Error(`Accepted manifest not found at ${manifestPath}. Run acceptance:native -- --freeze first.`)
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  console.log(
    `[acceptance:native --verify] Verifying retained artifact ${manifest.artifactId} at ${retainedBundleDir}`,
  )

  const prereqs = checkStaticPrerequisites({ rootDir, bundleDir: retainedBundleDir })
  assertNoIssues('Static prerequisites', prereqs.issues)

  const before = verifyBundleAgainstManifest({
    bundleDir: retainedBundleDir,
    manifest,
    rootDir,
  })
  assertNoIssues('Pre-run manifest check', before.issues)

  console.log('[acceptance:native --verify] Running Pass 1: [profile-a] against retained artifact...')
  const passA = runPlaywrightPass({ rootDir, bundleDir: retainedBundleDir, grepTag: '\\[profile-a\\]' })

  const between = verifyBundleAgainstManifest({
    bundleDir: retainedBundleDir,
    manifest,
    rootDir,
  })
  assertNoIssues('Between-runs manifest check', between.issues)

  console.log('[acceptance:native --verify] Running Pass 2: [profile-b] against retained artifact...')
  const passB = runPlaywrightPass({ rootDir, bundleDir: retainedBundleDir, grepTag: '\\[profile-b\\]' })

  const after = verifyBundleAgainstManifest({
    bundleDir: retainedBundleDir,
    manifest,
    rootDir,
  })
  assertNoIssues('Post-run manifest check', after.issues)

  const coverage = verifyPlaywrightCoverage([passA.report, passB.report])
  if (passA.exitCode !== 0 || passB.exitCode !== 0 || !coverage.ok) {
    assertNoIssues('Playwright dual-profile coverage', [
      ...coverage.issues,
      ...(passA.exitCode !== 0 ? [`Pass 1 ([profile-a]) exited with code ${passA.exitCode}`] : []),
      ...(passB.exitCode !== 0 ? [`Pass 2 ([profile-b]) exited with code ${passB.exitCode}`] : []),
    ])
  }

  console.log(
    `[acceptance:native --verify] PASSED: retained artifact ${manifest.artifactId} verified unchanged before, between, and after both profiles (${coverage.summary.passed}/${coverage.summary.total} tests passed, 0 skipped).`,
  )
  return { manifest, coverage: coverage.summary }
}

export async function runPackageFrozen({
  rootDir = REPO_ROOT,
  artifactDir = DEFAULT_ARTIFACT_DIR,
} = {}) {
  const manifestPath = join(artifactDir, 'manifest.json')
  const retainedBundleDir = join(artifactDir, 'bundle')
  if (!existsSync(manifestPath)) {
    throw new Error(`Accepted manifest not found at ${manifestPath}. Run acceptance:native -- --freeze first.`)
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  console.log(
    `[package:frozen] Verifying retained artifact ${manifest.artifactId} and shell guards before packaging...`,
  )

  const prereqs = checkStaticPrerequisites({ rootDir, bundleDir: retainedBundleDir })
  assertNoIssues('Pre-package static prerequisites', prereqs.issues)

  const before = verifyBundleAgainstManifest({
    bundleDir: retainedBundleDir,
    manifest,
    rootDir,
  })
  assertNoIssues('Pre-package manifest verification', before.issues)

  const distNativeDir = resolve(rootDir, 'dist/native')
  const distNativeMtimesBefore = existsSync(distNativeDir)
    ? listFilesRecursive(distNativeDir).map(f => `${toPosix(relative(distNativeDir, f))}:${statSync(f).mtimeMs}`)
    : null

  const tauriDir = resolve(rootDir, 'src-tauri')
  const relFrontendDist = toPosix(relative(tauriDir, retainedBundleDir))
  const frozenConfigAbs = resolve(rootDir, FROZEN_TAURI_CONFIG_REL_PATH)
  const runtimeOverride = JSON.stringify({
    build: {
      beforeBuildCommand: '',
      frontendDist: relFrontendDist,
    },
  })

  const tauriCli = resolve(rootDir, 'node_modules/@tauri-apps/cli/tauri.js')
  console.log(
    `[package:frozen] Packaging Tauri shell from retained artifact (${relFrontendDist}) without running frontend build...`,
  )
  execFileSync(
    process.execPath,
    [tauriCli, 'build', '--no-bundle', '--config', frozenConfigAbs, '--config', runtimeOverride],
    {
      cwd: rootDir,
      env: formatCargoEnv(),
      stdio: 'inherit',
    },
  )

  const after = verifyBundleAgainstManifest({
    bundleDir: retainedBundleDir,
    manifest,
    rootDir,
  })
  assertNoIssues('Post-package manifest verification', after.issues)

  if (distNativeMtimesBefore !== null) {
    const distNativeMtimesAfter = listFilesRecursive(distNativeDir).map(
      f => `${toPosix(relative(distNativeDir, f))}:${statSync(f).mtimeMs}`,
    )
    if (JSON.stringify(distNativeMtimesBefore) !== JSON.stringify(distNativeMtimesAfter)) {
      throw new Error('dist/native was unexpectedly modified during package:frozen (frontend build must not run)')
    }
  }

  const exePath = resolve(rootDir, 'src-tauri/target/release/privacy-wallet.exe')
  const launchCheck = await verifyWindowsPackagedLaunch(exePath)

  console.log(
    `[package:frozen] PASSED: packaged ${exePath} from unchanged artifact ${manifest.artifactId} (manifest verified before and after packaging; launchChecked=${launchCheck.checked}).`,
  )
  return { manifest, exePath, launchCheck }
}

function parseCliArgs(argv) {
  let mode = null
  let artifactDir = process.env['PW_FROZEN_ARTIFACT_DIR']
    ? resolve(process.env['PW_FROZEN_ARTIFACT_DIR'])
    : DEFAULT_ARTIFACT_DIR

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--freeze' || arg === '--verify' || arg === '--package') {
      if (mode !== null) {
        throw new Error(`Specify exactly one mode (--freeze, --verify, or --package); got ${mode} and ${arg}`)
      }
      mode = arg
    } else if (arg === '--artifact-dir' && argv[i + 1]) {
      artifactDir = resolve(argv[i + 1])
      i += 1
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }
  if (!mode) {
    throw new Error('Usage: node scripts/check-native-compatibility.mjs <--freeze|--verify|--package> [--artifact-dir <dir>]')
  }
  return { mode, artifactDir }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { mode, artifactDir } = parseCliArgs(process.argv.slice(2))
    if (mode === '--freeze') {
      runFreeze({ artifactDir })
    } else if (mode === '--verify') {
      runVerify({ artifactDir })
    } else if (mode === '--package') {
      await runPackageFrozen({ artifactDir })
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  }
}
