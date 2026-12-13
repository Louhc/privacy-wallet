import console from 'node:console'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, join, posix, relative, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { boundaryError } from './import-boundaries.mjs'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.js', '.jsx', '.mjs']

export const FORBIDDEN_NATIVE_SOURCE_PATTERNS = [
  { id: 'mock-adapter', pattern: /^src\/backend\/mock(\/|$)/ },
  { id: 'demo-entry', pattern: /^src\/app\/(demo|DemoApp)\.[cm]?[jt]sx?$/ },
  { id: 'sample-onboarding', pattern: /^src\/features\/onboarding\/SampleOnboarding\.[cm]?[jt]sx?$/ },
  { id: 'fixtures-module', pattern: /(^|\/)fixtures(\/|$)/ },
]

export const FORBIDDEN_NATIVE_BUNDLE_TOKENS = [
  { id: 'demo-runtime-hook', pattern: /__PW_DEMO_RUNTIME__/ },
  { id: 'mock-service-factory', pattern: /\bcreateMockService\b/ },
  { id: 'mock-client-factory', pattern: /\bcreateMockClient\b/ },
  { id: 'mock-runtime-factory', pattern: /\bcreateMockRuntime\b/ },
  { id: 'demo-app-component', pattern: /\bDemoApp\b/ },
  { id: 'sample-onboarding-component', pattern: /\bSampleOnboarding\b/ },
  { id: 'demo-banner', pattern: /Offline demo preview/i },
  { id: 'demo-label', pattern: /Demo Preview/ },
  { id: 'mock-wallet-a', pattern: /sample-wallet-a/ },
  { id: 'mock-wallet-b', pattern: /sample-wallet-b/ },
  { id: 'mock-address-a', pattern: /sample-priv-addr-a/ },
  { id: 'mock-address-b', pattern: /sample-priv-addr-b/ },
  { id: 'mock-spender', pattern: /sample-spender-1001/ },
  { id: 'mock-operation-fixture', pattern: /sample-op-(?:proving|unknown|reversed)/ },
]

export const FORBIDDEN_DYNAMIC_EVAL_PATTERNS = [
  { id: 'eval-call', pattern: /\beval\s*\(/ },
  { id: 'new-function', pattern: /\bnew\s+Function\s*\(/ },
  { id: 'function-constructor', pattern: /(?:^|[^\w.$])Function\s*\(/ },
  { id: 'string-timeout', pattern: /\bset(?:Timeout|Interval)\s*\(\s*['"`]/ },
]

function toPosix(filePath) {
  return filePath.replaceAll('\\', '/')
}

function resolveLocalModule(fromFile, specifier) {
  if (!specifier.startsWith('.')) return null
  const clean = specifier.replace(/[?#].*$/, '')
  const base = resolve(dirname(fromFile), clean)
  if (existsSync(base) && statSync(base).isFile()) {
    return base
  }
  for (const ext of SOURCE_EXTENSIONS) {
    const withExt = `${base}${ext}`
    if (existsSync(withExt) && statSync(withExt).isFile()) {
      return withExt
    }
  }
  for (const ext of SOURCE_EXTENSIONS) {
    const indexCandidate = join(base, `index${ext}`)
    if (existsSync(indexCandidate) && statSync(indexCandidate).isFile()) {
      return indexCandidate
    }
  }
  return null
}

function extractModuleSpecifiersAndChecks(filePath, content) {
  const scriptKind = filePath.endsWith('.tsx') || filePath.endsWith('.jsx')
    ? ts.ScriptKind.TSX
    : ts.ScriptKind.TS
  const sf = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, scriptKind)
  const specifiers = []
  const dynamicEvalHits = []

  function recordSpecifier(text, typeOnly = false) {
    if (typeof text === 'string') {
      specifiers.push({ specifier: text, typeOnly })
    }
  }

  function isTypeOnlyImport(node) {
    if (!node.importClause) return false
    if (node.importClause.isTypeOnly) return true
    if (
      !node.importClause.name &&
      node.importClause.namedBindings &&
      ts.isNamedImports(node.importClause.namedBindings) &&
      node.importClause.namedBindings.elements.length > 0 &&
      node.importClause.namedBindings.elements.every(el => el.isTypeOnly)
    ) {
      return true
    }
    return false
  }

  function isTypeOnlyExport(node) {
    if (node.isTypeOnly) return true
    if (
      node.exportClause &&
      ts.isNamedExports(node.exportClause) &&
      node.exportClause.elements.length > 0 &&
      node.exportClause.elements.every(el => el.isTypeOnly)
    ) {
      return true
    }
    return false
  }

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      recordSpecifier(node.moduleSpecifier.text, isTypeOnlyImport(node))
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      recordSpecifier(node.moduleSpecifier.text, isTypeOnlyExport(node))
    } else if (ts.isImportEqualsDeclaration(node)) {
      dynamicEvalHits.push('import-equals-forbidden')
    } else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const arg = node.arguments[0]
        if (arg && ts.isStringLiteral(arg)) {
          recordSpecifier(arg.text)
        } else {
          dynamicEvalHits.push('dynamic-import-non-literal')
        }
      } else if (ts.isIdentifier(node.expression)) {
        const name = node.expression.text
        if (name === 'eval') {
          dynamicEvalHits.push('eval-call')
        } else if (name === 'Function') {
          dynamicEvalHits.push('function-constructor')
        } else if (name === 'require') {
          dynamicEvalHits.push('cjs-require')
        } else if (
          (name === 'setTimeout' || name === 'setInterval') &&
          node.arguments[0] &&
          (ts.isStringLiteral(node.arguments[0]) || ts.isNoSubstitutionTemplateLiteral(node.arguments[0]))
        ) {
          dynamicEvalHits.push('string-timer-eval')
        }
      }
    } else if (ts.isNewExpression(node)) {
      if (ts.isIdentifier(node.expression) && node.expression.text === 'Function') {
        dynamicEvalHits.push('new-function')
      }
    }
    ts.forEachChild(node, visit)
  }

  visit(sf)
  return { specifiers, dynamicEvalHits }
}

/**
 * Walks the complete static module import graph starting at `entryPath` (default `src/app/native.tsx`)
 * and verifies that no mock adapters, fixtures, demo/debug controls, fallback hooks, boundary
 * violations, or dynamic evaluation primitives are reachable.
 */
export function inspectNativeImportGraph({
  rootDir = REPO_ROOT,
  entryRelPath = 'src/app/native.tsx',
} = {}) {
  const issues = []
  const visited = new Set()
  const entryAbs = resolve(rootDir, entryRelPath)

  if (!existsSync(entryAbs)) {
    return {
      ok: false,
      visitedCount: 0,
      visitedFiles: [],
      issues: [`Missing native entry file: ${entryRelPath}`],
    }
  }

  // Verify native entry explicitly disables sample interactions and does not fall back to mock.
  const entrySource = readFileSync(entryAbs, 'utf8')
  if (!/allowSampleInteractions\s*:\s*false/.test(entrySource)) {
    issues.push(`${entryRelPath}: native entry must explicitly set allowSampleInteractions: false`)
  }
  if (/allowSampleInteractions\s*:\s*true/.test(entrySource)) {
    issues.push(`${entryRelPath}: native entry must never enable sample interactions`)
  }
  if (/createMock(?:Client|Service|Runtime)/.test(entrySource)) {
    issues.push(`${entryRelPath}: native entry must never reference mock fallback factories`)
  }

  const queue = [entryAbs]
  while (queue.length > 0) {
    const currentAbs = queue.shift()
    const rel = toPosix(relative(rootDir, currentAbs))
    if (visited.has(rel)) continue
    visited.add(rel)

    for (const rule of FORBIDDEN_NATIVE_SOURCE_PATTERNS) {
      if (rule.pattern.test(rel)) {
        issues.push(`Forbidden module reachable from native entry [${rule.id}]: ${rel}`)
      }
    }

    const ext = extname(currentAbs).toLowerCase()
    if (!SOURCE_EXTENSIONS.includes(ext)) {
      continue
    }

    const content = readFileSync(currentAbs, 'utf8')
    const { specifiers, dynamicEvalHits } = extractModuleSpecifiersAndChecks(currentAbs, content)

    for (const hit of dynamicEvalHits) {
      issues.push(`Dynamic evaluation or forbidden import [${hit}] in ${rel}`)
    }

    const srcRelative = rel.startsWith('src/') ? rel.slice(4) : rel
    for (const { specifier, typeOnly } of specifiers) {
      if (rel.startsWith('src/') && !rel.startsWith('src/backend/generated/')) {
        const boundaryMsg = boundaryError(srcRelative, specifier)
        if (boundaryMsg) {
          issues.push(`Import boundary violation in ${rel} -> '${specifier}': ${boundaryMsg}`)
        }
      }
      if (/^src\/backend\/mock(\/|$)/.test(posix.normalize(specifier))) {
        issues.push(`Forbidden mock specifier in ${rel} -> '${specifier}'`)
      }
      if (typeOnly) {
        continue
      }
      const resolved = resolveLocalModule(currentAbs, specifier)
      if (resolved) {
        const resolvedRel = toPosix(relative(rootDir, resolved))
        if (!visited.has(resolvedRel)) {
          queue.push(resolved)
        }
      }
    }
  }

  return {
    ok: issues.length === 0,
    visitedCount: visited.size,
    visitedFiles: [...visited].sort(),
    issues,
  }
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

/**
 * Inspects built `dist/native/` (and optionally `dist/demo/`) artifacts to reject mock fixtures,
 * debug controls, native fallback, dynamic evaluation, remote asset references, and output crossover.
 */
export function inspectBuiltBundles({
  rootDir = REPO_ROOT,
  nativeDir = 'dist/native',
  demoDir = 'dist/demo',
  requireDemo = true,
} = {}) {
  const issues = []
  const nativeAbs = resolve(rootDir, nativeDir)
  const demoAbs = resolve(rootDir, demoDir)

  if (!existsSync(nativeAbs)) {
    issues.push(`Missing native build directory: ${nativeDir} (run npm run build first)`)
    return { ok: false, nativeFiles: [], demoFiles: [], issues }
  }

  const nativeFiles = listFilesRecursive(nativeAbs).map(f => toPosix(relative(nativeAbs, f))).sort()
  const demoFiles = existsSync(demoAbs)
    ? listFilesRecursive(demoAbs).map(f => toPosix(relative(demoAbs, f))).sort()
    : []

  if (!nativeFiles.includes('index.native.html')) {
    issues.push(`${nativeDir}: missing index.native.html entry`)
  }
  if (nativeFiles.includes('index.demo.html')) {
    issues.push(`${nativeDir}: demo/native crossover detected (contains index.demo.html)`)
  }
  if (nativeFiles.some(f => /(^|\/)demo\b/i.test(f))) {
    issues.push(`${nativeDir}: demo/native crossover detected in asset names`)
  }

  if (requireDemo) {
    if (!existsSync(demoAbs)) {
      issues.push(`Missing demo build directory: ${demoDir} (run npm run build:demo first)`)
    } else {
      if (!demoFiles.includes('index.demo.html')) {
        issues.push(`${demoDir}: missing index.demo.html entry`)
      }
      if (demoFiles.includes('index.native.html')) {
        issues.push(`${demoDir}: demo/native crossover detected (contains index.native.html)`)
      }
      const demoHtml = existsSync(join(demoAbs, 'index.demo.html'))
        ? readFileSync(join(demoAbs, 'index.demo.html'), 'utf8')
        : ''
      const nativeHtml = existsSync(join(nativeAbs, 'index.native.html'))
        ? readFileSync(join(nativeAbs, 'index.native.html'), 'utf8')
        : ''
      if (demoHtml && nativeHtml && demoHtml === nativeHtml) {
        issues.push('Demo and native HTML entries are identical; outputs must remain distinct')
      }
    }
  }

  for (const relFile of nativeFiles) {
    const absFile = join(nativeAbs, relFile)
    const ext = extname(relFile).toLowerCase()
    if (!['.html', '.js', '.mjs', '.css'].includes(ext)) continue
    const content = readFileSync(absFile, 'utf8')

    if (ext === '.html') {
      if (/\b(?:src|href)\s*=\s*["'](?:https?:|wss?:|\/\/)/i.test(content)) {
        issues.push(`${nativeDir}/${relFile}: remote asset reference found in native HTML`)
      }
      if (/index\.demo\.html/i.test(content)) {
        issues.push(`${nativeDir}/${relFile}: references index.demo.html`)
      }
    }

    for (const token of FORBIDDEN_NATIVE_BUNDLE_TOKENS) {
      if (token.pattern.test(content)) {
        issues.push(`${nativeDir}/${relFile}: forbidden demo/mock token [${token.id}] found`)
      }
    }

    if (ext === '.js' || ext === '.mjs') {
      for (const rule of FORBIDDEN_DYNAMIC_EVAL_PATTERNS) {
        if (rule.pattern.test(content)) {
          issues.push(`${nativeDir}/${relFile}: dynamic evaluation [${rule.id}] found`)
        }
      }
      if (/allowSampleInteractions\s*:\s*(?:!0|true)\b/.test(content)) {
        issues.push(`${nativeDir}/${relFile}: native bundle enables sample interactions`)
      }
    }
  }

  return {
    ok: issues.length === 0,
    nativeFiles,
    demoFiles,
    issues,
  }
}

export function runReleaseIsolationCheck(options = {}) {
  const graph = inspectNativeImportGraph(options)
  const bundles = inspectBuiltBundles(options)
  const issues = [...graph.issues, ...bundles.issues]
  return {
    ok: issues.length === 0,
    graph,
    bundles,
    issues,
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const skipBundles = process.argv.includes('--graph-only')
  const result = skipBundles
    ? { graph: inspectNativeImportGraph(), bundles: null, issues: [] }
    : runReleaseIsolationCheck()

  if (skipBundles) {
    result.issues = [...result.graph.issues]
  }

  if (result.issues.length > 0) {
    console.error('Release isolation check FAILED:')
    for (const issue of result.issues) {
      console.error(`  - ${issue}`)
    }
    process.exit(1)
  }

  console.log(
    `Release isolation check PASSED: inspected ${result.graph.visitedCount} native source modules` +
      (result.bundles
        ? ` and ${result.bundles.nativeFiles.length} native / ${result.bundles.demoFiles.length} demo bundle files.`
        : '.'),
  )
}
