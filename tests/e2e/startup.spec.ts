import { expect, test } from './fixtures'

test.describe('Startup compatibility and entry isolation (T013)', () => {
  test('demo entry starts offline with visible demo label and no secret inputs', async ({ page }) => {
    expect(await page.evaluate(() => navigator.onLine)).toBe(false)

    await expect(page.locator('[data-app-shell="true"]')).toBeVisible()
    await expect(page.locator('[data-demo-banner="true"]')).toBeVisible()
    await expect(page.locator('[data-demo-banner="true"]')).toContainText(/demo/i)
    await expect(page.locator('[data-demo-banner="true"]')).toContainText(/fictitious/i)

    await expect(page.locator('[data-bootstrap-phase="ready"]')).toBeVisible()
    await expect(page.getByRole('main')).toContainText('0.3.0')

    // No password / recovery phrase / raw key inputs should exist in demo startup.
    await expect(page.locator('input[type="password"]')).toHaveCount(0)

    // Keyboard accessibility: skip link and shell landmarks are present and reachable.
    await expect(page.getByRole('banner')).toBeVisible()
    await expect(page.getByRole('navigation', { name: /wallet sections/i })).toBeVisible()
    await expect(page.getByRole('main')).toBeVisible()
  })

  test('native entry fails visibly when runtime is missing without demo substitution', async ({ context }) => {
    const nativePage = await context.newPage()
    const response = await nativePage.goto('/native/index.native.html')
    expect(response?.ok()).toBe(true)

    await expect(nativePage.locator('[data-app-shell="true"]')).toBeVisible()
    await expect(nativePage.locator('[data-bootstrap-phase="unavailable"]')).toBeVisible()
    await expect(nativePage.locator('[data-status-kind="unavailable"]')).toBeVisible()
    await expect(nativePage.locator('[data-status-kind="unavailable"]')).toContainText(/unavailable/i)

    // Never substitute demo UI or demo controls in native builds.
    await expect(nativePage.locator('[data-demo-banner="true"]')).toHaveCount(0)
    await expect(nativePage.getByRole('button', { name: /sample/i })).toHaveCount(0)

    // All dependent wallet section buttons must remain disabled.
    const navButtons = nativePage.getByRole('navigation', { name: /wallet sections/i }).getByRole('button')
    const count = await navButtons.count()
    expect(count).toBeGreaterThan(0)
    for (let i = 0; i < count; i += 1) {
      await expect(navButtons.nth(i)).toBeDisabled()
    }
  })

  test('native entry fails visibly on incompatible contract version without demo substitution', async ({
    context,
  }) => {
    const nativePage = await context.newPage()
    await nativePage.addInitScript(() => {
      const win = window as unknown as Record<string, unknown>
      win['isTauri'] = true
      win['__TAURI_INTERNALS__'] = {
        invoke: async (cmd: string, payload: { request?: { requestId?: string; command?: string } }) => {
          if (cmd === 'plugin:event|listen') return 1
          if (cmd === 'plugin:event|unlisten') return undefined
          return {
            kind: 'success',
            version: '0.1.0',
            command: payload?.request?.command ?? cmd,
            requestId: payload?.request?.requestId ?? 'r1',
            result: { status: 'ready' },
          }
        },
        transformCallback: () => 1,
        unregisterCallback: () => undefined,
      }
      win['__TAURI_EVENT_PLUGIN_INTERNALS__'] = {
        unregisterListener: () => undefined,
      }
    })

    const response = await nativePage.goto('/native/index.native.html')
    expect(response?.ok()).toBe(true)

    await expect(nativePage.locator('[data-bootstrap-phase="incompatible"]')).toBeVisible()
    await expect(nativePage.locator('[data-status-kind="error"]')).toBeVisible()
    await expect(nativePage.locator('[data-status-kind="error"]')).toContainText(/incompatible/i)

    await expect(nativePage.locator('[data-demo-banner="true"]')).toHaveCount(0)
    await expect(nativePage.getByRole('button', { name: /sample/i })).toHaveCount(0)

    const navButtons = nativePage.getByRole('navigation', { name: /wallet sections/i }).getByRole('button')
    const count = await navButtons.count()
    expect(count).toBeGreaterThan(0)
    for (let i = 0; i < count; i += 1) {
      await expect(navButtons.nth(i)).toBeDisabled()
    }
  })

  test('native entry fails visibly on malformed reply without exposing raw payload or demo fallback', async ({
    context,
  }) => {
    const sentinel = 'RAW_SENTINEL_MALFORMED_999'
    const nativePage = await context.newPage()
    await nativePage.addInitScript(injectedSentinel => {
      const win = window as unknown as Record<string, unknown>
      win['isTauri'] = true
      win['__TAURI_INTERNALS__'] = {
        invoke: async (cmd: string, payload: { request?: { requestId?: string; command?: string } }) => {
          if (cmd === 'plugin:event|listen') return 1
          if (cmd === 'plugin:event|unlisten') return undefined
          return {
            kind: 'success',
            version: '0.3.0',
            command: payload?.request?.command ?? cmd,
            requestId: payload?.request?.requestId ?? 'r1',
            result: { status: 'ready', unexpected: injectedSentinel },
          }
        },
        transformCallback: () => 1,
        unregisterCallback: () => undefined,
      }
      win['__TAURI_EVENT_PLUGIN_INTERNALS__'] = {
        unregisterListener: () => undefined,
      }
    }, sentinel)

    const response = await nativePage.goto('/native/index.native.html')
    expect(response?.ok()).toBe(true)

    await expect(nativePage.locator('[data-bootstrap-phase="malformed"]')).toBeVisible()
    await expect(nativePage.locator('[data-status-kind="error"]')).toBeVisible()

    const bodyText = (await nativePage.locator('body').innerText()) ?? ''
    expect(bodyText).not.toContain(sentinel)

    await expect(nativePage.locator('[data-demo-banner="true"]')).toHaveCount(0)
    await expect(nativePage.getByRole('button', { name: /sample/i })).toHaveCount(0)

    const navButtons = nativePage.getByRole('navigation', { name: /wallet sections/i }).getByRole('button')
    const count = await navButtons.count()
    expect(count).toBeGreaterThan(0)
    for (let i = 0; i < count; i += 1) {
      await expect(navButtons.nth(i)).toBeDisabled()
    }
  })

  test('native entry rejects simulated or sample service authority as incompatible without demo controls (T138)', async ({
    context,
  }) => {
    const nativePage = await context.newPage()
    await nativePage.addInitScript(() => {
      const win = window as unknown as Record<string, unknown>
      win['isTauri'] = true
      win['__TAURI_INTERNALS__'] = {
        invoke: async (cmd: string, payload: { request?: { requestId?: string; command?: string } }) => {
          if (cmd === 'plugin:event|listen') return 1
          if (cmd === 'plugin:event|unlisten') return undefined
          const requestId = payload?.request?.requestId ?? 'r1'
          if (cmd === 'get_app_health') {
            return {
              kind: 'success',
              version: '0.3.0',
              command: 'get_app_health',
              requestId,
              result: { status: 'ready' },
            }
          }
          if (cmd === 'get_capabilities') {
            return {
              kind: 'success',
              version: '0.3.0',
              command: 'get_capabilities',
              requestId,
              result: {
                contractVersion: '0.3.0',
                profile: 'sample',
                networks: ['1001'],
                actions: ['view', 'receive', 'shield'],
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
          }
          return {
            kind: 'failure',
            version: '0.3.0',
            command: payload?.request?.command ?? cmd,
            requestId,
            error: { code: 'unavailable', message: 'unavailable', retry: 'never' },
          }
        },
        transformCallback: () => 1,
        unregisterCallback: () => undefined,
      }
      win['__TAURI_EVENT_PLUGIN_INTERNALS__'] = {
        unregisterListener: () => undefined,
      }
    })

    const response = await nativePage.goto('/native/index.native.html')
    expect(response?.ok()).toBe(true)

    await expect(nativePage.locator('[data-bootstrap-phase="incompatible"]')).toBeVisible()
    await expect(nativePage.locator('[data-status-kind="error"]')).toBeVisible()
    await expect(nativePage.locator('[data-status-kind="error"]')).toContainText(/incompatible/i)

    await expect(nativePage.locator('[data-demo-banner="true"]')).toHaveCount(0)
    await expect(nativePage.getByRole('button', { name: /sample/i })).toHaveCount(0)

    const navButtons = nativePage.getByRole('navigation', { name: /wallet sections/i }).getByRole('button')
    const count = await navButtons.count()
    expect(count).toBeGreaterThan(0)
    for (let i = 0; i < count; i += 1) {
      await expect(navButtons.nth(i)).toBeDisabled()
    }
  })
})
