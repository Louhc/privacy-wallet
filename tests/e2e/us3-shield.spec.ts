import { expect, test } from './fixtures'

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
      await expect(page.getByText('sample-priv-addr-a')).toBeVisible()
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
})
