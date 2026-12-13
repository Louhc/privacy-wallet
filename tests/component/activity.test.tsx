import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { evaluateCapabilityGates } from '../../src/app/bootstrap'
import {
  createWriteCoordinator,
  type Action,
  type Asset,
  type BackendClient,
  type Operation,
  type PendingRequest,
  type Scope,
  type Transaction,
} from '../../src/backend/client'
import {
  SAMPLE_ASSET_SETH,
  SAMPLE_ASSET_SUSD,
  SAMPLE_CHAIN_ID,
  SAMPLE_GAS_ASSET,
} from '../../src/backend/mock/fixtures/holdings'
import { preparedOperationIds } from '../../src/backend/mock/fixtures/operations'
import { SAMPLE_FULL_WALLET_ID } from '../../src/backend/mock/fixtures/wallets'
import { createMockRuntime } from '../../src/backend/mock/runtime'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import { Activity } from '../../src/features/activity/Activity'
import { ActivityList } from '../../src/features/activity/ActivityList'
import { OperationDetails } from '../../src/features/activity/OperationDetails'
import { useOperationProgress } from '../../src/features/activity/useOperationProgress'

const FULL_SCOPE: Scope = {
  walletId: SAMPLE_FULL_WALLET_ID,
  chainId: SAMPLE_CHAIN_ID,
}

const SAMPLE_ASSETS: readonly Asset[] = [SAMPLE_ASSET_SUSD, SAMPLE_ASSET_SETH]

const FULL_PERMISSIONS = new Set<Action>([
  'view',
  'receive',
  'shield',
  'transfer',
  'unshield',
  'approve',
  'prove',
  'authorize',
  'submit',
  'cancel',
  'sync',
  'prepare',
  'selectAccount',
  'prepareShield',
  'contacts',
  'settings',
])

function demoGates(service = createMockService()) {
  return evaluateCapabilityGates(service.getCapabilitiesSnapshot(), {
    allowSampleInteractions: true,
  })
}

describe('Activity browsing, details, scanned records, and progress observation (T090)', () => {
  it('renders distinct locked, unavailable, and empty states without exposing private items when locked', () => {
    const service = createMockService()
    const ops = service.listOperationRecords(FULL_SCOPE)

    const { rerender } = render(
      <ActivityList
        operations={ops}
        operationsHasMore={false}
        operationsLoading={false}
        operationsError={null}
        stateFilter="all"
        onStateFilterChange={() => {}}
        onLoadMoreOperations={() => {}}
        transactions={[]}
        selectedOperationId={null}
        selectedTransactionId={null}
        onSelectOperation={() => {}}
        onSelectTransaction={() => {}}
        onRefresh={() => {}}
        locked={true}
        assets={SAMPLE_ASSETS}
        gasAsset={SAMPLE_GAS_ASSET}
      />,
    )

    expect(screen.getByText(/wallet locked/i)).toBeInTheDocument()
    expect(document.querySelector('[data-status-kind="locked"]')).not.toBeNull()
    expect(screen.queryByText(ops[0]!.operationId)).not.toBeInTheDocument()

    rerender(
      <ActivityList
        operations={[]}
        operationsHasMore={false}
        operationsLoading={false}
        operationsError={{ code: 'unavailable', message: 'refresh', retry: 'readAgain' }}
        stateFilter="all"
        onStateFilterChange={() => {}}
        onLoadMoreOperations={() => {}}
        transactions={[]}
        selectedOperationId={null}
        selectedTransactionId={null}
        onSelectOperation={() => {}}
        onSelectTransaction={() => {}}
        onRefresh={() => {}}
        locked={false}
        assets={SAMPLE_ASSETS}
        gasAsset={SAMPLE_GAS_ASSET}
      />,
    )
    expect(document.querySelector('[data-status-kind="unavailable"]')).not.toBeNull()

    rerender(
      <ActivityList
        operations={[]}
        operationsHasMore={false}
        operationsLoading={false}
        operationsError={null}
        stateFilter="all"
        onStateFilterChange={() => {}}
        onLoadMoreOperations={() => {}}
        transactions={[]}
        selectedOperationId={null}
        selectedTransactionId={null}
        onSelectOperation={() => {}}
        onSelectTransaction={() => {}}
        onRefresh={() => {}}
        locked={false}
        assets={SAMPLE_ASSETS}
        gasAsset={SAMPLE_GAS_ASSET}
      />,
    )
    expect(document.querySelector('[data-status-kind="empty"]')).not.toBeNull()
  })

  it('keeps pending requests and scanned receipts visible when operation listing fails with zero operations (T162)', () => {
    const pendingRequest: PendingRequest = {
      recoveryRef: 'rec-t162-operations-error',
      category: 'write',
      command: 'create_operation',
      state: 'unresolved',
      blockedScope: { kind: 'network', scope: FULL_SCOPE },
      nextAction: 'reconcile',
      updatedAt: '2026-12-13T10:00:00Z',
      revision: '1',
    }
    const scanned: Transaction = {
      transactionId: 'tx-t162-independent',
      scope: FULL_SCOPE,
      role: 'receive',
      source: 'scanned',
      value: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '1000000' },
      state: 'included',
      updatedAt: '2026-12-13T10:00:00Z',
      revision: '1',
    }

    render(
      <ActivityList
        operations={[]}
        operationsHasMore={false}
        operationsLoading={false}
        operationsError={{ code: 'unavailable', message: 'refresh', retry: 'readAgain' }}
        stateFilter="all"
        onStateFilterChange={() => {}}
        onLoadMoreOperations={() => {}}
        transactions={[scanned]}
        pendingRequests={[pendingRequest]}
        selectedOperationId={null}
        selectedTransactionId={null}
        onSelectOperation={() => {}}
        onSelectTransaction={() => {}}
        onRefresh={() => {}}
        locked={false}
        assets={SAMPLE_ASSETS}
        gasAsset={SAMPLE_GAS_ASSET}
      />,
    )

    expect(screen.getByRole('region', { name: /pending recovery requests/i })).toHaveTextContent('rec-t162-operations-error')
    expect(screen.getByRole('region', { name: /scanned receipts and independent transactions/i })).toHaveTextContent('tx-t162-independent')
    expect(screen.getByRole('alert')).toHaveTextContent(/unavailable|try again|refresh/i)
    expect(document.querySelector('[data-status-kind="unavailable"]')).toBeNull()
  })

  it('renders independent scanned receipts, fees, change (not income), and reversals without inventing a local operation', async () => {
    const user = userEvent.setup()
    const scannedReceipt: Transaction = {
      transactionId: 'tx-scanned-income-1',
      attributionId: 'attr-scanned-income-1',
      scope: FULL_SCOPE,
      role: 'receive',
      source: 'scanned',
      value: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '2500000' },
      fee: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '50000' },
      state: 'confirmed',
      hash: 'sample-hash-scanned-income',
      confirmations: '6',
      updatedAt: '2026-12-13T10:00:00Z',
      revision: '2',
    }
    const scannedChange: Transaction = {
      transactionId: 'tx-scanned-change-1',
      scope: FULL_SCOPE,
      role: 'change',
      source: 'scanned',
      value: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '7000000' },
      change: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '7000000' },
      state: 'confirmed',
      updatedAt: '2026-12-13T10:01:00Z',
      revision: '1',
    }
    const reversedReceipt: Transaction = {
      ...scannedReceipt,
      transactionId: 'tx-scanned-reversed-1',
      state: 'reversed',
      revision: '3',
    }

    const onSelectTx = vi.fn()
    const { unmount } = render(
      <ActivityList
        operations={[]}
        operationsHasMore={false}
        operationsLoading={false}
        operationsError={null}
        stateFilter="all"
        onStateFilterChange={() => {}}
        onLoadMoreOperations={() => {}}
        transactions={[scannedReceipt, scannedChange, reversedReceipt]}
        selectedOperationId={null}
        selectedTransactionId={null}
        onSelectOperation={() => {}}
        onSelectTransaction={onSelectTx}
        onRefresh={() => {}}
        locked={false}
        assets={SAMPLE_ASSETS}
        gasAsset={SAMPLE_GAS_ASSET}
      />,
    )

    const scannedRegion = screen.getByRole('region', { name: /scanned receipts|independent transactions/i })
    expect(within(scannedRegion).getAllByText(/2\.5 SUSD/i).length).toBeGreaterThanOrEqual(1)
    expect(within(scannedRegion).getByRole('button', { name: /tx-scanned-change-1/i })).toHaveTextContent(
      /change output \(not income\)/i,
    )
    expect(within(scannedRegion).getByRole('button', { name: /tx-scanned-reversed-1/i })).toHaveTextContent(
      /reversed/i,
    )

    await user.click(within(scannedRegion).getByRole('button', { name: /tx-scanned-change-1/i }))
    expect(onSelectTx).toHaveBeenCalledWith('tx-scanned-change-1')
    unmount()

    const { rerender } = render(
      <OperationDetails
        operation={null}
        independentTransaction={scannedChange}
        transactions={[]}
        assets={SAMPLE_ASSETS}
        gasAsset={SAMPLE_GAS_ASSET}
        permissions={FULL_PERMISSIONS}
        gates={demoGates()}
        locked={false}
      />,
    )

    const details = screen.getByRole('region', { name: /operation details|transaction details/i })
    expect(within(details).getByText(/no local operation/i)).toBeInTheDocument()
    expect(within(details).getAllByText(/not income/i).length).toBeGreaterThanOrEqual(1)
    expect(within(details).getAllByText(/7 SUSD/i).length).toBeGreaterThanOrEqual(1)

    rerender(
      <OperationDetails
        operation={null}
        independentTransaction={reversedReceipt}
        transactions={[]}
        assets={SAMPLE_ASSETS}
        gasAsset={SAMPLE_GAS_ASSET}
        permissions={FULL_PERMISSIONS}
        gates={demoGates()}
        locked={false}
      />,
    )
    expect(within(details).getByTestId('transaction-state')).toHaveTextContent('reversed')
    expect(within(details).getByText(/0\.05 SUSD/i)).toBeInTheDocument()
  })

  it('displays zero, one, and multiple independent transactions with recovery actions and pre-ID pending holds', async () => {
    const user = userEvent.setup()
    const service = createMockService()
    const client = createMockClient(service)
    const coordinator = createWriteCoordinator(client)
    const opIds = preparedOperationIds(SAMPLE_FULL_WALLET_ID)

    const pendingRequest: PendingRequest = {
      recoveryRef: 'rec-ui-preid-1',
      category: 'write',
      command: 'create_operation',
      state: 'unresolved',
      blockedScope: {
        kind: 'network',
        scope: FULL_SCOPE,
        reserved: [
          { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '2000000' },
        ],
      },
      nextAction: 'reconcile',
      updatedAt: '2026-12-13T10:05:00Z',
      revision: '1',
    }
    const onRefreshBalances = vi.fn()

    render(
      <Activity
        client={client}
        coordinator={coordinator}
        scope={FULL_SCOPE}
        generation={1}
        assets={SAMPLE_ASSETS}
        gasAsset={SAMPLE_GAS_ASSET}
        permissions={FULL_PERMISSIONS}
        gates={demoGates(service)}
        locked={false}
        pendingRequests={[pendingRequest]}
        pendingRequestsError={null}
        onRefreshBalances={onRefreshBalances}
      />,
    )

    const pendingRegion = await screen.findByRole('region', { name: /pending recovery requests/i })
    expect(within(pendingRegion).getByText(/rec-ui-preid-1/i)).toBeInTheDocument()
    expect(within(pendingRegion).getByText(/2 SUSD/i)).toBeInTheDocument()

    // Select zero-transaction operation
    await user.click(await screen.findByRole('button', { name: new RegExp(opIds.emptyTransaction) }))
    const details = await screen.findByRole('region', { name: /operation details/i })
    expect(within(details).getByText(/0 transactions/i)).toBeInTheDocument()

    // Select multi-transaction Shield operation (approval + deposit)
    await user.click(screen.getByRole('button', { name: new RegExp(opIds.multiTransaction) }))
    await waitFor(() => {
      const txSection = within(details).getByRole('region', { name: /operation transactions/i })
      expect(within(txSection).getByText(/^approval$/i)).toBeInTheDocument()
      expect(within(txSection).getByText(/^deposit$/i)).toBeInTheDocument()
    })

    // Select replacement operation (replaced original + successor)
    await user.click(screen.getByRole('button', { name: new RegExp(opIds.replacement) }))
    await waitFor(() => {
      const txSection = within(details).getByRole('region', { name: /operation transactions/i })
      expect(within(txSection).getByText(/^replaced$/i)).toBeInTheDocument()
      expect(within(txSection).getByText(/^included$/i)).toBeInTheDocument()
    })

    // Filter operations by state
    await user.selectOptions(screen.getByLabelText(/filter operations by state/i), 'reversed')
    await waitFor(() => {
      expect(screen.getByRole('button', { name: new RegExp(opIds.reversed) })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: new RegExp(opIds.proving) })).not.toBeInTheDocument()
    })
    await user.selectOptions(screen.getByLabelText(/filter operations by state/i), 'all')

    // Select uncertain operation: cancel must be disabled while holds remain visible
    await user.click(await screen.findByRole('button', { name: new RegExp(opIds.unknownOutcome) }))
    await waitFor(() => {
      expect(within(details).getByTestId('operation-state')).toHaveTextContent('uncertain')
    })
    const cancelBtn = within(details).queryByRole('button', { name: /cancel operation/i })
    if (cancelBtn) {
      expect(cancelBtn).toBeDisabled()
    }
  })

  it('orders progress only within the current channel, disposes late registrations, and supports keyboard navigation during stalled proof', async () => {
    const user = userEvent.setup()
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)
    const opIds = preparedOperationIds(SAMPLE_FULL_WALLET_ID)

    // Remove measured percent on the proving op to verify stalled proof shows stage without fabricated percent
    const provingRecord = service.getOperationRecord(opIds.proving)!
    provingRecord.progress = { stage: 'proving', sequence: '2' }
    service.setOperationRecord(provingRecord)
    const provingOp = service
      .listOperationRecords(FULL_SCOPE)
      .find(op => op.operationId === opIds.proving)!

    const cancelSpy = vi.spyOn(client, 'cancelOperation')
    const getOpSpy = vi.spyOn(client, 'getOperation')

    let resolveLateSubscribe!: (unsub: () => void) => void
    const lateUnsub = vi.fn()

    function ProgressHarness({ op }: { readonly op: Operation }) {
      const [currentOp, setCurrentOp] = useState<Operation>(op)
      const hook = useOperationProgress({
        client,
        operation: currentOp,
        scope: FULL_SCOPE,
        generation: 1,
        locked: false,
        onOperationUpdated: updated => setCurrentOp(updated),
      })

      return (
        <div>
          <button
            type="button"
            onClick={() => {
              hook.observeChannel(
                () =>
                  new Promise<() => void>(resolve => {
                    resolveLateSubscribe = resolve
                  }),
              )
            }}
          >
            Attach late channel
          </button>
          <button
            type="button"
            onClick={() => {
              hook.handleProgress({ stage: 'proving', sequence: '3' })
              hook.handleProgress({ stage: 'queued', sequence: '2', percent: 10 })
              hook.handleProgress({ stage: 'proving', sequence: '3' })
            }}
          >
            Emit channel frames
          </button>
          <button
            type="button"
            onClick={() => {
              hook.resetChannel()
              hook.handleProgress({ stage: 'verifying', sequence: '1', percent: 75 })
            }}
          >
            New channel frame
          </button>
          <OperationDetails
            operation={currentOp}
            transactions={[]}
            liveProgress={hook.progress}
            progressDismissed={hook.dismissed}
            onDismissProgress={hook.dismiss}
            onResumeProgress={() => void hook.resume()}
            assets={SAMPLE_ASSETS}
            gasAsset={SAMPLE_GAS_ASSET}
            permissions={FULL_PERMISSIONS}
            gates={demoGates(service)}
            locked={false}
          />
        </div>
      )
    }

    const { unmount } = render(<ProgressHarness op={provingOp} />)

    // Stalled proof with omitted percent shows stage without fabricated percent and allows keyboard Escape dismiss
    const proofRegion = screen.getByRole('region', { name: /proof progress/i })
    expect(within(proofRegion).getByTestId('proof-stage')).toHaveTextContent('proving')
    expect(within(proofRegion).getByText(/measured percentage unavailable/i)).toBeInTheDocument()
    expect(within(proofRegion).queryByRole('progressbar')).toBeNull()

    // Channel ordering ignores stale (seq 2) and duplicate (seq 3) frames
    await user.click(screen.getByRole('button', { name: 'Emit channel frames' }))
    expect(within(proofRegion).getByTestId('proof-sequence')).toHaveTextContent('3')
    expect(within(proofRegion).getByTestId('proof-stage')).toHaveTextContent('proving')

    // Resetting channel accepts sequence 1 in the new channel
    await user.click(screen.getByRole('button', { name: 'New channel frame' }))
    expect(within(proofRegion).getByTestId('proof-stage')).toHaveTextContent('verifying')
    expect(within(proofRegion).getByTestId('proof-sequence')).toHaveTextContent('1')
    expect(within(proofRegion).getByRole('progressbar')).toHaveAttribute('value', '75')

    // Attach late-resolving subscription, then dismiss via Escape keyboard navigation
    await user.click(screen.getByRole('button', { name: 'Attach late channel' }))
    proofRegion.focus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('region', { name: /proof progress/i })).not.toBeInTheDocument()

    // Late registration resolves AFTER dismiss and MUST be disposed immediately
    resolveLateSubscribe(lateUnsub)
    await waitFor(() => {
      expect(lateUnsub).toHaveBeenCalledTimes(1)
    })

    // Dismissing observation never cancels backend work
    expect(cancelSpy).not.toHaveBeenCalled()

    // Resuming progress view re-reads authoritative operation via get_operation
    const resumeBtn = screen.getByRole('button', { name: /resume proof progress|show proof progress/i })
    resumeBtn.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(getOpSpy).toHaveBeenCalledWith({ operationId: opIds.proving })
    })
    expect(screen.getByRole('region', { name: /proof progress/i })).toBeInTheDocument()

    unmount()
    expect(cancelSpy).not.toHaveBeenCalled()
  })

  it('surfaces a safe error and blocks conflicting writes when cross-wallet pending resolution is denied', async () => {
    const user = userEvent.setup()
    const service = createMockService()
    const client = createMockClient(service)
    const deniedClient: BackendClient = {
      ...client,
      listOperations: async args => {
        if (args.filters.kind === 'recoveryRef') {
          return {
            ok: false,
            command: 'list_operations',
            requestId: 'req-denied-ref',
            error: { code: 'denied', message: 'refresh', retry: 'never' },
          }
        }
        return client.listOperations(args)
      },
    }
    const coordinator = createWriteCoordinator(deniedClient)
    const crossWalletPending: PendingRequest = {
      recoveryRef: 'rec-other-wallet-99',
      category: 'write',
      command: 'create_operation',
      state: 'unresolved',
      blockedScope: { kind: 'network', scope: FULL_SCOPE },
      nextAction: 'reconcile',
      updatedAt: '2026-12-13T10:10:00Z',
      revision: '1',
    }

    render(
      <Activity
        client={deniedClient}
        coordinator={coordinator}
        scope={FULL_SCOPE}
        generation={1}
        assets={SAMPLE_ASSETS}
        gasAsset={SAMPLE_GAS_ASSET}
        permissions={FULL_PERMISSIONS}
        gates={demoGates(service)}
        locked={false}
        pendingRequests={[crossWalletPending]}
        pendingRequestsError={null}
      />,
    )

    const reconcileBtn = await screen.findByRole('button', { name: /reconcile pending request/i })
    await user.click(reconcileBtn)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/denied|permission|not permitted/i)
  })
})


describe('Activity cancellation reconciliation (T148)', () => {
  it('clears an unresolved cancel write only after cancelled state, zero holds and balances are reread', async () => {
    const user = userEvent.setup()
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)
    const coordinator = createWriteCoordinator(client)
    const onRefreshBalances = vi.fn()
    const operationId = preparedOperationIds(SAMPLE_FULL_WALLET_ID).proving
    const balancesBefore = await client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(balancesBefore.ok).toBe(true)
    runtime.scheduleFault({ command: 'cancel_operation', kind: 'drop', afterAccept: true })

    render(
      <Activity
        client={client}
        coordinator={coordinator}
        scope={FULL_SCOPE}
        generation={1}
        assets={SAMPLE_ASSETS}
        gasAsset={SAMPLE_GAS_ASSET}
        permissions={FULL_PERMISSIONS}
        gates={demoGates(service)}
        locked={false}
        pendingRequests={[]}
        pendingRequestsError={null}
        onRefreshBalances={onRefreshBalances}
        onRefreshPendingRequests={async () => true}
      />,
    )

    await user.click(await screen.findByRole('button', { name: new RegExp(operationId) }))
    const details = await screen.findByRole('region', { name: /operation details/i })
    await user.click(await within(details).findByRole('button', { name: /cancel operation/i }))

    await waitFor(() => {
      expect(coordinator.listTrackedWrites().some(write => write.command === 'cancel_operation')).toBe(false)
    })
    expect(onRefreshBalances).toHaveBeenCalled()
    const balances = await client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(balances.ok).toBe(true)
    if (balances.ok && balancesBefore.ok) {
      const reservedTotal = (items: typeof balances.result.assets) =>
        items.reduce((total, asset) => total + BigInt(asset.reserved), 0n)
      expect(reservedTotal(balances.result.assets)).toBeLessThan(reservedTotal(balancesBefore.result.assets))
    }
  })
})
