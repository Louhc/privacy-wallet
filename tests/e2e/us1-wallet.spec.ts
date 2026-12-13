import { expect, test } from './fixtures'

interface DemoRuntimeHook {
  advanceSeconds(seconds: number): void
  scheduleFault(fault: {
    command?: string
    kind: 'drop' | 'delay' | 'malformed' | 'failure'
    afterAccept?: boolean
    releaseOnManual?: boolean
    delayMs?: number
    payload?: unknown
    error?: { code: string; message: string; retry: string }
  }): void
  releaseNextDelayed(): boolean
  setWalletPermissions(walletId: string, allowed: string[], emitRefresh?: boolean): void
  setWalletAutoLock(walletId: string, seconds: number): void
  setWalletPrivateAddress(walletId: string, address: string): void
  getRecordedTelemetry(): { refreshEvents: unknown[]; progressFrames: unknown[] }
  reset(): void
}

test.describe('User Story 1 - Open and protect a wallet (T032)', () => {
  test('full offline wallet lifecycle: create, import, in-flight switch, permission update, manual and timed lock, sentinel scan, and keyboard navigation', async ({
    page,
    context,
  }) => {
    const sentinel = 'SENTINEL_US1_PRIVATE_90471'
    const consoleMessages: string[] = []
    const pageErrors: string[] = []

    page.on('console', msg => {
      consoleMessages.push(msg.text())
    })
    page.on('pageerror', err => {
      pageErrors.push(err.message)
    })

    expect(await page.evaluate(() => navigator.onLine)).toBe(false)
    await expect(page.locator('[data-bootstrap-phase="ready"]')).toBeVisible()
    await expect(page.locator('[data-demo-banner="true"]')).toBeVisible()
    await expect(page.locator('input[type="password"]')).toHaveCount(0)

    // 1. Fresh demo starts empty; create full sample wallet via keyboard/UI
    const createRegion = page.getByRole('region', { name: /create sample wallet/i })
    await createRegion.getByLabel(/sample profile/i).selectOption('sampleA')
    await createRegion.getByLabel(/wallet type/i).selectOption('full')
    await createRegion.getByRole('button', { name: /create sample wallet/i }).focus()
    await page.keyboard.press('Enter')

    await expect(page.getByText('sample-priv-addr-a', { exact: true })).toBeVisible()

    // 2. Import view-only sample wallet
    const importRegion = page.getByRole('region', { name: /import sample wallet/i })
    await importRegion.getByLabel(/sample profile/i).selectOption('sampleB')
    await importRegion.getByLabel(/wallet type/i).selectOption('viewOnly')
    await importRegion.getByRole('button', { name: /import sample wallet/i }).focus()
    await page.keyboard.press('Enter')

    await expect(page.getByText('sample-priv-addr-b', { exact: true })).toBeVisible()
    await expect(page.getByText('sample-priv-addr-a', { exact: true })).toHaveCount(0)

    // 3. Switch during an in-flight read: delay get_wallet for wallet A, then switch back to wallet B
    await page.evaluate(() => {
      const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook })
        .__PW_DEMO_RUNTIME__
      if (!hook) throw new Error('Demo runtime hook missing')
      hook.scheduleFault({ command: 'get_wallet', kind: 'delay', releaseOnManual: true })
    })

    await page.getByRole('button', { name: /sample-wallet-a/i }).click()
    // Wallet B private address disappears immediately on switch
    await expect(page.getByText('sample-priv-addr-b', { exact: true })).toHaveCount(0)

    // Before wallet A resolves, switch back to wallet B
    await page.getByRole('button', { name: /sample-wallet-b/i }).click()
    await expect(page.getByText('sample-priv-addr-b', { exact: true })).toBeVisible()

    // Release delayed stale wallet A reply -> must NOT overwrite wallet B
    await page.evaluate(() => {
      const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook })
        .__PW_DEMO_RUNTIME__
      hook?.releaseNextDelayed()
    })
    await expect(page.getByText('sample-priv-addr-b', { exact: true })).toBeVisible()
    await expect(page.getByText('sample-priv-addr-a', { exact: true })).toHaveCount(0)

    // 4. Exercise backend permission change on view-only wallet (grant shield)
    await page.evaluate(() => {
      const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook })
        .__PW_DEMO_RUNTIME__
      hook?.setWalletPermissions('sample-wallet-b', ['view', 'shield', 'sync'], true)
    })
    await expect(page.getByTestId('action-perm-shield')).toHaveAttribute('data-permitted', 'true')
    await expect(page.getByTestId('action-perm-transfer')).toHaveAttribute(
      'data-permitted',
      'false',
    )

    // 5. Switch to wallet A, inject distinctive fictitious sentinel into wallet address + open draft, trigger error, manual lock & unlock
    await page.evaluate(s => {
      const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook })
        .__PW_DEMO_RUNTIME__
      hook?.setWalletPrivateAddress('sample-wallet-a', `sample-priv-${s}`)
      hook?.setWalletAutoLock('sample-wallet-a', 30)
    }, sentinel)

    await page.getByRole('button', { name: /sample-wallet-a/i }).click()
    await expect(page.getByText(`sample-priv-${sentinel}`)).toBeVisible()

    await expect(page.getByLabel(/rehearsal draft note/i)).toHaveCount(0)
    const amountInput = page.getByLabel(/^amount$/i)
    await amountInput.fill(sentinel)
    await expect(amountInput).toHaveValue(sentinel)

    // Trigger an error containing sentinel in malformed reply, verify sentinel never leaks into UI errors
    await page.evaluate(s => {
      const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook })
        .__PW_DEMO_RUNTIME__
      hook?.scheduleFault({
        command: 'get_wallet',
        kind: 'malformed',
        payload: { leaked: s },
      })
    }, sentinel)
    await page.getByRole('button', { name: /refresh permissions/i }).click()
    await expect(page.locator('[data-error-code="invalid"]')).toBeVisible()

    // Manual lock hides private address and clears form immediately
    await page.getByRole('button', { name: /^lock wallet$/i }).click()
    await expect(page.getByRole('button', { name: /unlock sample wallet/i })).toBeVisible()
    await expect(page.locator('body')).not.toContainText(sentinel)

    // Unlock via keyboard retrieves current state without restoring old form input
    await page.getByRole('button', { name: /unlock sample wallet/i }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByText(`sample-priv-${sentinel}`)).toBeVisible()
    await expect(page.getByLabel(/^amount$/i)).toHaveValue('')

    // 6. Service-clock timed auto-lock hides real Contact form draft immediately and blocks continuation
    await page.getByRole('button', { name: 'Contacts' }).click()
    await page.getByRole('button', { name: /create contact/i }).click()
    const contactLabel = page.getByLabel(/contact label/i)
    await contactLabel.fill(sentinel)
    await expect(contactLabel).toHaveValue(sentinel)
    await page.evaluate(() => {
      const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook })
        .__PW_DEMO_RUNTIME__
      hook?.advanceSeconds(30)
    })
    await expect(page.getByRole('button', { name: /unlock sample wallet/i })).toBeVisible()
    await expect(page.locator('body')).not.toContainText(sentinel)
    await expect(page.getByRole('button', { name: 'Payments' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Contacts' })).toBeDisabled()

    // 7. Scan storage, diagnostics, events, progress, and console for the sentinel
    const storageDump = await page.evaluate(async () => {
      const localKeys = Object.keys(window.localStorage).map(k => [
        k,
        window.localStorage.getItem(k),
      ])
      const sessionKeys = Object.keys(window.sessionStorage).map(k => [
        k,
        window.sessionStorage.getItem(k),
      ])
      const cookies = document.cookie
      const indexedDbNames =
        typeof indexedDB.databases === 'function' ? await indexedDB.databases() : []
      const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook })
        .__PW_DEMO_RUNTIME__
      const telemetry = hook?.getRecordedTelemetry() ?? { refreshEvents: [], progressFrames: [] }
      return JSON.stringify({
        localKeys,
        sessionKeys,
        cookies,
        indexedDbNames,
        telemetry,
        bodyText: document.body.innerText,
      })
    })

    expect(storageDump).not.toContain(sentinel)
    expect(consoleMessages.join('\n')).not.toContain(sentinel)
    expect(pageErrors).toEqual([])

    // Close session and confirm clean shutdown with no persisted cookies/storage
    const cookiesAfter = await context.cookies()
    expect(JSON.stringify(cookiesAfter)).not.toContain(sentinel)
    await page.close()
  })
})
