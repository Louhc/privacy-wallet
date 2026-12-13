import { expect, test } from './fixtures'

type PageLike = Parameters<Parameters<typeof test>[2]>[0]['page']
type PaymentKind = 'transfer' | 'unshield'
type PaymentMethod = 'broadcaster' | 'selfRelay'

interface OperationSummary {
  readonly operationId: string
  readonly kind: string
  readonly state: string
}

interface DemoRuntimeHook {
  advanceSeconds(seconds: number): void
  setWalletPermissions(walletId: string, allowed: string[], emitRefresh?: boolean): void
  setNextAuthorizationOutcome(outcome: 'declined'): void
  setPrivateBalances(record: unknown): void
  setPublicAccount(walletId: string, chainId: string, account: unknown): void
  preparePrivateSpend(walletId: string, chainId: string): void
  completeArtifactPreparation(walletId: string, chainId: string): number
  setNetworkMethods(chainId: string, methods: PaymentMethod[]): void
  setNetworkStatusChain(chainId: string, reportedChainId: string): void
  rotateBroadcasterFee(chainId: string, assetId: string, units: string): void
  setProvingProgressSteps(operationId: string, steps: unknown[]): void
  completeProving(operationId: string): unknown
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

async function createFullWallet(page: PageLike): Promise<void> {
  const create = page.getByRole('region', { name: /create sample wallet/i })
  await create.getByLabel(/sample profile/i).selectOption('sampleA')
  await create.getByLabel(/wallet type/i).selectOption('full')
  await create.getByRole('button', { name: /create sample wallet/i }).click()
  await expect(page.getByText('sample-priv-addr-a', { exact: true })).toBeVisible()
}

async function prepareFundedWallet(page: PageLike): Promise<void> {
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

async function resetFundedWallet(page: PageLike): Promise<void> {
  await run<void>(page, '(runtime) => runtime.reset()')
  await createFullWallet(page)
  await prepareFundedWallet(page)
}

async function openPayment(page: PageLike, kind: PaymentKind) {
  await page.getByRole('button', { name: 'Payments' }).click()
  await page.getByRole('button', {
    name: kind === 'transfer' ? 'Private transfer' : 'Public withdrawal',
    exact: true,
  }).click()
  const flow = page.getByRole('region', {
    name: kind === 'transfer' ? /send private transfer/i : /withdraw to public address/i,
  })
  await expect(flow).toBeVisible()
  return flow
}

async function latestOperationId(page: PageLike, kind: PaymentKind): Promise<string> {
  const summaries = await run<OperationSummary[]>(page, '(runtime) => runtime.listOperationSummaries()')
  const matches = summaries.filter(item => item.kind === kind)
  if (matches.length === 0) throw new Error('Expected a private payment operation')
  return matches[matches.length - 1]!.operationId
}

async function requestReview(page: PageLike, flow: ReturnType<typeof openPayment> extends Promise<infer T> ? T : never, kind: PaymentKind) {
  const form = flow.getByRole('region', {
    name: kind === 'transfer' ? /private transfer details/i : /public withdrawal details/i,
  })
  await form.getByLabel('Asset', { exact: true }).selectOption(susd)
  await form.getByLabel('Amount', { exact: true }).fill('3')
  await form.getByLabel(
    kind === 'transfer' ? /private destination address/i : /public destination address/i,
  ).fill(kind === 'transfer' ? '0zk1sample-universal-recipient' : 'sample-pub-addr-recipient')
  await expect(form.getByRole('button', { name: /continue to review/i })).toBeEnabled()
  await form.getByRole('button', { name: /continue to review/i }).click()
  await flow.getByRole('button', { name: /request estimate/i }).click()
  const review = flow.getByRole('region', { name: /payment review/i })
  await expect(review).toBeVisible()
  const prepare = flow.getByRole('button', { name: /prepare payment resources/i })
  if (await prepare.count()) {
    await prepare.click()
    await expect.poll(() => run<number>(
      page,
      '(runtime, value) => runtime.completeArtifactPreparation(value.walletId, value.chainId)',
      { walletId, chainId },
    )).toBeGreaterThan(0)
    await flow.getByRole('button', { name: /refresh payment prerequisites/i }).click()
    await expect(prepare).toHaveCount(0)
  }
  return review
}

async function createFromReview(
  flow: Awaited<ReturnType<typeof openPayment>>,
  review: Awaited<ReturnType<typeof requestReview>>,
) {
  await review.getByLabel(/i consent to this exact quote/i).check()
  await flow.getByRole('button', { name: /confirm and create operation/i }).click()
  const status = flow.getByRole('region', { name: /operation status/i })
  await expect(status).toBeVisible()
  await expect(status.getByTestId('operation-state')).toHaveText('created')
  return status
}

async function authorizeAndProve(flow: Awaited<ReturnType<typeof openPayment>>) {
  const execution = flow.getByRole('region', { name: /operation execution/i })
  await execution.getByRole('button', { name: /private spending/i }).click()
  await expect(flow.getByRole('button', { name: /start proof generation/i })).toBeEnabled()
  await flow.getByRole('button', { name: /start proof generation/i }).click()
  await expect(flow.getByTestId('operation-state')).toHaveText('proving')
}

test.describe('User Story 4 - Send privately or withdraw publicly (T083)', () => {
  test('runs both payment flows with both submission methods, actual proof stages, and separate signing offline', async ({ page }) => {
    expect(await page.evaluate(() => navigator.onLine)).toBe(false)
    await expect(page.locator('[data-bootstrap-phase="ready"]')).toBeVisible()
    await expect(page.locator('[data-demo-banner="true"]')).toBeVisible()

    for (const [kind, method] of [
      ['transfer', 'broadcaster'],
      ['transfer', 'selfRelay'],
      ['unshield', 'broadcaster'],
      ['unshield', 'selfRelay'],
    ] as const) {
      await resetFundedWallet(page)
      if (kind === 'transfer' && method === 'broadcaster') {
        await run<void>(
          page,
          '(runtime, value) => runtime.setPublicAccount(value.walletId, value.chainId, { kind: "absent" })',
          { walletId, chainId },
        )
      }
      const flow = await openPayment(page, kind)
      const form = flow.getByRole('region', {
        name: kind === 'transfer' ? /private transfer details/i : /public withdrawal details/i,
      })
      await form.getByLabel('Submission method', { exact: true }).selectOption(method)
      if (method === 'broadcaster') {
        await form.getByLabel(/broadcaster fee token/i).selectOption(seth)
      }
      const review = await requestReview(page, flow, kind)
      await expect(review.getByTestId('payment-net')).toContainText('3 SUSD')
      await expect(review.getByTestId('payment-submission-actor')).toContainText(
        method === 'broadcaster' ? /broadcaster/i : /self-relay/i,
      )
      await expect(review.getByTestId('payment-privacy-risk')).toContainText(/does not guarantee anonymity/i)
      if (method === 'broadcaster') {
        await expect(review.getByTestId('payment-broadcaster')).toContainText('SETH')
        await expect(review.getByTestId('payment-debits')).toContainText('0.0005 SETH')
      } else {
        await expect(review.getByTestId('payment-privacy-risk')).toContainText(/sample-acct-a/i)
      }

      const status = await createFromReview(flow, review)
      const operationId = await latestOperationId(page, kind)
      await run<void>(
        page,
        '(runtime, value) => runtime.setProvingProgressSteps(value.operationId, [{ stage: "proving", sequence: "1", percent: 25 }, { stage: "verifying", sequence: "2", percent: 80 }])',
        { operationId },
      )
      await authorizeAndProve(flow)
      await expect(status.getByTestId('operation-reserved')).toContainText('10 SUSD')
      await expect(status.getByTestId('operation-expected-change')).toContainText('7 SUSD')
      const proof = flow.getByRole('region', { name: /proof progress/i })
      await expect(proof).toContainText(/verifying|proving/i)
      await proof.focus()
      await page.keyboard.press('Escape')
      await expect(proof).toHaveCount(0)
      await expect(flow.getByRole('button', { name: /show proof progress/i })).toBeVisible()

      await run<void>(
        page,
        '(runtime, value) => runtime.completeProving(value)',
        operationId,
      )
      await flow.getByRole('button', { name: /reconcile operation/i }).click()
      const execution = flow.getByRole('region', { name: /operation execution/i })
      if (method === 'selfRelay') {
        await expect(status.getByTestId('operation-state')).toHaveText('awaitingAuthorization')
        await expect(execution.getByRole('button', { name: /submit operation/i })).toBeDisabled()
        await execution.getByRole('button', { name: /public signing/i }).click()
      }
      await expect(status.getByTestId('operation-state')).toHaveText('ready')
      await execution.getByRole('button', { name: /submit operation/i }).click()
      await expect(status.getByTestId('operation-state')).toHaveText('pending')
      await expect(status.getByTestId(`${kind}-transaction-count`)).toHaveText('1')
    }
  })

  test('rejects wrong address type and network, unavailable method, insufficient funds or fee token, and missing permission', async ({ page }) => {
    await resetFundedWallet(page)
    const flow = await openPayment(page, 'transfer')
    const form = flow.getByRole('region', { name: /private transfer details/i })
    await form.getByLabel('Asset', { exact: true }).selectOption(susd)
    await form.getByLabel('Amount', { exact: true }).fill('3')
    await form.getByLabel(/private destination address/i).fill('sample-pub-addr-wrong-kind')
    await form.getByRole('button', { name: /continue to review/i }).click()
    await flow.getByRole('button', { name: /request estimate/i }).click()
    await expect(flow.getByTestId('payment-flow-error')).toContainText(/check|invalid|destination/i)
    await expect(flow.getByRole('region', { name: /payment review/i })).toHaveCount(0)
    expect((await run<OperationSummary[]>(page, '(runtime) => runtime.listOperationSummaries()')).filter(item => item.kind === 'transfer')).toHaveLength(0)

    await form.getByLabel(/private destination address/i).fill('0zk1sample-valid-recipient')
    await form.getByLabel('Amount', { exact: true }).fill('11')
    await expect(form.getByTestId('payment-form-status')).toContainText(/exceeds spendable private funds/i)
    await expect(form.getByRole('button', { name: /continue to review/i })).toBeDisabled()
    await form.getByLabel('Amount', { exact: true }).fill('3')
    await form.getByLabel(/broadcaster fee token/i).selectOption(seth)
    await run<void>(
      page,
      '(runtime, value) => runtime.setPrivateBalances(value)',
      fundedPrivateBalances('10000000', '0'),
    )
    await flow.getByRole('button', { name: /refresh payment prerequisites/i }).click()
    await expect(form.getByTestId('payment-form-status')).toContainText(/fee token/i)

    await prepareFundedWallet(page)
    await flow.getByRole('button', { name: /refresh payment prerequisites/i }).click()
    await run<void>(page, '(runtime) => runtime.setNetworkMethods("1001", ["selfRelay"])')
    await expect(form.getByTestId('submission-method-status')).toContainText(/not currently available|no silent fallback/i)
    await expect(form.getByLabel('Submission method', { exact: true })).toHaveValue('broadcaster')
    await expect(form.getByRole('button', { name: /continue to review/i })).toBeDisabled()

    await run<void>(page, '(runtime) => runtime.setNetworkMethods("1001", ["broadcaster", "selfRelay"])')
    await run<void>(
      page,
      '(runtime) => runtime.setWalletPermissions("sample-wallet-a", ["view", "shield", "prove", "authorize", "submit", "prepare"], true)',
    )
    await expect(page.getByRole('button', { name: 'Private transfer', exact: true })).toBeDisabled()
    await expect(page.getByRole('region', { name: /shield public tokens/i })).toBeVisible()

    await run<void>(page, '(runtime) => runtime.setNetworkStatusChain("1001", "2002")')
    await expect(page.getByText(/network configuration is unavailable|network.*changed/i)).toBeVisible()
  })

  test('blocks declined spending authorization and pre-creation or during-proof expiry without releasing holds', async ({ page }) => {
    await resetFundedWallet(page)
    let flow = await openPayment(page, 'transfer')
    let review = await requestReview(page, flow, 'transfer')
    let status = await createFromReview(flow, review)
    await run<void>(page, '(runtime) => runtime.setNextAuthorizationOutcome("declined")')
    await flow.getByRole('region', { name: /operation execution/i }).getByRole('button', { name: /private spending/i }).click()
    await expect(flow.getByTestId('payment-flow-error')).toContainText(/declined/i)
    await expect(flow.getByRole('button', { name: /start proof generation/i })).toBeDisabled()
    await expect(status.getByTestId('operation-reserved')).toHaveCount(0)

    await resetFundedWallet(page)
    flow = await openPayment(page, 'transfer')
    review = await requestReview(page, flow, 'transfer')
    await review.getByLabel(/i consent to this exact quote/i).check()
    await run<void>(page, '(runtime) => runtime.advanceSeconds(120)')
    await flow.getByRole('button', { name: /confirm and create operation/i }).click()
    await expect(flow.getByRole('region', { name: /payment review/i })).toHaveCount(0)
    expect((await run<OperationSummary[]>(page, '(runtime) => runtime.listOperationSummaries()')).filter(item => item.kind === 'transfer')).toHaveLength(0)

    await resetFundedWallet(page)
    flow = await openPayment(page, 'transfer')
    review = await requestReview(page, flow, 'transfer')
    status = await createFromReview(flow, review)
    const expiringOperationId = await latestOperationId(page, 'transfer')
    await authorizeAndProve(flow)
    await run<void>(page, '(runtime) => runtime.advanceSeconds(120)')
    await run<void>(page, '(runtime, value) => runtime.completeProving(value)', expiringOperationId)
    await flow.getByRole('button', { name: /reconcile operation/i }).click()
    await expect(status.getByTestId('operation-state')).toHaveText('reviewRequired')
    await expect(status.getByTestId('operation-reserved')).toContainText('10 SUSD')
    await expect(flow.getByRole('button', { name: /submit operation/i })).toBeDisabled()
  })

  test('requires fresh review when broadcaster fees change during proof and retains the original method and holds', async ({ page }) => {
    await resetFundedWallet(page)
    const flow = await openPayment(page, 'transfer')
    const form = flow.getByRole('region', { name: /private transfer details/i })
    await form.getByLabel(/broadcaster fee token/i).selectOption(seth)
    const review = await requestReview(page, flow, 'transfer')
    const status = await createFromReview(flow, review)
    const operationId = await latestOperationId(page, 'transfer')
    await authorizeAndProve(flow)
    await run<void>(
      page,
      '(runtime, value) => runtime.rotateBroadcasterFee(value.chainId, value.assetId, value.units)',
      { chainId, assetId: seth, units: '750000000000000' },
    )
    await run<void>(page, '(runtime, value) => runtime.completeProving(value)', operationId)
    await flow.getByRole('button', { name: /reconcile operation/i }).click()
    await expect(status.getByTestId('operation-state')).toHaveText('reviewRequired')
    await expect(status.getByTestId('operation-reserved')).toContainText('10 SUSD')
    await expect(flow.getByRole('region', { name: /operation execution/i })).toContainText(/quote|review/i)
    await expect(flow.getByRole('button', { name: /submit operation/i })).toBeDisabled()
    expect((await run<OperationSummary[]>(page, '(runtime) => runtime.listOperationSummaries()')).find(item => item.operationId === operationId)?.kind).toBe('transfer')
  })
})
