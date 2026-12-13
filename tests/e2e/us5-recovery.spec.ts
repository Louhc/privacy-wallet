import { expect, test } from './fixtures'

type PageLike = Parameters<Parameters<typeof test>[2]>[0]['page']

interface OperationSummary {
  readonly operationId: string
  readonly kind: string
  readonly state: string
}

interface DemoRuntimeHook {
  advanceSeconds(seconds: number): void
  scheduleFault(fault: unknown): void
  releaseNextDelayed(): boolean
  setPrivateBalances(record: unknown): void
  preparePrivateSpend(walletId: string, chainId: string): void
  completeArtifactPreparation(walletId: string, chainId: string): number
  setProvingProgressSteps(operationId: string, steps: unknown[]): void
  completeProving(operationId: string): unknown
  recordTransaction(tx: unknown, options?: { attachToOperation?: boolean; emitRefresh?: boolean }): unknown
  reverseTransaction(transactionId: string, options?: { emitRefresh?: boolean }): unknown
  recordPendingRequest(record: unknown, options?: { emitRefresh?: boolean }): unknown
  resolvePendingRequest(recoveryRef: string, patch: unknown, options?: { emitRefresh?: boolean }): unknown
  remountFreshUi(): void
  listOperationSummaries(): OperationSummary[]
  reset(): void
}

async function run<T>(page: PageLike, body: string, arg?: unknown): Promise<T> {
  return page.evaluate(
    ({ source, value }) => {
      const runtime = (window as unknown as { __PW_DEMO_RUNTIME__?: DemoRuntimeHook })
        .__PW_DEMO_RUNTIME__
      if (!runtime) throw new Error('Demo runtime hook missing')
      const invoke = new Function('runtime', 'value', `return (${source})(runtime, value)`) as (
        runtime: DemoRuntimeHook,
        value: unknown,
      ) => unknown
      return invoke(runtime, value)
    },
    { source: body, value: arg ?? null },
  ) as Promise<T>
}

const walletId = 'sample-wallet-a'
const chainId = '1001'
const susd = 'asset-susd'
const seth = 'asset-seth'

function fundedPrivateBalances(susdUnits = '10000000', sethUnits = '1000000000000000') {
  return {
    walletId,
    chainId,
    eligibilityStatus: 'ready',
    assets: [
      {
        assetId: susd,
        spendable: susdUnits,
        incoming: '0',
        pendingDeposit: '0',
        reserved: '0',
        ineligible: '0',
        inputs: [{ inputId: 'fictitious-susd-input', units: susdUnits }],
        eligibility: [],
      },
      {
        assetId: seth,
        spendable: sethUnits,
        incoming: '0',
        pendingDeposit: '0',
        reserved: '0',
        ineligible: '0',
        inputs: [{ inputId: 'fictitious-seth-input', units: sethUnits }],
        eligibility: [],
      },
    ],
    reservations: [],
    revision: 1,
  }
}

async function createAndPrepareFullWallet(page: PageLike): Promise<void> {
  await run<void>(page, '(runtime) => runtime.reset()')
  const create = page.getByRole('region', { name: /create sample wallet/i })
  await create.getByLabel(/sample profile/i).selectOption('sampleA')
  await create.getByLabel(/wallet type/i).selectOption('full')
  await create.getByRole('button', { name: /create sample wallet/i }).click()
  await expect(page.getByText('sample-priv-addr-a', { exact: true })).toBeVisible()
  await run<void>(
    page,
    '(runtime, value) => runtime.setPrivateBalances(value)',
    fundedPrivateBalances(),
  )
  await run<void>(
    page,
    '(runtime, value) => runtime.preparePrivateSpend(value.walletId, value.chainId)',
    { walletId, chainId },
  )
}

async function prepareTransferQuote(page: PageLike) {
  await page.getByRole('button', { name: 'Payments' }).click()
  await page.getByRole('button', { name: 'Private transfer', exact: true }).click()
  const flow = page.getByRole('region', { name: /send private transfer/i })
  await expect(flow).toBeVisible()
  const form = flow.getByRole('region', { name: /private transfer details/i })
  await form.getByLabel('Asset', { exact: true }).selectOption(susd)
  await form.getByLabel('Amount', { exact: true }).fill('3')
  await form.getByLabel(/private destination address/i).fill('0zk1sample-universal-recipient')
  await form.getByRole('button', { name: /continue to review/i }).click()
  await flow.getByRole('button', { name: /request estimate/i }).click()
  const review = flow.getByRole('region', { name: /payment review/i })
  await expect(review).toBeVisible()
  const prepare = flow.getByRole('button', { name: /prepare payment resources/i })
  if (await prepare.count()) {
    await prepare.click()
    await expect
      .poll(() =>
        run<number>(
          page,
          '(runtime, value) => runtime.completeArtifactPreparation(value.walletId, value.chainId)',
          { walletId, chainId },
        ),
      )
      .toBeGreaterThan(0)
    await flow.getByRole('button', { name: /refresh payment prerequisites/i }).click()
    await expect(prepare).toHaveCount(0)
  }
  await review.getByLabel(/i consent to this exact quote/i).check()
  return flow
}

test.describe('User Story 5 - Recover an interrupted operation (T091 demo)', () => {
  test('suppresses repeated clicks, reconciles lost creation replies through delayed lookup, and avoids duplicates', async ({
    page,
  }) => {
    expect(await page.evaluate(() => navigator.onLine)).toBe(false)
    await createAndPrepareFullWallet(page)

    const flow = await prepareTransferQuote(page)
    const confirmBtn = flow.getByRole('button', { name: /confirm and create operation/i })

    // 1. Repeated clicks during delayed create_operation produce exactly one operation
    await run<void>(page, '(runtime) => runtime.scheduleFault({ command: "create_operation", kind: "delay", releaseOnManual: true })')
    await confirmBtn.click()
    await expect(confirmBtn).toBeDisabled()
    await confirmBtn.click({ force: true })
    await run<boolean>(page, '(runtime) => runtime.releaseNextDelayed()')
    await expect(flow.getByTestId('operation-state')).toHaveText('created')
    const afterFirst = (await run<OperationSummary[]>(page, '(runtime) => runtime.listOperationSummaries()')).filter(
      item => item.kind === 'transfer',
    )
    expect(afterFirst).toHaveLength(1)

    // 2. Lost creation reply + delayed creationKey lookup keeps conflicting actions blocked until reconciled
    await createAndPrepareFullWallet(page)
    const flow2 = await prepareTransferQuote(page)
    await run<void>(
      page,
      '(runtime) => runtime.scheduleFault({ command: "create_operation", kind: "drop", afterAccept: true })',
    )
    await flow2.getByRole('button', { name: /confirm and create operation/i }).click()
    await expect(flow2.getByTestId('payment-flow-error')).toBeVisible()
    await expect(flow2.getByRole('button', { name: /request estimate/i })).toBeDisabled()

    await run<void>(
      page,
      '(runtime) => runtime.scheduleFault({ command: "list_operations", kind: "delay", releaseOnManual: true })',
    )
    const reconcileBtn = flow2.getByRole('button', { name: /reconcile operation/i })
    await expect(reconcileBtn).toBeEnabled()
    await reconcileBtn.click()
    // While lookup is delayed, estimate remains disabled
    await expect(flow2.getByRole('button', { name: /request estimate/i })).toBeDisabled()
    await run<boolean>(page, '(runtime) => runtime.releaseNextDelayed()')

    await expect(flow2.getByTestId('operation-state')).toHaveText('created')
    const afterLost = (await run<OperationSummary[]>(page, '(runtime) => runtime.listOperationSummaries()')).filter(
      item => item.kind === 'transfer',
    )
    expect(afterLost).toHaveLength(1)
  })

  test('supports detached proof observation, cancellation race handling, and confirmed stop reservation release', async ({
    page,
  }) => {
    await createAndPrepareFullWallet(page)
    const flow = await prepareTransferQuote(page)
    await flow.getByRole('button', { name: /confirm and create operation/i }).click()
    await expect(flow.getByTestId('operation-state')).toHaveText('created')

    const execution = flow.getByRole('region', { name: /operation execution/i })
    await execution.getByRole('button', { name: /private spending/i }).click()
    await flow.getByRole('button', { name: /start proof generation/i }).click()
    await expect(flow.getByTestId('operation-state')).toHaveText('proving')

    // Dismiss proof progress with keyboard Escape, navigate away to Activity and return
    const proof = flow.getByRole('region', { name: /proof progress/i })
    await expect(proof).toBeVisible()
    await proof.focus()
    await page.keyboard.press('Escape')
    await expect(proof).toHaveCount(0)

    await page.getByRole('button', { name: 'Activity' }).click()
    const activity = page.getByTestId('wallet-activity')
    await expect(activity).toBeVisible()
    const transferOps = (await run<OperationSummary[]>(page, '(runtime) => runtime.listOperationSummaries()')).filter(
      item => item.kind === 'transfer',
    )
    const opId = transferOps[0]!.operationId
    await activity.getByRole('button', { name: new RegExp(opId) }).click()
    const details = activity.getByRole('region', { name: /operation details/i })
    await expect(details.getByTestId('operation-state')).toHaveText('proving')

    // Confirmed stop without broadcast cancels proving operation and releases hold
    await details.getByRole('button', { name: /cancel operation/i }).click()
    await expect(details.getByTestId('operation-state')).toHaveText('cancelled')

    // Navigate to Overview and confirm released spendable balance is refreshed
    await page.getByRole('button', { name: 'Overview' }).click()
    await expect(page.getByTestId('spendable-balance').filter({ hasText: '10 SUSD' })).toBeVisible()

    // Race cancellation against delayed submission on a ready operation
    const flow2 = await prepareTransferQuote(page)
    await flow2.getByRole('button', { name: /confirm and create operation/i }).click()
    const ops2 = (await run<OperationSummary[]>(page, '(runtime) => runtime.listOperationSummaries()')).filter(
      item => item.kind === 'transfer' && item.state === 'created',
    )
    const readyOpId = ops2[0]!.operationId
    await flow2.getByRole('region', { name: /operation execution/i }).getByRole('button', { name: /private spending/i }).click()
    await flow2.getByRole('button', { name: /start proof generation/i }).click()
    await run<unknown>(page, '(runtime, id) => runtime.completeProving(id)', readyOpId)
    await flow2.getByRole('button', { name: /reconcile operation/i }).click()
    await expect(flow2.getByTestId('operation-state')).toHaveText('ready')

    await run<void>(page, '(runtime) => runtime.scheduleFault({ command: "submit_operation", kind: "delay", releaseOnManual: true })')
    await flow2.getByRole('region', { name: /operation execution/i }).getByRole('button', { name: /submit operation/i }).click()
    await expect(flow2.getByRole('button', { name: /cancel operation/i })).toBeDisabled()
    await run<boolean>(page, '(runtime) => runtime.releaseNextDelayed()')
    await expect(flow2.getByTestId('operation-state')).toHaveText('pending')
  })

  test('rediscovers pre-ID holds in a fresh unpersisted UI without saved keys and reflects scanned receipt reversal', async ({
    page,
  }) => {
    await createAndPrepareFullWallet(page)

    // Inject a pre-ID unresolved pending request with holds and an independent scanned receipt + change
    await run<void>(
      page,
      `(runtime, arg) => {
        runtime.recordPendingRequest({
          recoveryRef: 'rec-demo-preid-1',
          category: 'write',
          command: 'create_operation',
          state: 'unresolved',
          blockedScope: {
            kind: 'network',
            scope: { walletId: arg.walletId, chainId: arg.chainId },
            reserved: [{ chainId: arg.chainId, assetId: arg.susd, units: '2000000' }],
          },
          nextAction: 'reconcile',
          updatedAt: '2026-12-13T11:00:00Z',
          revision: '1',
        }, { applyHolds: true, emitRefresh: false })
        runtime.recordTransaction({
          transactionId: 'tx-demo-scanned-recv-1',
          attributionId: 'attr-demo-scanned-recv-1',
          scope: { walletId: arg.walletId, chainId: arg.chainId },
          role: 'receive',
          source: 'scanned',
          value: { chainId: arg.chainId, assetId: arg.susd, units: '4000000' },
          state: 'confirmed',
          updatedAt: '2026-12-13T11:01:00Z',
          revision: '1',
        }, { attachToOperation: false, emitRefresh: false })
        runtime.recordTransaction({
          transactionId: 'tx-demo-scanned-chg-1',
          scope: { walletId: arg.walletId, chainId: arg.chainId },
          role: 'change',
          source: 'scanned',
          value: { chainId: arg.chainId, assetId: arg.susd, units: '1500000' },
          change: { chainId: arg.chainId, assetId: arg.susd, units: '1500000' },
          state: 'confirmed',
          updatedAt: '2026-12-13T11:02:00Z',
          revision: '1',
        }, { attachToOperation: false, emitRefresh: false })
      }`,
      { walletId, chainId, susd },
    )

    // Discard all UI state and client keys without persisting the demo
    await run<void>(page, '(runtime) => runtime.remountFreshUi()')
    const storageSizes = await page.evaluate(() => ({
      local: window.localStorage.length,
      session: window.sessionStorage.length,
    }))
    expect(storageSizes).toEqual({ local: 0, session: 0 })

    // Re-select wallet in the fresh UI: pre-ID hold must be rediscovered and block conflicting payments
    await page.getByRole('button', { name: new RegExp(walletId) }).click()
    await expect(page.getByRole('heading', { name: `Active wallet: ${walletId}` })).toBeVisible()

    // Payments must block estimation while pre-ID request is unresolved
    await page.getByRole('button', { name: 'Payments' }).click()
    await page.getByRole('button', { name: 'Private transfer', exact: true }).click()
    const flow = page.getByRole('region', { name: /send private transfer/i })
    await expect(flow.getByRole('button', { name: /request estimate/i })).toBeDisabled()

    // Open Activity: see pre-ID pending request, independent scanned receipt, and change (not income)
    await page.getByRole('button', { name: 'Activity' }).click()
    const activity = page.getByTestId('wallet-activity')
    await expect(activity.getByText(/rec-demo-preid-1/i)).toBeVisible()
    await expect(activity.getByRole('button', { name: /tx-demo-scanned-recv-1/i })).toBeVisible()
    await expect(activity.getByRole('button', { name: /tx-demo-scanned-chg-1/i })).toContainText(/not income/i)

    // Reverse the scanned receipt and verify both Activity and Overview balances update
    await run<void>(
      page,
      '(runtime) => runtime.reverseTransaction("tx-demo-scanned-recv-1", { emitRefresh: true })',
    )
    await activity.getByRole('button', { name: /tx-demo-scanned-recv-1/i }).click()
    const details = activity.getByRole('region', { name: /transaction details|operation details/i })
    await expect(details.getByTestId('transaction-state')).toHaveText('reversed')
    await expect(details.getByText(/no local operation/i)).toBeVisible()

    // Resolve pre-ID pending request cleanly to notAccepted (without push refresh) and reconcile explicitly
    await run<void>(
      page,
      '(runtime) => runtime.resolvePendingRequest("rec-demo-preid-1", { state: "notAccepted", nextAction: "newReview", clearBlockedHolds: true }, { emitRefresh: false })',
    )
    await activity.getByRole('button', { name: /reconcile pending request/i }).click()
    await expect(activity.getByRole('region', { name: /pending recovery requests/i })).toHaveCount(0)
    await expect(activity.getByTestId('activity-reconcile-status')).toContainText(/definitively rejected/i)

    await page.getByRole('button', { name: 'Overview' }).click()
    // Initial 10 SUSD + 4 SUSD receipt - 4 SUSD reversal = 10 SUSD spendable (1.5 SUSD change was never counted as income)
    await expect(page.getByTestId('spendable-balance').filter({ hasText: '10 SUSD' })).toBeVisible()
  })
})
