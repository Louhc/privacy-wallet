import { expect, test } from './fixtures'

test.describe('User Story 2 - Know what can be spent (T045)', () => {
  test('displays both asset precisions, 10 tracked vs 6 spendable, readiness failures/recovery, and keyboard-readable holdings', async ({
    page,
  }) => {
    expect(await page.evaluate(() => navigator.onLine)).toBe(false)
    await expect(page.locator('[data-bootstrap-phase="ready"]')).toBeVisible()
    await expect(page.locator('[data-demo-banner="true"]')).toBeVisible()

    // Create full sample wallet via keyboard
    const createRegion = page.getByRole('region', { name: /create sample wallet/i })
    await createRegion.getByLabel(/sample profile/i).selectOption('sampleA')
    await createRegion.getByLabel(/wallet type/i).selectOption('full')
    await createRegion.getByRole('button', { name: /create sample wallet/i }).focus()
    await page.keyboard.press('Enter')

    // Inspect holdings dashboard with both 6-decimal (SUSD) and 18-decimal (SETH) assets
    const holdingsRegion = page.getByRole('region', { name: /holdings/i })
    await expect(holdingsRegion).toBeVisible()

    const susdRow = holdingsRegion.getByTestId('private-asset-asset-susd')
    await expect(susdRow.getByTestId('tracked-balance')).toContainText('10')
    await expect(susdRow.getByTestId('spendable-balance')).toContainText('6')

    const sethRow = holdingsRegion.getByTestId('private-asset-asset-seth')
    await expect(sethRow.getByTestId('spendable-balance')).toContainText('1.000000000000000001')

    // Public holdings show 9007199254740993 base units (0.009007199254740993 SETH) and separate gas
    const publicRegion = holdingsRegion.getByTestId('public-holdings')
    await expect(publicRegion).toContainText('0.009007199254740993')
    await expect(publicRegion.getByTestId('gas-balance')).toBeVisible()

    // Verify readiness failure states and keyboard recovery
    const readinessRegion = page.getByRole('region', { name: /readiness/i })
    await expect(readinessRegion).toBeVisible()
    const syncButton = readinessRegion.getByRole('button', { name: /start sync|retry sync/i })
    await syncButton.focus()
    await page.keyboard.press('Enter')

    const prepareButton = readinessRegion.getByRole('button', { name: /prepare resources/i })
    await prepareButton.focus()
    await page.keyboard.press('Enter')

    // Amount gate rejects overspend (7 > 6 spendable) and excess fractional digits (0.0000001 for 6 dec)
    const gateRegion = page.getByRole('region', { name: /amount readiness check/i })
    const amountInput = gateRegion.getByLabel(/amount/i)
    await amountInput.fill('7')
    await expect(gateRegion.getByTestId('readiness-gate-status')).toHaveAttribute(
      'data-blocked',
      'true',
    )

    await amountInput.fill('0.0000001')
    await expect(gateRegion.getByTestId('readiness-gate-status')).toHaveAttribute(
      'data-blocked',
      'true',
    )

    // Smallest unit (0.000001) survives input validation intact
    await amountInput.fill('0.000001')
    await expect(gateRegion.getByTestId('normalized-base-units')).toHaveText('1')
  })
})
