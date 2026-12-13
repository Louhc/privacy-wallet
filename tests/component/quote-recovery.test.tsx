import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createWriteCoordinator, type Intent, type Quote } from '../../src/backend/client'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import { SAMPLE_ASSET_SUSD, SAMPLE_CHAIN_ID, SAMPLE_SHIELD_SPENDER } from '../../src/backend/mock/fixtures/holdings'
import { SAMPLE_FULL_WALLET_ID } from '../../src/backend/mock/fixtures/wallets'
import { createPaymentRecovery } from '../../src/session/recovery'
import { useQuote } from '../../src/features/payments/useQuote'

const scope = { walletId: SAMPLE_FULL_WALLET_ID, chainId: SAMPLE_CHAIN_ID }
const intent: Intent = {
  kind: 'shield', scope, units: '1000000', accountId: 'sample-acct-a',
  spender: SAMPLE_SHIELD_SPENDER, assetId: SAMPLE_ASSET_SUSD.assetId,
  destination: { kind: 'private', applicability: 'restricted', chainId: scope.chainId, value: 'sample-priv-addr-a' },
}

function setup() {
  const service = createMockService()
  const client = createMockClient(service)
  const coordinator = createWriteCoordinator(client)
  let active = true
  const recovery = createPaymentRecovery(client, coordinator, scope, () => active)
  const nowMs = () => service.runtime.nowMs()
  const hook = renderHook(({ draft, epoch }: { draft: Intent; epoch: number }) =>
    useQuote({ client, recovery, intent: draft, configEpoch: epoch, nowMs }),
  { initialProps: { draft: intent as Intent, epoch: 0 } })
  async function estimate(): Promise<Quote> {
    await act(async () => { await hook.result.current.estimate() })
    const quote = hook.result.current.quote
    if (!quote) throw new Error('Expected a quote')
    return quote
  }
  async function confirm(quote: Quote) {
    await act(async () => { await hook.result.current.confirm(quote) })
  }
  return { ...hook, estimate, confirm, service, client, coordinator, recovery,
    invalidate: () => { active = false; coordinator.maskOnLock() } }
}

describe('Session-bound quote consent and recovery', () => {
  it('refreshes a known operation and allowance from hints without repeating any write', async () => {
    const { client, service, estimate, confirm, result } = setup()
    await confirm(await estimate())
    await act(async () => { await result.current.authorize() })
    const write = vi.spyOn(client, 'write')
    await act(async () => {
      service.setPublicAllowance(scope, 'sample-acct-a', SAMPLE_SHIELD_SPENDER, intent.assetId, '0',
        { emitRefresh: true })
      service.runtime.emitRefresh('operations')
    })
    expect(result.current.snapshot?.operation.state).toBe('reviewRequired')
    const token = result.current.snapshot?.publicBalances?.tokens.find(
      t => t.balance.assetId === intent.assetId,
    )
    expect(token && 'allowance' in token ? token.allowance : undefined).toBe('0')
    expect(result.current.quote).toBeNull()
    expect(write).not.toHaveBeenCalled()
  })

  it('discards stale estimates and rejects edited, expired or superseded consent before dispatch', async () => {
    const { client, service, result, rerender, estimate, confirm } = setup()
    const write = vi.spyOn(client, 'write')
    const first = await estimate()
    await confirm({ ...first, net: { ...first.net, units: '1' } })
    expect(write).not.toHaveBeenCalled()
    rerender({ draft: { ...intent, units: '2' }, epoch: 0 })
    expect(result.current.quote).toBeNull()
    await confirm(first)
    const second = await estimate()
    service.runtime.setNow(second.expiresAt)
    await confirm(second)
    expect(result.current.quote).toBeNull()
    const third = await estimate()
    rerender({ draft: { ...intent, units: '2' }, epoch: 1 })
    await confirm(third)
    expect(write).not.toHaveBeenCalled()
    service.runtime.scheduleFault({ command: 'estimate_operation', kind: 'delay', releaseOnManual: true })
    let pending!: Promise<void>
    act(() => { pending = result.current.estimate() })
    rerender({ draft: intent, epoch: 2 })
    service.runtime.releaseNextDelayed()
    await act(async () => { await pending })
    expect(result.current.quote).toBeNull()
  })

  it('reuses only a matching original creation key and waits for all reads before unblocking', async () => {
    const { client, service, result, estimate, confirm, coordinator } = setup()
    const quote = await estimate()
    const write = vi.spyOn(client, 'write')
    service.runtime.scheduleFault({ command: 'create_operation', kind: 'drop', afterAccept: true })
    await confirm(quote)
    const key = coordinator.listTrackedWrites()[0]!.idempotencyKey
    const lookup = vi.spyOn(client, 'listOperations')
    service.runtime.scheduleFault({ command: 'list_operations', kind: 'delay', releaseOnManual: true })
    let pending!: Promise<void>
    act(() => { pending = result.current.reconcile() })
    await confirm(quote)
    expect(write).toHaveBeenCalledTimes(1)
    expect(lookup).toHaveBeenCalledWith({ scope, filters: { kind: 'creationKey', key }, page: { limit: 1 } })
    service.runtime.scheduleFault({ command: 'get_private_balances', kind: 'drop' })
    service.runtime.releaseNextDelayed()
    await act(async () => { await pending })
    expect(coordinator.listTrackedWrites()).toHaveLength(1)
    await act(async () => { await result.current.reconcile() })
    expect(coordinator.listTrackedWrites()).toHaveLength(0)
    expect(result.current.snapshot?.operation.quote.quoteId).toBe(quote.quoteId)
    expect(write).toHaveBeenCalledTimes(1)
  })

  it('keeps mismatched or absent receipts unresolved, including after a late lock', async () => {
    const { client, service, result, estimate, confirm, coordinator, invalidate } = setup()
    const quote = await estimate()
    service.runtime.scheduleFault({ command: 'create_operation', kind: 'drop' })
    await confirm(quote)
    await act(async () => { await result.current.reconcile() })
    const wrong = service.listOperationRecords()[0]!
    vi.spyOn(client, 'listOperations').mockResolvedValueOnce({
      ok: true, requestId: 'lookup', command: 'list_operations', result: { kind: 'found', operation: wrong },
    })
    await act(async () => { await result.current.reconcile() })
    expect(result.current.snapshot).toBeNull()
    expect(coordinator.listTrackedWrites()[0]?.status).toBe('unresolved')
    service.runtime.scheduleFault({ command: 'list_operations', kind: 'delay', releaseOnManual: true })
    await act(async () => {
      const read = result.current.reconcile()
      invalidate()
      service.runtime.releaseNextDelayed()
      await read
    })
    expect(result.current.snapshot).toBeNull()
  })

  it('requires fresh review and key after definitive rejection', async () => {
    const { client, service, result, estimate, confirm, coordinator } = setup()
    const quote = await estimate()
    const write = vi.spyOn(client, 'write')
    service.runtime.scheduleFault({ command: 'create_operation', kind: 'drop', afterAccept: true })
    service.setPublicAllowance(scope, 'sample-acct-a', SAMPLE_SHIELD_SPENDER, intent.assetId, '0')
    await confirm(quote)
    await act(async () => { await result.current.reconcile() })
    expect(result.current.quote).toBeNull()
    expect(coordinator.listTrackedWrites()).toHaveLength(0)
    await confirm(quote)
    expect(write).toHaveBeenCalledTimes(1)
    await confirm(await estimate())
    expect(write).toHaveBeenCalledTimes(2)
    expect(write.mock.calls[0]![2].idempotencyKey).not.toBe(write.mock.calls[1]![2].idempotencyKey)
  })

  it('blocks expired submission until confirmed cancellation and refreshed balances', async () => {
    const { client, service, result, estimate, confirm } = setup()
    const quote = await estimate()
    await confirm(quote)
    await act(async () => { await result.current.authorize() })
    const write = vi.spyOn(client, 'write')
    service.runtime.setNow(quote.expiresAt)
    await act(async () => { await result.current.submit(); await result.current.estimate() })
    expect(write).not.toHaveBeenCalled()
    expect(result.current.quote).toBeNull()
    await act(async () => { await result.current.reconcile() })
    expect(result.current.snapshot?.operation.state).toBe('reviewRequired')
    await act(async () => { await result.current.cancel() })
    expect(result.current.snapshot?.operation.state).toBe('cancelled')
    expect((await estimate()).quoteId).not.toBe(quote.quoteId)
  })

  it('rereads a known submission after reply loss and never repeats a broadcast', async () => {
    const { client, service, result, estimate, confirm, coordinator } = setup()
    await confirm(await estimate())
    await act(async () => { await result.current.authorize() })
    service.runtime.scheduleFault({ command: 'submit_operation', kind: 'drop', afterAccept: true })
    const write = vi.spyOn(client, 'write')
    const lookup = vi.spyOn(client, 'listOperations')
    await act(async () => { await result.current.submit() })
    expect(coordinator.listTrackedWrites()).toHaveLength(1)
    await act(async () => { await result.current.reconcile(); await result.current.submit() })
    expect(lookup).not.toHaveBeenCalled()
    expect(write).toHaveBeenCalledTimes(1)
    expect(result.current.snapshot?.transactions).toHaveLength(1)
    expect(result.current.snapshot?.operation.state).toBe('pending')
    expect(coordinator.listTrackedWrites()).toHaveLength(0)
  })
})
