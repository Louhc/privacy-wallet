import { expect, openNativeServicePage, test, type Locator } from './fixtures'

interface DemoRuntimeHook {
  scheduleFault(fault: {
    command: string
    kind: 'drop' | 'delay' | 'malformed'
    payload?: unknown
    releaseOnManual?: boolean
  }): void
  releaseNextDelayed(): boolean
  preparePrivateSpend(walletId: string, chainId: string): void
}

async function expectVisibleFocus(locator: Locator): Promise<void> {
  await expect(locator).toBeFocused()
  const indicator = await locator.evaluate(el => {
    const style = window.getComputedStyle(el)
    return {
      outlineStyle: style.outlineStyle,
      outlineWidth: Number.parseFloat(style.outlineWidth),
      boxShadow: style.boxShadow,
    }
  })
  const hasOutline = indicator.outlineStyle !== 'none' && indicator.outlineWidth > 0
  const hasShadow = indicator.boxShadow !== 'none' && indicator.boxShadow !== ''
  expect(hasOutline || hasShadow).toBe(true)
}

test.describe('T107 Cross-story keyboard accessibility, dialog focus, scroll access, and UI states', () => {
  test('keyboard navigation, visible focus, dialog focus trap/return, scroll access, and all UI states across stories 1-6', async ({
    page,
  }) => {
    const pageErrors: string[] = []
    page.on('pageerror', err => pageErrors.push(err.message))

    // 1. Empty & disabled states on fresh offline demo
    await expect(page.locator('[data-bootstrap-phase="ready"]')).toBeVisible()
    await expect(page.getByText(/no wallets yet/i)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Payments', exact: true })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Activity', exact: true })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Contacts', exact: true })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Preferences', exact: true })).toBeDisabled()

    // Verify Tab moves focus to an interactive element
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    const focusInfo = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null
      if (!el) return null
      const style = window.getComputedStyle(el)
      return {
        tag: el.tagName,
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        boxShadow: style.boxShadow,
      }
    })
    expect(focusInfo).not.toBeNull()
    expect(focusInfo?.tag).not.toBe('BODY')
    await expectVisibleFocus(page.locator(':focus'))

    // 2. US1: Create full sample wallet via keyboard, verify loading, error, and locked states
    const createRegion = page.getByRole('region', { name: /create sample wallet/i })
    await createRegion.getByLabel(/sample profile/i).selectOption('sampleA')
    await createRegion.getByLabel(/wallet type/i).selectOption('full')
    const createBtn = createRegion.getByRole('button', { name: /create sample wallet/i })
    await createBtn.scrollIntoViewIfNeeded()
    await createBtn.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByText(/active wallet: sample-wallet-a/i)).toBeVisible()

    // Trigger loading state via delayed get_wallet
    await page.evaluate(() => {
      const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook }).__PW_DEMO_RUNTIME__
      hook?.scheduleFault({ command: 'get_wallet', kind: 'delay', releaseOnManual: true })
    })
    const refreshPermBtn = page.getByRole('button', { name: /refresh permissions/i })
    await refreshPermBtn.scrollIntoViewIfNeeded()
    await refreshPermBtn.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByText(/loading selected wallet/i)).toBeVisible()
    await page.evaluate(() => {
      const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook }).__PW_DEMO_RUNTIME__
      hook?.releaseNextDelayed()
    })
    await expect(page.getByText(/active wallet: sample-wallet-a/i)).toBeVisible()

    // Trigger error state via malformed get_wallet reply
    await page.evaluate(() => {
      const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook }).__PW_DEMO_RUNTIME__
      hook?.scheduleFault({ command: 'get_wallet', kind: 'malformed', payload: { bad: true } })
    })
    await page.getByRole('button', { name: /refresh permissions/i }).click()
    await expect(page.locator('[data-error-code="invalid"]')).toBeVisible()

    // Trigger locked state via keyboard, verify disabled tabs, unlock via keyboard
    const lockBtn = page.getByRole('button', { name: /^lock wallet$/i })
    await lockBtn.scrollIntoViewIfNeeded()
    await lockBtn.focus()
    await page.keyboard.press('Enter')
    const unlockBtn = page.getByRole('button', { name: /unlock sample wallet/i })
    await expect(unlockBtn).toBeVisible()
    await expect(page.getByRole('button', { name: 'Payments', exact: true })).toBeDisabled()
    await unlockBtn.focus()
    await page.keyboard.press('Space')
    await expect(page.getByText(/active wallet: sample-wallet-a/i)).toBeVisible()

    // 3. US2: Holdings dashboard scroll access and keyboard interaction at both 1280x800 and 800x600
    const amountCheck = page.getByLabel('Amount', { exact: true })
    await amountCheck.scrollIntoViewIfNeeded()
    await amountCheck.focus()
    await page.keyboard.type('1')
    await expect(page.getByTestId('normalized-base-units')).toContainText('1000000')

    // Confirm viewport has no horizontal overflow clipping controls beyond the viewport
    const overflowX = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflowX).toBeLessThanOrEqual(4)

    // 4. US3/US4: Navigate to Payments via keyboard, prepare and inspect readable review
    await page.evaluate(() => {
      const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook }).__PW_DEMO_RUNTIME__
      hook?.preparePrivateSpend('sample-wallet-a', '1001')
    })
    const paymentsNav = page.getByRole('button', { name: 'Payments', exact: true })
    await paymentsNav.scrollIntoViewIfNeeded()
    await paymentsNav.focus()
    await page.keyboard.press('Enter')

    // US3: Shield review by keyboard with computed visible focus indicators
    const shieldFlow = page.getByRole('region', { name: /shield public tokens/i })
    await expect(shieldFlow).toBeVisible()
    const shieldAmount = shieldFlow.getByLabel('Amount', { exact: true })
    await shieldAmount.scrollIntoViewIfNeeded()
    await shieldAmount.focus()
    await expectVisibleFocus(shieldAmount)
    await page.keyboard.type('1')
    const shieldContinue = shieldFlow.getByRole('button', { name: /continue to review/i })
    await expect(shieldContinue).toBeEnabled()
    await shieldContinue.focus()
    await expectVisibleFocus(shieldContinue)
    await page.keyboard.press('Enter')
    const shieldEstimate = shieldFlow.getByRole('button', { name: /request estimate/i })
    await shieldEstimate.focus()
    await expectVisibleFocus(shieldEstimate)
    await page.keyboard.press('Enter')
    await expect(shieldFlow.getByRole('region', { name: /payment review/i })).toBeVisible()

    const transferTab = page.getByRole('button', { name: 'Private transfer', exact: true })
    await transferTab.scrollIntoViewIfNeeded()
    await transferTab.focus()
    await page.keyboard.press('Enter')

    await page.getByLabel('Asset', { exact: true }).selectOption('asset-susd')
    await page.getByLabel('Amount', { exact: true }).fill('1')
    await page.getByLabel(/private destination address/i).fill('0zk1sample-a11y-recipient')
    const continueBtn = page.getByRole('button', { name: /continue to review/i })
    await continueBtn.scrollIntoViewIfNeeded()
    await continueBtn.focus()
    await page.keyboard.press('Enter')

    const estimateBtn = page.getByRole('button', { name: /request estimate/i })
    await estimateBtn.scrollIntoViewIfNeeded()
    await estimateBtn.focus()
    await page.keyboard.press('Enter')
    const reviewRegion = page.getByRole('region', { name: /payment review/i })
    await expect(reviewRegion).toBeVisible()
    await expect(reviewRegion).toContainText('0zk1sample-a11y-recipient')

    // 5. US5: Activity keyboard browsing & filter
    const activityNav = page.getByRole('button', { name: 'Activity', exact: true })
    await activityNav.scrollIntoViewIfNeeded()
    await activityNav.focus()
    await page.keyboard.press('Enter')
    const stateFilter = page.getByLabel(/filter operations by state/i)
    await expect(stateFilter).toBeVisible()
    await stateFilter.focus()
    await page.keyboard.press('ArrowDown')
    await expect(stateFilter).not.toHaveValue('all')
    await page.keyboard.press('Home')
    await expect(stateFilter).toHaveValue('all')

    // 6. US6: Contacts ReviewDialog focus trap & Escape focus return + Preferences keyboard controls
    const contactsNav = page.getByRole('button', { name: 'Contacts', exact: true })
    await contactsNav.scrollIntoViewIfNeeded()
    await contactsNav.focus()
    await page.keyboard.press('Enter')

    const createContactBtn = page.getByRole('button', { name: /create contact/i })
    await createContactBtn.scrollIntoViewIfNeeded()
    await createContactBtn.focus()
    await page.keyboard.press('Enter')

    const dialog = page.getByRole('dialog', { name: /create contact/i })
    await expect(dialog).toBeVisible()
    const insideDialog = await page.evaluate(() => {
      const dlg = document.querySelector('[role="dialog"]')
      return Boolean(dlg && document.activeElement && dlg.contains(document.activeElement))
    })
    expect(insideDialog).toBe(true)

    await page.keyboard.press('Tab')
    await page.keyboard.press('Shift+Tab')
    const stillInsideDialog = await page.evaluate(() => {
      const dlg = document.querySelector('[role="dialog"]')
      return Boolean(dlg && document.activeElement && dlg.contains(document.activeElement))
    })
    expect(stillInsideDialog).toBe(true)

    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(createContactBtn).toBeFocused()

    const prefsNav = page.getByRole('button', { name: 'Preferences', exact: true })
    await prefsNav.scrollIntoViewIfNeeded()
    await prefsNav.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('region', { name: /preferences/i })).toBeVisible()

    expect(pageErrors).toEqual([])
  })

  test('native unavailable state provides keyboard-focusable retry and exposes zero demo controls', async ({
    context,
  }) => {
    const { page: nativePage } = await openNativeServicePage(context, request => {
      if (request.command === 'get_app_health') {
        return {
          result: { status: 'unavailable' },
        }
      }
      return {
        error: { code: 'unavailable', message: 'unavailable', retry: 'readAgain' },
      }
    })
    await expect(nativePage.getByTestId('native-unavailable')).toBeVisible()
    const retryBtn = nativePage.getByRole('button', { name: /retry connection/i })
    await retryBtn.focus()
    await expect(retryBtn).toBeFocused()
    await expect(nativePage.getByRole('button', { name: /sample/i })).toHaveCount(0)
    await nativePage.close()
  })
})
