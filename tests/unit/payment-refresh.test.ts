import { describe, expect, it, vi } from 'vitest'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import { preparedOperationIds } from '../../src/backend/mock/fixtures/operations'
import { SAMPLE_FULL_WALLET_ID } from '../../src/backend/mock/fixtures/wallets'
import { SAMPLE_CHAIN_ID } from '../../src/backend/mock/fixtures/holdings'
import { createOperationRefresh } from '../../src/session/refresh'

const scope = { walletId: SAMPLE_FULL_WALLET_ID, chainId: SAMPLE_CHAIN_ID }
const ids = preparedOperationIds(scope.walletId)

describe('Scoped operation refresh', () => {
  it('rechecks the operation if it changes while related balances are in flight', async () => {
    const service = createMockService()
    const client = createMockClient(service)
    const refresh = createOperationRefresh(client, scope, () => true)
    service.runtime.scheduleFault({ command: 'get_private_balances', kind: 'delay', releaseOnManual: true })
    const reading = refresh.read(ids.proving)
    await vi.waitFor(() => expect(service.runtime.pendingDelayedCount()).toBe(1))
    await client.cancelOperation({ operationId: ids.proving }, { idempotencyKey: 'cancel-during-read' })
    service.runtime.releaseNextDelayed()
    const current = await reading
    expect(current?.operation.state).toBe('cancelled')
    expect(current?.operation.reserved).toHaveLength(0)
  })

  it('reloads independent transactions, reservations, pending deposits and current allowance', async () => {
    const service = createMockService()
    const client = createMockClient(service)
    const refresh = createOperationRefresh(client, scope, () => true)
    const snapshot = await refresh.read(ids.multiTransaction)
    expect(snapshot?.transactions.map(t => t.role)).toEqual(['approval', 'deposit'])
    expect(snapshot?.privateBalances?.assets.some(row => BigInt(row.pendingDeposit) > 0n)).toBe(true)
    expect(snapshot?.publicBalances?.tokens.some(
      t => 'allowance' in t && typeof t.allowance === 'string' && BigInt(t.allowance) > 0n,
    )).toBe(true)
    const before = await refresh.read(ids.proving)
    await client.cancelOperation({ operationId: ids.proving }, { idempotencyKey: 'stop' })
    const after = await refresh.read(ids.proving)
    expect(after?.operation.state).toBe('cancelled')
    expect(after?.operation.reserved).toHaveLength(0)
    expect(after?.privateBalances?.revision).not.toEqual(before?.privateBalances?.revision)
  })

  it('blocks mixed scopes, missing transactions and late replies after session invalidation', async () => {
    const service = createMockService()
    const client = createMockClient(service)
    let active = true
    const refresh = createOperationRefresh(client, scope, () => active)
    const id = ids.multiTransaction
    const op = service.getOperationRecord(id)!
    service.setOperationRecord({ ...op, transactionIds: ['missing'] })
    expect(await refresh.read(id)).toBeNull()
    service.setOperationRecord(op)
    service.runtime.scheduleFault({ command: 'get_operation', kind: 'delay', releaseOnManual: true })
    const late = refresh.read(id)
    active = false
    service.runtime.releaseNextDelayed()
    expect(await late).toBeNull()
    const other = createOperationRefresh(client, { ...scope, walletId: 'other' }, () => true)
    expect(await other.read(id)).toBeNull()
  })

  it('does not regress to stale or conflicting equal revisions', async () => {
    const service = createMockService()
    const client = createMockClient(service)
    const refresh = createOperationRefresh(client, scope, () => true)
    const op = service.getOperationRecord(ids.multiTransaction)!
    expect((await refresh.read(op.operationId))?.operation.state).toBe('pending')
    service.setOperationRecord({ ...op, revision: op.revision - 1n, state: 'completed' })
    expect(await refresh.read(op.operationId)).toBeNull()
    service.setOperationRecord({ ...op, state: 'completed' })
    expect(await refresh.read(op.operationId)).toBeNull()
    service.setOperationRecord({ ...op, revision: op.revision + 1n, state: 'completed' })
    expect((await refresh.read(op.operationId))?.operation.state).toBe('completed')
  })
})
