import { expect, test } from './fixtures'

interface DemoRuntimeHook {
  advanceSeconds(seconds: number): void
  scheduleFault(fault: {
    command: string
    kind: 'drop' | 'delay' | 'malformed'
    payload?: unknown
  }): void
  setWalletPrivateAddress(walletId: string, address: string): void
  setWalletAutoLock(walletId: string, seconds: number): void
  preparePrivateSpend(walletId: string, chainId: string): void
  completeArtifactPreparation(walletId: string, chainId: string): number
  getRecordedTelemetry(): { refreshEvents: unknown[]; progressFrames: unknown[] }
}

test.describe('T109 Cross-story fictitious-sentinel privacy scans and disabled artifacts', () => {
  test('prevents sentinel leakage across storage, diagnostics, errors, progress, events, switches, locks, and close', async ({
    page,
    context,
  }, testInfo) => {
    const sentinelWallet = 'FICTITIOUS_SENTINEL_WALLET_9021'
    const sentinelPayment = 'FICTITIOUS_SENTINEL_PAYMENT_4418'
    const sentinelContact = 'FICTITIOUS_SENTINEL_CONTACT_7731'
    const allSentinels = [sentinelWallet, sentinelPayment, sentinelContact]

    const consoleMessages: string[] = []
    const pageErrors: string[] = []
    page.on('console', msg => consoleMessages.push(msg.text()))
    page.on('pageerror', err => pageErrors.push(err.message))

    // Confirm Playwright test artifacts stay disabled per privacy rules
    expect(testInfo.project.use.trace).toBe('off')
    expect(testInfo.project.use.screenshot).toBe('off')
    expect(testInfo.project.use.video).toBe('off')

    await expect(page.locator('[data-bootstrap-phase="ready"]')).toBeVisible()

    // 1. Create Wallet A and Wallet B, inject sentinel into Wallet A private address and auto-lock timer
    const createRegion = page.getByRole('region', { name: /create sample wallet/i })
    await createRegion.getByLabel(/sample profile/i).selectOption('sampleA')
    await createRegion.getByLabel(/wallet type/i).selectOption('full')
    await createRegion.getByRole('button', { name: /create sample wallet/i }).click()
    await expect(page.getByText(/active wallet: sample-wallet-a/i)).toBeVisible()

    const importRegion = page.getByRole('region', { name: /import sample wallet/i })
    await importRegion.getByLabel(/sample profile/i).selectOption('sampleB')
    await importRegion.getByLabel(/wallet type/i).selectOption('viewOnly')
    await importRegion.getByRole('button', { name: /import sample wallet/i }).click()
    await expect(page.getByText(/active wallet: sample-wallet-b/i)).toBeVisible()

    await page.evaluate(s => {
      const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook }).__PW_DEMO_RUNTIME__
      hook?.setWalletPrivateAddress('sample-wallet-a', `0zk1sample-${s}`)
      hook?.setWalletAutoLock('sample-wallet-a', 45)
      hook?.preparePrivateSpend('sample-wallet-a', '1001')
    }, sentinelWallet)

    await page.getByRole('button', { name: /sample-wallet-a/i }).click()
    await expect(page.getByText(`0zk1sample-${sentinelWallet}`)).toBeVisible()

    // 2. Enter sentinel into Contacts form and create a contact in Wallet A
    await page.getByRole('button', { name: 'Contacts', exact: true }).click()
    await page.getByRole('button', { name: /create contact/i }).click()
    const contactDialog = page.getByRole('dialog', { name: /create contact/i })
    await contactDialog.getByLabel(/contact label/i).fill(sentinelContact)
    await contactDialog.getByLabel(/private universal address/i).fill(`0zk1sample-${sentinelContact}`)
    await contactDialog.getByRole('button', { name: /save contact/i }).click()
    await expect(page.getByText(sentinelContact, { exact: true })).toBeVisible()

    // 3. Enter sentinel into Payments transfer form and trigger a malformed quote error carrying sentinel
    await page.getByRole('button', { name: 'Payments', exact: true }).click()
    await page.getByRole('button', { name: 'Private transfer', exact: true }).click()
    await page.getByLabel('Asset', { exact: true }).selectOption('asset-susd')
    await page.getByLabel('Amount', { exact: true }).fill('1')
    await page.getByLabel(/private destination address/i).fill(`0zk1sample-${sentinelPayment}`)
    await page.getByRole('button', { name: /continue to review/i }).click()

    await page.evaluate(s => {
      const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook }).__PW_DEMO_RUNTIME__
      hook?.scheduleFault({
        command: 'estimate_operation',
        kind: 'malformed',
        payload: { secretLeak: s },
      })
    }, sentinelPayment)
    await page.getByRole('button', { name: /request estimate/i }).click()
    await expect(page.getByRole('alert')).toBeVisible()
    // Safe error display must not echo the malformed payload sentinel
    const alertText = await page.getByRole('alert').allInnerTexts()
    expect(alertText.join('\n')).not.toContain(sentinelPayment)

    // Trigger a progress-emitting command (start_proving) so progress frames are scanned too
    await page.getByRole('button', { name: /request estimate/i }).click()
    const reviewRegion = page.getByRole('region', { name: /payment review/i })
    await expect(reviewRegion).toBeVisible()
    const prepare = page.getByRole('button', { name: /prepare payment resources/i })
    if (await prepare.count()) {
      await prepare.click()
      await expect
        .poll(() =>
          page.evaluate(() => {
            const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook }).__PW_DEMO_RUNTIME__
            return hook?.completeArtifactPreparation('sample-wallet-a', '1001') ?? 0
          }),
        )
        .toBeGreaterThan(0)
      await page.getByRole('button', { name: /refresh payment prerequisites/i }).click()
      await expect(prepare).toHaveCount(0)
    }
    await reviewRegion.getByLabel(/i consent to this exact quote/i).check()
    await page.getByRole('button', { name: /confirm and create operation/i }).click()
    const execution = page.getByRole('region', { name: /operation execution/i })
    await execution.getByRole('button', { name: /private spending/i }).click()
    await expect(page.getByRole('button', { name: /start proof generation/i })).toBeEnabled()
    await page.getByRole('button', { name: /start proof generation/i }).click()
    await expect(page.getByTestId('operation-state')).toHaveText('proving')
    await expect
      .poll(() =>
        page.evaluate(() => {
          const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook }).__PW_DEMO_RUNTIME__
          return hook?.getRecordedTelemetry().progressFrames.length ?? 0
        }),
      )
      .toBeGreaterThan(0)

    // 4. Switch to Wallet B -> ALL Wallet A sentinels must disappear immediately
    await page.getByRole('button', { name: 'Overview', exact: true }).click()
    await page.getByRole('button', { name: /sample-wallet-b/i }).click()
    await expect(page.getByText(/active wallet: sample-wallet-b/i)).toBeVisible()

    const walletBBody = await page.locator('body').innerText()
    for (const s of allSentinels) {
      expect(walletBBody).not.toContain(s)
    }

    // 5. Switch back to Wallet A, open Payments with sentinel draft, then trigger timed auto-lock
    await page.getByRole('button', { name: /sample-wallet-a/i }).click()
    await expect(page.getByText(`0zk1sample-${sentinelWallet}`)).toBeVisible()

    await page.getByRole('button', { name: 'Payments', exact: true }).click()
    await page.getByRole('button', { name: 'Private transfer', exact: true }).click()
    await page.getByLabel(/private destination address/i).fill(`0zk1sample-${sentinelPayment}`)

    // Malformed lock/refresh error carrying sentinel + timed auto-lock
    await page.evaluate(s => {
      const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook }).__PW_DEMO_RUNTIME__
      hook?.scheduleFault({
        command: 'get_wallet',
        kind: 'malformed',
        payload: { leaked: s },
      })
      hook?.advanceSeconds(45)
    }, sentinelWallet)

    // After auto-lock (and even if get_wallet fails), private UI must be masked with zero sentinels in DOM
    await expect(page.getByRole('button', { name: 'Payments', exact: true })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Contacts', exact: true })).toBeDisabled()

    // 6. Comprehensive persistence, diagnostics, telemetry, console, and error scan
    const dump = await page.evaluate(async () => {
      const localEntries = Object.keys(window.localStorage).map(k => [
        k,
        window.localStorage.getItem(k),
      ])
      const sessionEntries = Object.keys(window.sessionStorage).map(k => [
        k,
        window.sessionStorage.getItem(k),
      ])
      const cookies = document.cookie
      const indexedDbNames =
        typeof indexedDB.databases === 'function' ? await indexedDB.databases() : []
      const cacheKeys = typeof caches !== 'undefined' ? await caches.keys() : []
      const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook }).__PW_DEMO_RUNTIME__
      const telemetry = hook?.getRecordedTelemetry() ?? { refreshEvents: [], progressFrames: [] }
      return JSON.stringify({
        localEntries,
        sessionEntries,
        cookies,
        indexedDbNames,
        cacheKeys,
        telemetry,
        bodyText: document.body.innerText,
        bodyHtml: document.body.innerHTML,
      })
    })

    for (const s of allSentinels) {
      expect(dump).not.toContain(s)
      expect(consoleMessages.join('\n')).not.toContain(s)
    }
    expect(pageErrors).toEqual([])

    // 7. Close page and verify context storage state & cookies contain zero sentinels or persisted wallet data
    await page.close()
    const storageState = await context.storageState()
    const serializedState = JSON.stringify(storageState)
    expect(storageState.cookies).toEqual([])
    for (const s of allSentinels) {
      expect(serializedState).not.toContain(s)
    }
  })
})
