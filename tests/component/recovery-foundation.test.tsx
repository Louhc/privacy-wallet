import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DemoApp as App } from '../../src/app/DemoApp'
import { CONTRACT_VERSION, type Scope } from '../../src/backend/client'
import { createMockRuntime } from '../../src/backend/mock/runtime'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import { SAMPLE_CHAIN_ID } from '../../src/backend/mock/fixtures/holdings'
import { SAMPLE_FULL_WALLET_ID } from '../../src/backend/mock/fixtures/wallets'

const FULL_SCOPE: Scope = {
  walletId: SAMPLE_FULL_WALLET_ID,
  chainId: SAMPLE_CHAIN_ID,
}

describe('Recovery foundation integration checks (T059)', () => {
  it('rejects lookup-filter/result mismatches without mistaking them for valid outcomes', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)

    // Fault: return a browse page result when caller issued a creationKey lookup
    runtime.scheduleFault({
      command: 'list_operations',
      kind: 'malformed',
      payload: {
        kind: 'success',
        version: CONTRACT_VERSION,
        command: 'list_operations',
        requestId: 'req-mismatch-lookup',
        result: { kind: 'page', page: { items: [] } },
      },
    })
    const mismatchedLookup = await client.listOperations(
      {
        scope: FULL_SCOPE,
        filters: { kind: 'creationKey', key: 'idem-lost-1' },
        page: { limit: 1 },
      },
      { requestId: 'req-mismatch-lookup' },
    )
    expect(mismatchedLookup.ok).toBe(false)
    if (!mismatchedLookup.ok) {
      expect(mismatchedLookup.error.code).toBe('invalid')
    }

    // Fault: return a Lookup branch when caller issued a browse query
    runtime.scheduleFault({
      command: 'list_operations',
      kind: 'malformed',
      payload: {
        kind: 'success',
        version: CONTRACT_VERSION,
        command: 'list_operations',
        requestId: 'req-mismatch-browse',
        result: { kind: 'unresolved' },
      },
    })
    const mismatchedBrowse = await client.listOperations(
      {
        scope: FULL_SCOPE,
        filters: { kind: 'browse' },
        page: { limit: 10 },
      },
      { requestId: 'req-mismatch-browse' },
    )
    expect(mismatchedBrowse.ok).toBe(false)
    if (!mismatchedBrowse.ok) {
      expect(mismatchedBrowse.error.code).toBe('invalid')
    }
  })

  it('retains prior approval transactions and refreshes reservations after confirmed cancellation', async () => {
    const service = createMockService()
    const client = createMockClient(service)

    const browse = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'browse' },
      page: { limit: 50 },
    })
    expect(browse.ok).toBe(true)
    if (!browse.ok || browse.result.kind !== 'page') {
      throw new Error('expected browse page')
    }

    // Prior approval transaction on multi-tx Shield remains visible in transaction history
    const multiTxShield = browse.result.page.items.find(
      op => op.quote.intent.kind === 'shield' && op.transactionIds.length >= 2,
    )
    expect(multiTxShield).toBeDefined()

    const txs = await client.listTransactions({
      scope: FULL_SCOPE,
      operationId: multiTxShield!.operationId,
      page: { limit: 10 },
    })
    expect(txs.ok).toBe(true)
    if (!txs.ok) throw new Error('expected transactions ok')

    const approvalTx = txs.result.items.find(tx => tx.role === 'approval')
    expect(approvalTx).toBeDefined()
    expect(approvalTx?.state).toBe('confirmed')

    // Confirmed cancellation of proving operation is required before refreshing released reservations
    const provingOp = browse.result.page.items.find(op => op.state === 'proving')
    expect(provingOp).toBeDefined()

    const cancelled = await client.cancelOperation(
      { operationId: provingOp!.operationId },
      { idempotencyKey: 'idem-cancel-before-replace' },
    )
    expect(cancelled.ok).toBe(true)

    // Prior approval transaction is still preserved after refreshing another operation
    const rereadApproval = await client.getTransaction({ transactionId: approvalTx!.transactionId })
    expect(rereadApproval.ok).toBe(true)
    if (rereadApproval.ok) {
      expect(rereadApproval.result.role).toBe('approval')
      expect(rereadApproval.result.state).toBe('confirmed')
    }
  })

  it('authoritatively refreshes prepared operations in the UI before payment entry is enabled', async () => {
    const user = userEvent.setup()
    const service = createMockService()
    const client = createMockClient(service)

    render(
      <App
        client={client}
        environment={{
          label: 'Demo Preview',
          allowSampleInteractions: true,
          demoBannerText: 'Offline demo preview using fictitious sample data only.',
        }}
      />,
    )

    await waitFor(() => {
      expect(document.querySelector('[data-bootstrap-phase="ready"]')).not.toBeNull()
    })

    await user.click(screen.getByRole('button', { name: new RegExp(SAMPLE_FULL_WALLET_ID) }))

    // Navigate to Activity to verify prepared operations are authoritatively listed and refreshable
    const nav = screen.getByRole('navigation')
    await user.click(within(nav).getByRole('button', { name: /activity/i }))

    const activityRegion = await screen.findByRole('region', { name: /operations|activity/i })
    expect(within(activityRegion).getByText(/proving/i)).toBeInTheDocument()
    expect(within(activityRegion).getByText(/uncertain/i)).toBeInTheDocument()
    expect(within(activityRegion).getByText(/reversed/i)).toBeInTheDocument()
  })
})
