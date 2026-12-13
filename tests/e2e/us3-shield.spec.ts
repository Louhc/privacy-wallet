import { expect, openNativeServicePage, test } from './fixtures'

type PageLike = Parameters<Parameters<typeof test>[2]>[0]['page']

interface OperationSummary {
  readonly operationId: string
  readonly kind: string
  readonly state: string
}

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
  setNextApprovalOutcome(outcome: 'pending' | 'declined' | 'uncertain'): void
  settleApprovalTransaction(
    operationId: string,
    state: 'included' | 'confirmed' | 'failed' | 'dropped',
    allowanceUnits?: string,
  ): boolean
  rotateShieldSpender(chainId: string, value: string): boolean
  listOperationSummaries(): OperationSummary[]
  getRecordedTelemetry(): { refreshEvents: unknown[]; progressFrames: unknown[] }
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

const settle = (
  page: PageLike,
  operationId: string,
  state: 'included' | 'confirmed' | 'failed' | 'dropped',
  allowanceUnits?: string,
) =>
  run<boolean>(
    page,
    '(runtime, value) => runtime.settleApprovalTransaction(value.operationId, value.state, value.allowanceUnits)',
    { operationId, state, ...(allowanceUnits !== undefined ? { allowanceUnits } : {}) },
  )

const setApprovalOutcome = (page: PageLike, outcome: 'pending' | 'declined' | 'uncertain') =>
  run<void>(page, '(runtime, value) => runtime.setNextApprovalOutcome(value)', outcome)

const rotateSpender = (page: PageLike, chainId: string, value: string) =>
  run<boolean>(
    page,
    '(runtime, value) => runtime.rotateShieldSpender(value.chainId, value.value)',
    { chainId, value },
  )

const scheduleApprovalDrop = (page: PageLike) =>
  run<void>(
    page,
    '(runtime) => runtime.scheduleFault({ command: "approve_operation_token", kind: "drop", afterAccept: true })',
  )

async function latestShieldOperationId(page: PageLike): Promise<string> {
  const summaries = await run<OperationSummary[]>(
    page,
    '(runtime) => runtime.listOperationSummaries()',
  )
  const shield = summaries.filter(entry => entry.kind === 'shield')
  if (shield.length === 0) throw new Error('Expected a Shield operation')
  return shield[shield.length - 1]!.operationId
}

test.describe('User Story 3 - Move public tokens into the wallet (T077)', () => {
  test('runs all five approval paths, a successful deposit after fresh checks, and changed-spender rejection offline', async ({
    page,
  }) => {
    expect(await page.evaluate(() => navigator.onLine)).toBe(false)
    await expect(page.locator('[data-bootstrap-phase="ready"]')).toBeVisible()
    await expect(page.locator('[data-demo-banner="true"]')).toBeVisible()

    const flow = page.getByRole('region', { name: /shield public tokens/i })

    async function createFullWallet(): Promise<void> {
      const createRegion = page.getByRole('region', { name: /create sample wallet/i })
      await createRegion.getByLabel(/sample profile/i).selectOption('sampleA')
      await createRegion.getByLabel(/wallet type/i).selectOption('full')
      await createRegion.getByRole('button', { name: /create sample wallet/i }).focus()
      await page.keyboard.press('Enter')
      await expect(page.getByText('sample-priv-addr-a', { exact: true })).toBeVisible()
    }

    async function openPayments(): Promise<void> {
      await page.getByRole('button', { name: 'Payments' }).click()
      await expect(flow).toBeVisible()
    }

    async function resetFullWallet(): Promise<void> {
      await run<void>(page, '(runtime) => runtime.reset()')
      await createFullWallet()
      await openPayments()
    }

    // Create the funded full sample wallet via the keyboard.
    await createFullWallet()
    await openPayments()

    const amount = flow.getByLabel('Amount', { exact: true })
    const review = flow.getByRole('region', { name: /payment review/i })
    const consent = review.getByLabel(/i consent to this exact quote/i)
    const confirm = flow.getByRole('button', { name: /confirm and create operation/i })
    const status = flow.getByRole('region', { name: /operation status/i })
    const execution = flow.getByRole('region', { name: /operation execution/i })
    const approval = flow.getByRole('region', { name: /token approval consent/i })
    const approvalConsent = approval.getByLabel(/i consent to this exact token approval/i)
    const approveButton = approval.getByRole('button', { name: /approve exact amount/i })
    const cancel = flow.getByRole('button', { name: /cancel operation/i })
    const reconcile = flow.getByRole('button', { name: /reconcile operation/i })
    const authorizeButton = execution.getByRole('button', { name: /authorize with sample interaction/i })
    const submitButton = execution.getByRole('button', { name: /submit operation/i })

    async function start(units: string): Promise<void> {
      await amount.fill(units)
      await expect(flow.getByRole('button', { name: /continue to review/i })).toBeEnabled()
      await flow.getByRole('button', { name: /continue to review/i }).click()
      await flow.getByRole('button', { name: /request estimate/i }).click()
      await expect(review).toBeVisible()
      await consent.check()
      await expect(confirm).toBeEnabled()
      await confirm.click()
      await expect(status).toBeVisible()
    }

    async function stopAndRefresh(): Promise<void> {
      await cancel.click()
      await expect(status.getByTestId('operation-state')).toHaveText('cancelled')
      await reconcile.click()
      await expect(flow.getByRole('button', { name: /request estimate/i })).toBeEnabled()
    }

    // Path 1 — sufficient allowance: no approval is requested and the deposit stays separate.
    await start('5')
    await expect(status.getByTestId('operation-state')).toHaveText('created')
    await expect(approval).toHaveCount(0)
    await expect(review.getByTestId('payment-approval')).toContainText(
      'No separate token approval is requested by this quote.',
    )
    await authorizeButton.click()
    await expect(status.getByTestId('operation-state')).toHaveText('ready')
    await submitButton.click()
    await expect(status.getByTestId('operation-state')).toHaveText('pending')
    await expect(status.getByTestId('approval-transaction-count')).toHaveText('0')
    await expect(status.getByTestId('deposit-transaction-count')).toHaveText('1')
    await expect(status.getByTestId('pending-deposit-availability')).toContainText('Pending deposit')

    // Path 2 — insufficient allowance: approval and deposit stay separate and the deposit waits.
    await resetFullWallet()
    await start('15')
    await expect(status.getByTestId('operation-state')).toHaveText('approvalRequired')
    await expect(review.getByTestId('payment-approval')).toContainText('sample-spender-1001')
    await expect(status.getByTestId('deposit-transaction-count')).toHaveText('0')
    await expect(approveButton).toBeDisabled()
    await approvalConsent.check()
    await expect(approveButton).toBeEnabled()
    await approveButton.click()
    await expect(status.getByTestId('operation-state')).toHaveText('approving')
    await expect(status.getByTestId('approval-transaction-count')).toHaveText('1')
    await expect(status.getByTestId('deposit-transaction-count')).toHaveText('0')
    await expect(authorizeButton).toBeDisabled()
    await expect(submitButton).toBeDisabled()

    // Only a confirmed approval with a refreshed sufficient allowance enables the deposit.
    await settle(page, await latestShieldOperationId(page), 'confirmed', '15000000')
    await reconcile.click()
    await expect(status.getByTestId('operation-state')).toHaveText('awaitingAuthorization')
    await authorizeButton.click()
    await expect(status.getByTestId('operation-state')).toHaveText('ready')
    await submitButton.click()
    await expect(status.getByTestId('operation-state')).toHaveText('pending')
    await expect(status.getByTestId('approval-transaction-count')).toHaveText('1')
    await expect(status.getByTestId('deposit-transaction-count')).toHaveText('1')

    // Path 3 — declined approval: the actual state is shown and no deposit proceeds.
    await resetFullWallet()
    await start('15')
    await expect(status.getByTestId('operation-state')).toHaveText('approvalRequired')
    await approvalConsent.check()
    await setApprovalOutcome(page, 'declined')
    await approveButton.click()
    await expect(status.getByTestId('operation-state')).toHaveText('approvalRequired')
    await expect(approveButton).toBeDisabled()
    await expect(status.getByTestId('approval-transaction-count')).toHaveText('0')
    await expect(status.getByTestId('deposit-transaction-count')).toHaveText('0')
    await expect(flow.getByTestId('shield-flow-status')).toContainText(/declined/i)
    await stopAndRefresh()

    // Path 4 — failed approval: the failed approval record is kept and the deposit stays blocked.
    await start('15')
    await approvalConsent.check()
    await approveButton.click()
    await expect(status.getByTestId('operation-state')).toHaveText('approving')
    await settle(page, await latestShieldOperationId(page), 'failed')
    await reconcile.click()
    await expect(status.getByTestId('operation-state')).toHaveText('failed')
    await expect(status.getByTestId('approval-transaction-count')).toHaveText('1')
    await expect(status.getByTestId('deposit-transaction-count')).toHaveText('0')
    await expect(authorizeButton).toBeDisabled()
    await expect(submitButton).toBeDisabled()

    // Path 5 — uncertain approval: uncertainty stays visible with no deposit and no duplicate.
    await resetFullWallet()
    await start('15')
    await approvalConsent.check()
    await setApprovalOutcome(page, 'uncertain')
    await scheduleApprovalDrop(page)
    await approveButton.click()
    await expect(status.getByTestId('operation-state')).toHaveText('approving')
    await expect(status.getByTestId('approval-transaction-count')).toHaveText('1')
    await expect(status.getByTestId('deposit-transaction-count')).toHaveText('0')
    await expect(approveButton).toBeDisabled()
    await expect(authorizeButton).toBeDisabled()
    await expect(submitButton).toBeDisabled()
    await reconcile.click()
    await expect(status.getByTestId('approval-transaction-count')).toHaveText('1')
    await expect(status.getByTestId('deposit-transaction-count')).toHaveText('0')

    // Resolve the uncertain approval, then confirm a changed spender blocks a new deposit.
    await settle(page, await latestShieldOperationId(page), 'failed')
    await reconcile.click()
    await expect(status.getByTestId('operation-state')).toHaveText('failed')

    await resetFullWallet()
    await start('15')
    await expect(status.getByTestId('operation-state')).toHaveText('approvalRequired')
    await approvalConsent.check()
    await rotateSpender(page, '1001', 'sample-spender-rotated')
    await expect(status.getByTestId('operation-state')).toHaveText('reviewRequired')
    await expect(approveButton).toBeDisabled()
    await expect(status.getByTestId('deposit-transaction-count')).toHaveText('0')
    await expect(flow.getByTestId('shield-flow-status')).toContainText(/review/i)
    await expect(submitButton).toBeDisabled()

    // The rotated spender requires a new review; the previous consent cannot submit.
    await stopAndRefresh()
    await expect(flow.getByTestId('shield-spender')).toContainText('sample-spender-rotated')
    await amount.fill('15')
    await flow.getByRole('button', { name: /continue to review/i }).click()
    await flow.getByRole('button', { name: /request estimate/i }).click()
    await expect(review.getByTestId('payment-approval')).toContainText('sample-spender-rotated')
  })

  test('attributes third-party Shield without crediting payer private holdings or leaking recipient state (T132)', async ({
    page,
  }) => {
    expect(await page.evaluate(() => navigator.onLine)).toBe(false)
    await expect(page.locator('[data-bootstrap-phase="ready"]')).toBeVisible()

    const createRegion = page.getByRole('region', { name: /create sample wallet/i })
    await createRegion.getByLabel(/sample profile/i).selectOption('sampleA')
    await createRegion.getByLabel(/wallet type/i).selectOption('full')
    await createRegion.getByRole('button', { name: /create sample wallet/i }).click()
    await expect(page.getByText('sample-priv-addr-a', { exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Payments' }).click()
    const flow = page.getByRole('region', { name: /shield public tokens/i })
    await expect(flow).toBeVisible()

    // Enter a third-party external private destination manually.
    await flow.getByLabel('Private destination', { exact: true }).selectOption('__manual__')
    await flow.getByLabel(/private destination address/i).fill('sample-priv-addr-b')
    await flow.getByLabel('Amount', { exact: true }).fill('5')
    await flow.getByRole('button', { name: /continue to review/i }).click()
    await flow.getByRole('button', { name: /request estimate/i }).click()

    const review = flow.getByRole('region', { name: /payment review/i })
    await expect(review).toBeVisible()
    await expect(review.getByTestId('payment-beneficiary')).toContainText(/external/i)
    await expect(review.getByTestId('payment-debits')).toContainText(/public account/i)
    await expect(review.getByTestId('payment-gas-terms')).toContainText(/ceiling/i)

    await review.getByLabel(/i consent to this exact quote/i).check()
    await flow.getByRole('button', { name: /confirm and create operation/i }).click()

    const status = flow.getByRole('region', { name: /operation status/i })
    const execution = flow.getByRole('region', { name: /operation execution/i })
    await execution.getByRole('button', { name: /authorize with sample interaction/i }).click()
    await expect(status.getByTestId('operation-state')).toHaveText('ready')
    await execution.getByRole('button', { name: /submit operation/i }).click()
    await expect(status.getByTestId('operation-state')).toHaveText('pending')
    await expect(status.getByTestId('deposit-transaction-count')).toHaveText('1')
    await expect(status.getByTestId('external-shield-status')).toContainText(/external private recipient/i)
    await expect(status.getByTestId('pending-deposit-availability')).toHaveCount(0)

    // Payer's own Overview private holdings remain unchanged (still 10 tracked and 6 spendable).
    await page.getByRole('button', { name: 'Overview' }).click()
    const holdings = page.getByRole('region', { name: /holdings/i })
    const susdRow = holdings.getByTestId('private-asset-asset-susd')
    await expect(susdRow.getByTestId('tracked-balance')).toContainText('10')
    await expect(susdRow.getByTestId('spendable-balance')).toContainText('6')
  })

  test('enforces explicit protected Shield preparation, refusal, interruption recovery, and protected publicSign on native bundle (T132)', async ({
    context,
  }) => {
    const chainId = '1'
    const walletId = 'native-shield-wallet'
    const accountId = 'native-acct-1'
    const spender = { kind: 'public', chainId, value: '0xNativeShieldSpender1' }
    let prepState: 'required' | 'ready' = 'required'
    let prepAttempts = 0
    let operation: Record<string, unknown> | null = null
    const txs: Record<string, unknown>[] = []
    const nativeQuote = {
      quoteId: 'native-quote-shield-1',
      deploymentId: 'railgun-deploy-1-v1',
      amountMode: 'fundingTotal',
      beneficiary: 'self',
      gasTerms: {
        accountId,
        estimatedGas: { chainId, assetId: 'asset-eth-gas', units: '210000000000000' },
        maxGasCeiling: { chainId, assetId: 'asset-eth-gas', units: '350000000000000' },
      },
      intent: {
        kind: 'shield',
        scope: { walletId, chainId },
        assetId: 'asset-usdc',
        units: '5000000',
        accountId,
        destination: { kind: 'private', applicability: 'universal', value: '0zkNativeSelfRecipient1' },
        spender,
      },
      expiresAt: '2099-01-01T00:00:00Z',
      fees: [
        {
          category: 'protocol',
          value: { chainId, assetId: 'asset-usdc', units: '12500' },
          payer: { kind: 'publicAccount', accountId },
          treatment: 'included',
        },
        {
          category: 'gas',
          value: { chainId, assetId: 'asset-eth-gas', units: '210000000000000' },
          maxValue: { chainId, assetId: 'asset-eth-gas', units: '350000000000000' },
          payer: { kind: 'publicAccount', accountId },
          treatment: 'additional',
        },
      ],
      debits: [
        {
          source: { kind: 'publicAccount', accountId },
          value: { chainId, assetId: 'asset-usdc', units: '5000000' },
        },
        {
          source: { kind: 'publicAccount', accountId },
          value: { chainId, assetId: 'asset-eth-gas', units: '210000000000000' },
          maxValue: { chainId, assetId: 'asset-eth-gas', units: '350000000000000' },
        },
      ],
      net: { chainId, assetId: 'asset-usdc', units: '4987500' },
      resources: [],
    }

    const { page, calls } = await openNativeServicePage(context, async request => {
      switch (request.command) {
        case 'get_app_health':
          return { result: { status: 'ready' } }
        case 'get_capabilities':
          return {
            result: {
              contractVersion: '0.3.0',
              profile: 'railgun',
              networks: [chainId],
              actions: ['view', 'receive', 'shield', 'approve', 'authorize', 'submit', 'cancel', 'prepareShield'],
              methods: ['broadcaster', 'selfRelay'],
              interactions: 'protected',
              publicSigning: 'protected',
              privateSpending: 'protected',
              userPreparation: false,
              shieldPreparation: true,
              createSample: false,
              importSample: false,
              createProtected: true,
              restoreProtected: true,
            },
          }
        case 'list_wallets':
          return { result: { items: [{ walletId, locked: false, revision: '1' }] } }
        case 'get_wallet':
          return {
            result: {
              kind: 'unlocked',
              walletId,
              walletType: 'full',
              allowed: ['view', 'receive', 'shield', 'approve', 'authorize', 'submit', 'cancel', 'prepareShield'],
              addresses: [
                { kind: 'private', applicability: 'universal', value: '0zkNativeSelfRecipient1' },
              ],
              accountId,
              revision: '1',
            },
          }
        case 'list_networks':
          return { result: { items: [{ chainId, label: 'Native Fixture Chain' }] } }
        case 'list_pending_requests':
          return { result: { items: [] } }
        case 'get_network_status':
          return {
            result: {
              chainId,
              available: true,
              deploymentId: 'railgun-deploy-1-v1',
              protocolVersion: 'railgun-v3',
              gasAsset: { chainId, assetId: 'asset-eth-gas', symbol: 'ETH', decimals: '18' },
              height: '100',
              shieldSpender: spender,
              proofResources: [],
              methods: ['broadcaster', 'selfRelay'],
              feeAssets: ['asset-usdc'],
            },
          }
        case 'list_assets':
          return {
            result: {
              items: [
                {
                  chainId,
                  assetId: 'asset-usdc',
                  contract: { kind: 'public', chainId, value: '0xNativeUsdcContract' },
                  symbol: 'USDC',
                  decimals: '6',
                },
              ],
            },
          }
        case 'get_public_account':
          return {
            result: {
              kind: 'linked',
              accountId,
              address: { kind: 'public', chainId, value: '0xNativePublicAccount1' },
              signerAvailable: true,
              shieldPreparation: prepState,
            },
          }
        case 'get_public_balances':
          return {
            result: {
              scope: { walletId, chainId },
              accountId,
              spender,
              gas: { chainId, assetId: 'asset-eth-gas', units: '500000000000000000' },
              tokens: [
                {
                  balance: { chainId, assetId: 'asset-usdc', units: '25000000' },
                  allowance: '10000000',
                },
              ],
              revision: '1',
            },
          }
        case 'get_private_balances':
          return {
            result: {
              scope: { walletId, chainId },
              eligibilityStatus: 'ready',
              assets: [
                {
                  assetId: 'asset-usdc',
                  spendable: '0',
                  incoming: '0',
                  pendingDeposit: txs.length > 0 ? '4987500' : '0',
                  reserved: '0',
                  ineligible: '0',
                  eligibility: [],
                },
              ],
              revision: txs.length > 0 ? '2' : '1',
            },
          }
        case 'get_sync_status':
          return {
            result: {
              scope: { walletId, chainId },
              origin: '0',
              current: '100',
              target: '100',
              stage: 'ready',
              eligibilityStage: 'ready',
              supportedActions: [],
              updatedAt: '2026-12-13T00:00:00Z',
              canRetry: false,
              revision: '1',
            },
          }
        case 'prepare_shield': {
          prepAttempts += 1
          if (prepAttempts === 1) {
            return {
              result: {
                scope: { walletId, chainId },
                accountId,
                purpose: 'shieldPreparation',
                status: 'interrupted',
                interactionRef: 'iref-shield-prep-1',
                revision: '1',
              },
            }
          }
          prepState = 'ready'
          return {
            result: {
              scope: { walletId, chainId },
              accountId,
              purpose: 'shieldPreparation',
              status: 'ready',
              interactionRef: 'iref-shield-prep-1',
              revision: '2',
            },
          }
        }
        case 'estimate_operation':
          if (prepState !== 'ready') {
            return { error: { code: 'notReady', message: 'wait', retry: 'readAgain' } }
          }
          return { result: nativeQuote }
        case 'create_operation':
          operation = {
            operationId: 'native-op-1',
            quote: nativeQuote,
            state: 'created',
            allowedNext: ['authorize', 'cancel', 'refresh'],
            authorization: {
              privateSpend: 'notRequired',
              publicSign: 'none',
              nextPurpose: 'publicSign',
            },
            reserved: [],
            transactionIds: [],
            updatedAt: '2026-12-13T00:01:00Z',
            revision: '1',
          }
          return { result: operation }
        case 'authorize_operation':
          operation = {
            ...operation!,
            state: 'ready',
            allowedNext: ['submit', 'cancel', 'refresh'],
            authorization: { privateSpend: 'notRequired', publicSign: 'granted' },
            revision: '2',
          }
          return { result: operation }
        case 'submit_operation': {
          const tx = {
            transactionId: 'native-tx-1',
            operationId: 'native-op-1',
            attributionId: 'attr-native-op-1',
            scope: { walletId, chainId },
            role: 'deposit',
            source: 'local',
            value: nativeQuote.net,
            state: 'pending',
            revision: '1',
          }
          txs.push(tx)
          operation = {
            ...operation!,
            state: 'pending',
            allowedNext: ['refresh'],
            transactionIds: [tx.transactionId],
            revision: '3',
          }
          return { result: operation }
        }
        case 'get_operation':
          return { result: operation }
        case 'get_transaction':
          return { result: txs.find(tx => tx['transactionId'] === request.args['transactionId']) }
        default:
          throw new Error(`Unexpected native command: ${request.command}`)
      }
    })

    await expect(page.locator('[data-bootstrap-phase="ready"]')).toBeVisible()
    await page.getByRole('button', { name: new RegExp(walletId) }).click()
    await page.getByRole('button', { name: 'Payments' }).click()

    const flow = page.getByRole('region', { name: /shield public tokens/i })
    const prepPanel = flow.getByTestId('shield-preparation-panel')
    await expect(prepPanel).toBeVisible()
    await expect(prepPanel).toContainText(/shieldPreparation|prepare/i)
    await expect(flow.getByRole('button', { name: /request estimate/i })).toBeDisabled()

    // Refusing preparation approves no payment and issues zero estimate/create calls.
    await prepPanel.getByRole('button', { name: /refuse preparation/i }).click()
    await expect(prepPanel).toContainText(/no payment/i)
    expect(calls.some(call => call.command === 'estimate_operation' || call.command === 'create_operation')).toBe(false)

    // First prepare_shield attempt interrupts; resuming sends the opaque interactionRef and completes.
    await prepPanel.getByRole('button', { name: /prepare account for shield/i }).click()
    await expect(prepPanel).toContainText(/interrupted/i)
    await prepPanel.getByRole('button', { name: /resume shield preparation/i }).click()
    await expect(prepPanel).toHaveCount(0)

    // Complete Shield with protected publicSign and zero sample controls.
    await flow.getByLabel('Amount', { exact: true }).fill('5')
    await flow.getByRole('button', { name: /continue to review/i }).click()
    await flow.getByRole('button', { name: /request estimate/i }).click()

    const review = flow.getByRole('region', { name: /payment review/i })
    await expect(review.getByTestId('payment-deployment')).toContainText('railgun-deploy-1-v1')
    await expect(review.getByTestId('payment-debits')).toContainText('5 USDC')
    await expect(review.getByTestId('payment-gas-terms')).toContainText('0.00035 ETH')
    await review.getByLabel(/i consent to this exact quote/i).check()
    await flow.getByRole('button', { name: /confirm and create operation/i }).click()

    const execution = flow.getByRole('region', { name: /operation execution/i })
    await expect(page.getByRole('button', { name: /sample/i })).toHaveCount(0)
    await execution.getByRole('button', { name: /authorize public signing with service/i }).click()
    await execution.getByRole('button', { name: /submit operation/i }).click()
    await expect(flow.getByTestId('operation-state')).toHaveText('pending')

    const prepCalls = calls.filter(call => call.command === 'prepare_shield')
    expect(prepCalls).toHaveLength(2)
    expect(prepCalls[0]!.request.args['interaction']).toEqual({
      kind: 'protected',
      purpose: 'shieldPreparation',
    })
    expect(prepCalls[1]!.request.args['interaction']).toEqual({
      kind: 'protected',
      purpose: 'shieldPreparation',
      interactionRef: 'iref-shield-prep-1',
    })
    const authCalls = calls.filter(call => call.command === 'authorize_operation')
    expect(authCalls).toHaveLength(1)
    expect(authCalls[0]!.request.args['authorizationInteraction']).toEqual({
      kind: 'protected',
      purpose: 'publicSign',
    })
  })
})
