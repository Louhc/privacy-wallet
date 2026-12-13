// @vitest-environment node
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createBootstrapController } from '../../src/app/bootstrap'
import { CONTRACT_VERSION } from '../../src/backend/client'
import { createNativeClient, type NativeTransport } from '../../src/backend/native/client'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const IS_WINDOWS = process.platform === 'win32'

function delay(ms: number): Promise<void> {
  return new Promise(resolveDelay => setTimeout(resolveDelay, ms))
}

function killProcessTree(child: ChildProcess): void {
  if (!child.pid) return
  if (IS_WINDOWS) {
    try {
      execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
      })
    } catch {
      // Process may have already exited.
    }
    return
  }
  try {
    child.kill('SIGTERM')
  } catch {
    // Ignore exit race.
  }
}

async function waitForHttpOk(url: string, timeoutMs: number): Promise<string> {
  const deadline = Date.now() + timeoutMs
  let lastError: unknown = null
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url)
      if (res.ok) {
        return await res.text()
      }
      lastError = new Error(`HTTP ${res.status}`)
    } catch (err) {
      lastError = err
    }
    await delay(200)
  }
  throw new Error(`Timed out waiting for ${url}: ${String(lastError)}`)
}

function queryWebView2Version(): string | null {
  if (!IS_WINDOWS) return null
  const keys = [
    'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
    'HKCU\\Software\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
  ]
  for (const key of keys) {
    try {
      const out = execFileSync('reg', ['query', key, '/v', 'pv'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
      const match = out.match(/pv\s+REG_SZ\s+(\S+)/i)
      if (match?.[1]) return match[1]
    } catch {
      // Try next hive.
    }
  }
  return null
}

function createControlledTransport(
  invoke: NativeTransport['invoke'],
  available = true,
): NativeTransport {
  return {
    isAvailable: () => available,
    invoke,
    createProgressChannel: () => ({ handle: null, dispose: () => {} }),
    listenRefresh: async () => () => {},
  }
}

describe('T111 Windows WebView2 desktop shell smoke checks', () => {
  it('enforces least-privilege command permissions, strict CSP, and blocked external navigation/popups', () => {
    const tauriConf = JSON.parse(
      readFileSync(join(REPO_ROOT, 'src-tauri/tauri.conf.json'), 'utf8'),
    ) as {
      build: { devUrl: string; frontendDist: string; beforeDevCommand: string; beforeBuildCommand: string }
      app: {
        windows: {
          label: string
          url: string
          create: boolean
          width: number
          height: number
          minWidth: number
          minHeight: number
        }[]
        security: { capabilities: string[]; csp: string }
      }
    }

    expect(tauriConf.build.frontendDist).toBe('../dist/native')
    expect(tauriConf.build.devUrl).toBe('http://127.0.0.1:1420')
    expect(tauriConf.app.windows).toHaveLength(1)
    const mainWindow = tauriConf.app.windows[0]!
    expect(mainWindow.label).toBe('main')
    expect(mainWindow.url).toBe('index.native.html')
    expect(mainWindow.create).toBe(false)
    expect(mainWindow.minWidth).toBe(800)
    expect(mainWindow.minHeight).toBe(600)

    const csp = tauriConf.app.security.csp
    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain("script-src 'self'")
    expect(csp).not.toMatch(/unsafe-eval|unsafe-inline/i)
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("frame-src 'none'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).toContain("base-uri 'none'")
    expect(csp).toContain("form-action 'none'")

    const capability = JSON.parse(
      readFileSync(join(REPO_ROOT, 'src-tauri/capabilities/main.json'), 'utf8'),
    ) as {
      identifier: string
      windows: string[]
      local: boolean
      permissions: string[]
    }

    expect(capability.identifier).toBe('main')
    expect(capability.windows).toEqual(['main'])
    expect(capability.local).toBe(true)
    expect([...capability.permissions].sort()).toEqual([
      'allow-get-app-health',
      'allow-get-capabilities',
      'core:event:allow-listen',
      'core:event:allow-unlisten',
    ])

    const buildRs = readFileSync(join(REPO_ROOT, 'src-tauri/build.rs'), 'utf8')
    expect(buildRs).toContain('&["get_app_health", "get_capabilities"]')

    const libRs = readFileSync(join(REPO_ROOT, 'src-tauri/src/lib.rs'), 'utf8')
    expect(libRs).toContain('.on_navigation(is_allowed_navigation)')
    expect(libRs).toContain('.on_new_window(|_url, _features| NewWindowResponse::Deny)')
    expect(libRs).toContain('tauri::generate_handler![get_app_health, get_capabilities]')

    // Run Rust shell unit tests with rustup proxies first on PATH (x86_64-pc-windows-msvc).
    const cargoBin = join(homedir(), '.cargo', 'bin')
    const cargoPath = existsSync(cargoBin)
      ? `${cargoBin}${delimiter}${process.env.PATH ?? ''}`
      : (process.env.PATH ?? '')
    const cargoOut = execFileSync(
      'cargo',
      ['test', '--locked', '--manifest-path', 'src-tauri/Cargo.toml', '--lib'],
      {
        cwd: REPO_ROOT,
        env: { ...process.env, PATH: cargoPath },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )
    expect(cargoOut).toContain('navigation_allows_only_packaged_origins_and_blocks_external_or_unsafe_urls')
    expect(cargoOut).toContain('native_probe_commands_enforce_command_match_and_report_unavailable')
  })

  it('handles missing service, unavailable probes, incompatible version, and malformed replies with zero demo controls', async () => {
    // 1. Missing native runtime
    const missingClient = createNativeClient({
      transport: createControlledTransport(async () => ({}), false),
    })
    const missingBoot = createBootstrapController(missingClient, { allowSampleInteractions: false })
    const missingState = await missingBoot.check()
    expect(missingState).not.toBeNull()
    expect(missingState!.phase).toBe('unavailable')
    expect(missingState!.gates.sampleInteractionsAllowed).toBe(false)
    expect(missingState!.gates.actions).toEqual([])

    // 2. Shell unavailable probe responses matching src-tauri/src/lib.rs
    const unavailableClient = createNativeClient({
      transport: createControlledTransport(async (command, payload) => {
        const req = (payload as { request: { requestId: string } }).request
        if (command === 'get_app_health') {
          return {
            kind: 'success',
            version: CONTRACT_VERSION,
            command: 'get_app_health',
            requestId: req.requestId,
            result: { status: 'unavailable' },
          }
        }
        return {
          kind: 'failure',
          version: CONTRACT_VERSION,
          command,
          requestId: req.requestId,
          error: { code: 'unavailable', message: 'unavailable', retry: 'never' },
        }
      }),
    })
    const unavailableBoot = createBootstrapController(unavailableClient, {
      allowSampleInteractions: false,
    })
    const unavailableState = await unavailableBoot.check()
    expect(unavailableState).not.toBeNull()
    expect(unavailableState!.phase).toBe('unavailable')
    expect(unavailableState!.gates.sampleInteractionsAllowed).toBe(false)
    expect(unavailableState!.gates.actions).toEqual([])

    // 3. Incompatible contract version reply
    const incompatibleClient = createNativeClient({
      transport: createControlledTransport(async (command, payload) => {
        const req = (payload as { request: { requestId: string } }).request
        return {
          kind: 'success',
          version: '0.2.0',
          command,
          requestId: req.requestId,
          result: { status: 'ready' },
        }
      }),
    })
    const incompatibleBoot = createBootstrapController(incompatibleClient, {
      allowSampleInteractions: false,
    })
    const incompatibleState = await incompatibleBoot.check()
    expect(incompatibleState).not.toBeNull()
    expect(['incompatible', 'malformed']).toContain(incompatibleState!.phase)
    expect(incompatibleState!.gates.sampleInteractionsAllowed).toBe(false)
    expect(incompatibleState!.gates.actions).toEqual([])

    // 4. Malformed reply carrying a fictitious sentinel must never leak payload or enable actions
    const sentinel = 'SHELL_MALFORMED_SENTINEL_7382'
    const malformedClient = createNativeClient({
      transport: createControlledTransport(async () => ({
        kind: 'success',
        corrupted: sentinel,
      })),
    })
    const malformedBoot = createBootstrapController(malformedClient, {
      allowSampleInteractions: false,
    })
    const malformedState = await malformedBoot.check()
    expect(malformedState).not.toBeNull()
    expect(malformedState!.phase).toBe('malformed')
    expect(malformedState!.gates.sampleInteractionsAllowed).toBe(false)
    expect(malformedState!.gates.actions).toEqual([])
    expect(JSON.stringify(malformedState)).not.toContain(sentinel)

    // 4b. Simulated/sample capabilities in desktop mode must be rejected as incompatible (T138)
    const simulatedClient = createNativeClient({
      transport: createControlledTransport(async (command, payload) => {
        const req = (payload as { request: { requestId: string } }).request
        if (command === 'get_app_health') {
          return {
            kind: 'success',
            version: CONTRACT_VERSION,
            command: 'get_app_health',
            requestId: req.requestId,
            result: { status: 'ready' },
          }
        }
        return {
          kind: 'success',
          version: CONTRACT_VERSION,
          command: 'get_capabilities',
          requestId: req.requestId,
          result: {
            contractVersion: CONTRACT_VERSION,
            profile: 'sample',
            networks: ['1001'],
            actions: ['view'],
            methods: ['broadcaster'],
            interactions: 'simulated',
            publicSigning: 'simulated',
            privateSpending: 'simulated',
            userPreparation: false,
            shieldPreparation: false,
            createSample: true,
            importSample: true,
            createProtected: false,
            restoreProtected: false,
          },
        }
      }),
    })
    const simulatedBoot = createBootstrapController(simulatedClient, {
      allowSampleInteractions: false,
    })
    const simulatedState = await simulatedBoot.check()
    expect(simulatedState).not.toBeNull()
    expect(simulatedState!.phase).toBe('incompatible')
    expect(simulatedState!.capabilities).toBeNull()
    expect(simulatedState!.gates.sampleInteractionsAllowed).toBe(false)
    expect(simulatedState!.gates.actions).toEqual([])

    // 5. Verify built native output contains zero working demo controls or mock hooks
    const nativeDir = join(REPO_ROOT, 'dist/native')
    expect(existsSync(join(nativeDir, 'index.native.html'))).toBe(true)
    const assetsDir = join(nativeDir, 'assets')
    for (const file of readdirSync(assetsDir)) {
      if (!file.endsWith('.js')) continue
      const js = readFileSync(join(assetsDir, file), 'utf8')
      expect(js).not.toContain('__PW_DEMO_RUNTIME__')
      expect(js).not.toContain('createMockService')
      expect(js).not.toContain('SampleOnboarding')
      expect(js).not.toContain('sample-wallet-a')
    }
  })

  it.skipIf(!IS_WINDOWS)(
    'verifies WebView2 runtime and launches the built desktop shell cleanly',
    async () => {
      const wv2Version = queryWebView2Version()
      expect(wv2Version).not.toBeNull()

      const releaseExe = join(REPO_ROOT, 'src-tauri/target/release/privacy-wallet.exe')
      expect(existsSync(releaseExe)).toBe(true)

      const child = spawn(releaseExe, [], {
        cwd: REPO_ROOT,
        stdio: 'ignore',
        windowsHide: true,
      })

      try {
        expect(child.pid).toBeDefined()
        await delay(1500)
        expect(child.exitCode).toBeNull()
        expect(child.killed).toBe(false)
      } finally {
        killProcessTree(child)
      }
    },
  )

  it.skipIf(!IS_WINDOWS)(
    'launches the native development frontend and debug WebView2 shell cleanly',
    async () => {
      const viteBin = join(REPO_ROOT, 'node_modules/vite/bin/vite.js')
      const devServer = spawn(process.execPath, [viteBin, '--mode', 'native'], {
        cwd: REPO_ROOT,
        stdio: 'ignore',
        windowsHide: true,
      })

      let debugShell: ChildProcess | null = null
      try {
        const html = await waitForHttpOk('http://127.0.0.1:1420/index.native.html', 10_000)
        expect(html).toContain('Privacy Wallet · Desktop')
        expect(html).toContain('/src/app/native.tsx')
        expect(html).not.toContain('index.demo.html')
        expect(html).not.toContain('demo.tsx')

        const debugExe = join(REPO_ROOT, 'src-tauri/target/debug/privacy-wallet.exe')
        if (existsSync(debugExe)) {
          debugShell = spawn(debugExe, [], {
            cwd: REPO_ROOT,
            stdio: 'ignore',
            windowsHide: true,
          })
          expect(debugShell.pid).toBeDefined()
          await delay(1500)
          expect(debugShell.exitCode).toBeNull()
          expect(debugShell.killed).toBe(false)
        }
      } finally {
        if (debugShell) killProcessTree(debugShell)
        killProcessTree(devServer)
      }
    },
  )
})
