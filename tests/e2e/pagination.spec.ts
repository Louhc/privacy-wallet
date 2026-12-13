import { expect, test } from './fixtures'

interface DemoRuntimeHook {
  createClient(): {
    createContact(
      args: {
        context: { walletId: string }
        contact: {
          label: string
          destinations: { kind: 'private'; applicability: 'universal'; value: string }[]
        }
      },
      options: { idempotencyKey: string },
    ): Promise<{ ok: boolean }>
  }
  setWalletPermissions(walletId: string, allowed: string[], emitRefresh?: boolean): void
  seedCompletedOperations(walletId: string, chainId: string, count: number): void
  recordTransaction(
    tx: {
      transactionId: string
      scope: { walletId: string; chainId: string }
      role: 'receive'
      source: 'scanned'
      state: 'confirmed'
      value: { chainId: string; assetId: string; units: string }
      revision: string
    },
    options?: { attachToOperation?: boolean; emitRefresh?: boolean },
  ): void
  invalidateCursors(): void
}

test.describe('T108 51-record pagination, duplicate/missing-item, stale-cursor, and wallet-switch isolation', () => {
  test('paginates 51 contacts, 51 operations, and 51 scanned transactions without duplicates, handles stale cursors, and isolates wallets', async ({
    page,
  }) => {
    const pageErrors: string[] = []
    page.on('pageerror', err => pageErrors.push(err.message))

    await expect(page.locator('[data-bootstrap-phase="ready"]')).toBeVisible()

    // Create Wallet A (full) and import Wallet B (view-only)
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

    // Grant Wallet B contacts permission so we can confirm Contacts isolation across wallets
    await page.evaluate(() => {
      const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook }).__PW_DEMO_RUNTIME__
      hook?.setWalletPermissions('sample-wallet-b', ['view', 'sync', 'contacts'], true)
    })

    // Seed 51 contacts, 51 operations, and 51 scanned transactions in Wallet A, plus 1 distinct record each in Wallet B
    await page.evaluate(async () => {
      const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook }).__PW_DEMO_RUNTIME__
      if (!hook) throw new Error('Demo runtime unavailable')
      const client = hook.createClient()

      for (let i = 1; i <= 51; i++) {
        const tag = String(i).padStart(2, '0')
        const res = await client.createContact(
          {
            context: { walletId: 'sample-wallet-a' },
            contact: {
              label: `Alpha Contact ${tag}`,
              destinations: [
                {
                  kind: 'private',
                  applicability: 'universal',
                  value: `0zk1sample-contact-a-${tag}`,
                },
              ],
            },
          },
          { idempotencyKey: `idem-page-contact-a-${tag}` },
        )
        if (!res.ok) throw new Error(`Failed seeding contact ${tag}`)
      }

      const bRes = await client.createContact(
        {
          context: { walletId: 'sample-wallet-b' },
          contact: {
            label: 'Beta Isolated Contact',
            destinations: [
              {
                kind: 'private',
                applicability: 'universal',
                value: '0zk1sample-contact-b-01',
              },
            ],
          },
        },
        { idempotencyKey: 'idem-page-contact-b-01' },
      )
      if (!bRes.ok) throw new Error('Failed seeding Wallet B contact')

      hook.seedCompletedOperations('sample-wallet-a', '1001', 51)
      hook.seedCompletedOperations('sample-wallet-b', '1001', 1)

      for (let i = 1; i <= 51; i++) {
        const tag = String(i).padStart(2, '0')
        hook.recordTransaction(
          {
            transactionId: `tx-scan-a-${tag}`,
            scope: { walletId: 'sample-wallet-a', chainId: '1001' },
            role: 'receive',
            source: 'scanned',
            state: 'confirmed',
            value: { chainId: '1001', assetId: 'asset-susd', units: String(100_000 + i) },
            revision: '1',
          },
          { attachToOperation: false, emitRefresh: false },
        )
      }
      hook.recordTransaction(
        {
          transactionId: 'tx-scan-b-only',
          scope: { walletId: 'sample-wallet-b', chainId: '1001' },
          role: 'receive',
          source: 'scanned',
          state: 'confirmed',
          value: { chainId: '1001', assetId: 'asset-susd', units: '555000' },
          revision: '1',
        },
        { attachToOperation: false, emitRefresh: true },
      )
    })

    // Switch to Wallet A and verify 51-record Contact pagination (20 -> 40 -> 51)
    await page.getByRole('button', { name: /sample-wallet-a/i }).click()
    await expect(page.getByText(/active wallet: sample-wallet-a/i)).toBeVisible()

    await page.getByRole('button', { name: 'Contacts', exact: true }).click()
    const contactItems = page.locator('ul[aria-label="Saved contacts"] > li')
    await expect(contactItems).toHaveCount(20)
    await expect(page.getByRole('button', { name: /load more contacts/i })).toBeVisible()

    await page.getByRole('button', { name: /load more contacts/i }).click()
    await expect(contactItems).toHaveCount(40)

    await page.getByRole('button', { name: /load more contacts/i }).click()
    await expect(contactItems).toHaveCount(51)
    await expect(page.getByRole('button', { name: /load more contacts/i })).toHaveCount(0)

    // Verify zero duplicates and zero missing contacts across all 51 labels
    const contactLabels = await contactItems.locator('strong').allInnerTexts()
    expect(new Set(contactLabels).size).toBe(51)
    for (let i = 1; i <= 51; i++) {
      expect(contactLabels).toContain(`Alpha Contact ${String(i).padStart(2, '0')}`)
    }
    expect(contactLabels).not.toContain('Beta Isolated Contact')

    // Stale cursor check on Contacts: refresh to page 1, invalidate cursors, click Load more -> error alert, then Refresh recovers
    await page.getByRole('button', { name: /refresh contacts/i }).click()
    await expect(contactItems).toHaveCount(20)
    await page.evaluate(() => {
      const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook }).__PW_DEMO_RUNTIME__
      hook?.invalidateCursors()
    })
    await page.getByRole('button', { name: /load more contacts/i }).click()
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(page.getByRole('button', { name: /load more contacts/i })).toHaveCount(0)
    await page.getByRole('button', { name: /refresh contacts/i }).click()
    await expect(contactItems).toHaveCount(20)
    await expect(page.getByRole('button', { name: /load more contacts/i })).toBeVisible()

    // Verify 51-record Operations and 51-record Scanned Transactions pagination (50 -> 51)
    await page.getByRole('button', { name: 'Activity', exact: true }).click()
    const opRows = page.locator('section[aria-label="Operations"] ul.pw-list > li')
    const txRows = page.locator(
      'section[aria-label="Scanned receipts and independent transactions"] ul.pw-list > li',
    )

    await expect(opRows).toHaveCount(50)
    await expect(page.getByRole('button', { name: /load more operations/i })).toBeVisible()
    await expect(txRows).toHaveCount(50)
    await expect(page.getByRole('button', { name: /load more transactions/i })).toBeVisible()

    await page.getByRole('button', { name: /load more operations/i }).click()
    await expect(opRows).toHaveCount(51)
    await expect(page.getByRole('button', { name: /load more operations/i })).toHaveCount(0)

    const opStateIds = await opRows
      .locator('[data-testid^="op-state-"]')
      .evaluateAll(nodes => nodes.map(n => n.getAttribute('data-testid')))
    expect(new Set(opStateIds).size).toBe(51)

    await page.getByRole('button', { name: /load more transactions/i }).click()
    await expect(txRows).toHaveCount(51)
    await expect(page.getByRole('button', { name: /load more transactions/i })).toHaveCount(0)

    const txTexts = await txRows.allInnerTexts()
    expect(new Set(txTexts).size).toBe(51)
    expect(txTexts.join('\n')).toContain('tx-scan-a-01')
    expect(txTexts.join('\n')).toContain('tx-scan-a-51')
    expect(txTexts.join('\n')).not.toContain('tx-scan-b-only')

    // Stale cursor check on Operations & Transactions
    await page.getByRole('button', { name: /refresh activity/i }).click()
    await expect(opRows).toHaveCount(50)
    await page.evaluate(() => {
      const hook = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook }).__PW_DEMO_RUNTIME__
      hook?.invalidateCursors()
    })
    await page.getByRole('button', { name: /load more operations/i }).click()
    await expect(page.locator('section[aria-label="Operations"] [role="alert"]')).toBeVisible()
    await page.getByRole('button', { name: /refresh activity/i }).click()
    await expect(opRows).toHaveCount(50)
    await expect(page.getByRole('button', { name: /load more operations/i })).toBeVisible()

    // Wallet-switch isolation across Contacts, Operations, and Transactions
    await page.getByRole('button', { name: 'Overview', exact: true }).click()
    await page.getByRole('button', { name: /sample-wallet-b/i }).click()
    await expect(page.getByText(/active wallet: sample-wallet-b/i)).toBeVisible()

    await page.getByRole('button', { name: 'Contacts', exact: true }).click()
    await expect(contactItems).toHaveCount(1)
    await expect(page.getByText('Beta Isolated Contact')).toBeVisible()
    await expect(page.locator('body')).not.toContainText('Alpha Contact')

    await page.getByRole('button', { name: 'Activity', exact: true }).click()
    await expect(opRows).toHaveCount(1)
    await expect(txRows).toHaveCount(1)
    await expect(page.getByText('tx-scan-b-only')).toBeVisible()
    await expect(page.locator('body')).not.toContainText('tx-scan-a-')

    expect(pageErrors).toEqual([])
  })
})
