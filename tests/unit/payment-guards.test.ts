import { describe, expect, it } from 'vitest'
import type { Intent, Operation, Scope } from '../../src/backend/client'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import { SAMPLE_ASSET_SUSD, SAMPLE_CHAIN_ID, SAMPLE_SHIELD_SPENDER } from '../../src/backend/mock/fixtures/holdings'
import { SAMPLE_FULL_WALLET_ID } from '../../src/backend/mock/fixtures/wallets'
import { preparedOperationIds } from '../../src/backend/mock/fixtures/operations'
import { updateOperationRecord } from '../../src/backend/mock/operations'

const scope: Scope = { walletId: SAMPLE_FULL_WALLET_ID, chainId: SAMPLE_CHAIN_ID }
const ids = preparedOperationIds(scope.walletId)
const assetId = SAMPLE_ASSET_SUSD.assetId
const shield: Extract<Intent, { kind: 'shield' }> = {
  kind: 'shield', scope, assetId, units: '1000000', accountId: 'sample-acct-a',
  spender: SAMPLE_SHIELD_SPENDER,
  destination: { kind: 'private', applicability: 'restricted', chainId: scope.chainId, value: 'sample-priv-addr-a' },
}

function setup() {
  const service = createMockService()
  const client = createMockClient(service)
  let seq = 0
  const key = () => ({ idempotencyKey: 'write-' + ++seq })
  const authorize = (operationId: string) => {
    const op = service.getOperationRecord(operationId)
    const purpose =
      op?.authorization.nextPurpose ??
      (op?.quote.intent.kind === 'shield' ? 'publicSign' : 'privateSpend')
    return client.authorizeOperation({
      operationId,
      authorizationInteraction: {
        kind: 'sample',
        purpose,
      },
    }, key())
  }
  async function create(intent: Intent = shield): Promise<Operation> {
    const estimate = await client.estimateOperation({ intent })
    if (!estimate.ok) throw new Error('Estimate rejected')
    for (const ref of estimate.result.resources) service.verifyArtifact(ref)
    const creation = await client.createOperation({ intent, confirmedQuote: estimate.result }, key())
    if (!creation.ok) throw new Error('Creation rejected')
    return creation.result
  }
  return { service, client, create, authorize, key }
}

describe('Shared mock execution guards', () => {
  it('requires a quote issued after cancellation even if an earlier estimate still has time left', async () => {
    const { client, create, key } = setup()
    const prior = await client.estimateOperation({ intent: shield })
    if (!prior.ok) throw new Error('Expected an estimate')
    const { operationId } = await create()
    await client.cancelOperation({ operationId }, key())
    await client.getPrivateBalances({ scope })
    await client.getPublicBalances({ scope, accountId: shield.accountId, spender: shield.spender })
    const stale = await client.createOperation({ intent: shield, confirmedQuote: prior.result }, key())
    expect(stale.ok).toBe(false)
    expect((await create()).quote.quoteId).not.toBe(prior.result.quoteId)
  })

  it('keeps separate approval and deposit records and rechecks the payment permission on replay', async () => {
    const { client, service, create, authorize, key } = setup()
    const intent = { ...shield, units: '15000000' }
    const { operationId } = await create(intent)
    service.recordTransaction({ transactionId: 'prior-approval', operationId, scope,
      source: 'local', value: { chainId: scope.chainId, assetId, units: intent.units },
      state: 'confirmed', role: 'approval', revision: '1' })
    service.setPublicAllowance(scope, intent.accountId, intent.spender, assetId, intent.units)
    service.setOperationRecord(updateOperationRecord(service.getOperationRecord(operationId)!, {
      state: 'awaitingAuthorization', authorization: { privateSpend: 'pending', publicSign: 'pending' },
    }, service.runtime.nowUtc()))
    await authorize(operationId)
    const submitKey = key()
    const sent = await client.submitOperation({ operationId }, submitKey)
    if (!sent.ok) throw new Error('Expected submission')
    expect(sent.result.transactionIds.map(id => service.getTransactionRecord(id)?.role))
      .toEqual(['approval', 'deposit'])
    service.setWalletPermissions(scope.walletId, ['view', 'submit'])
    expect((await client.submitOperation({ operationId }, submitKey)).ok).toBe(false)
  })

  it('checks actual funds, invented destinations and permissions before accepting work', async () => {
    const { client, service, key } = setup()
    for (const intent of [
      { ...shield, units: '25000001' },
      { ...shield, destination: { ...shield.destination, value: 'sample-pub-addr-b' } },
      { ...shield, accountId: 'sample-acct-b' },
    ]) {
      expect((await client.estimateOperation({ intent })).ok).toBe(false)
    }
    const est = await client.estimateOperation({ intent: shield })
    if (!est.ok) throw new Error('Expected a valid estimate')
    const args = { intent: shield, confirmedQuote: est.result }
    service.runtime.scheduleFault({ command: 'create_operation', kind: 'delay', releaseOnManual: true })
    const first = client.createOperation(args, key())
    service.setWalletPermissions(scope.walletId, ['view'])
    service.runtime.releaseNextDelayed()
    expect((await first).ok).toBe(false)
    expect(service.listOperationRecords().some(op => op.quote.quoteId === est.result.quoteId)).toBe(false)
  })

  it('prevents stale or duplicate consent and retains reservations through expiry until stop and refresh', async () => {
    const { client, service, create, key } = setup()
    service.completeSync(scope)
    const prepared = service.getOperationRecord(ids.proving)!
    for (const ref of prepared.quote.resources) service.verifyArtifact(ref)
    const op = await create(prepared.quote.intent)
    const args = { intent: op.quote.intent, confirmedQuote: op.quote }
    expect((await client.createOperation(args, key())).ok).toBe(false)
    service.reservePrivateFunds(scope, op.operationId, assetId, op.quote.intent.units)
    service.setOperationRecord(updateOperationRecord(service.getOperationRecord(op.operationId)!, {
      state: 'ready', authorization: { privateSpend: 'granted', publicSign: 'granted' }, reserved: prepared.reserved,
    }, service.runtime.nowUtc()))
    service.runtime.setNow(op.quote.expiresAt)
    const current = await client.getOperation({ operationId: op.operationId })
    if (!current.ok) throw new Error('Expected a current snapshot')
    expect(current.result.state).toBe('reviewRequired')
    expect(current.result.authorization.privateSpend).toBe('invalidated')
    expect(current.result.reserved).toHaveLength(1)
    const estimate = () => client.estimateOperation({ intent: op.quote.intent })
    expect((await estimate()).ok).toBe(false)
    expect((await client.cancelOperation({ operationId: op.operationId }, key())).ok).toBe(true)
    expect((await estimate()).ok).toBe(false)
    await client.getPrivateBalances({ scope })
    expect((await estimate()).ok).toBe(true)
  })

  it('requires explicit authorization and accounts once for pending Shield deposits', async () => {
    const { client, create, authorize, key, service } = setup()
    const { operationId } = await create()
    expect((await client.submitOperation({ operationId }, key())).ok).toBe(false)
    expect((await authorize(operationId)).ok).toBe(true)
    const submitKey = key()
    service.runtime.scheduleFault({ command: 'submit_operation', kind: 'drop', afterAccept: true })
    expect((await client.submitOperation({ operationId }, submitKey)).ok).toBe(false)
    const replay = await client.submitOperation({ operationId }, submitKey)
    if (!replay.ok) throw new Error('Expected original outcome')
    expect(replay.result.state).toBe('pending')
    expect(replay.result.transactionIds).toHaveLength(1)
    expect((await client.submitOperation({ operationId }, key())).ok).toBe(false)
    const balances = await client.getPrivateBalances({ scope })
    if (!balances.ok) throw new Error('Expected balances')
    const row = balances.result.assets.find(a => a.assetId === assetId)!
    expect(row.pendingDeposit).toBe('2000000')
    expect(row.spendable).toBe('6000000')
    const pub = await client.getPublicBalances({ scope, spender: shield.spender, accountId: shield.accountId })
    if (!pub.ok || !('spender' in pub.result)) throw new Error('Expected spender public balances')
    const token = pub.result.tokens.find(t => t.balance.assetId === assetId)
    expect(token && 'allowance' in token ? token.allowance : undefined).toBe('9000000')
  })

  it('requires both approval confirmation and current allowance and preserves approval history', async () => {
    const { client, service, create, authorize, key } = setup()
    const intent = { ...shield, units: '15000000' }
    const { operationId } = await create(intent)
    const transactionId = 'approval-test'
    service.recordTransaction({
      transactionId,
      operationId,
      scope,
      source: 'local',
      value: { chainId: scope.chainId, assetId, units: intent.units },
      state: 'pending',
      role: 'approval',
      revision: '1',
    })
    service.setOperationRecord(updateOperationRecord(service.getOperationRecord(operationId)!, {
      state: 'awaitingAuthorization', authorization: { privateSpend: 'pending', publicSign: 'pending' },
    }, service.runtime.nowUtc()))
    service.setPublicAllowance(scope, intent.accountId, intent.spender, assetId, intent.units)
    expect((await authorize(operationId)).ok).toBe(false)
    service.updateTransactionState(transactionId, { state: 'confirmed' })
    expect((await authorize(operationId)).ok).toBe(true)
    service.setPublicAllowance(scope, intent.accountId, intent.spender, assetId, '0')
    expect((await client.submitOperation({ operationId }, key())).ok).toBe(false)
    const cancelled = await client.cancelOperation({ operationId }, key())
    if (!cancelled.ok) throw new Error('Expected confirmed cancellation')
    expect(cancelled.result.transactionIds).toEqual([transactionId])
    expect(service.getTransactionRecord(transactionId)?.state).toBe('confirmed')
  })

  it('invalidates authorization on changed service terms and accepts a newer reversal after completion', async () => {
    const { client, service, create, authorize, key } = setup()
    const { operationId, quote } = await create()
    await authorize(operationId)
    const record = service.getQuoteRecord(quote.quoteId)!
    record.quote.fees[0]!.value.units = '2'
    service.setQuoteRecord(record)
    expect((await client.submitOperation({ operationId }, key())).ok).toBe(false)
    expect(service.getOperationRecord(operationId)?.authorization.publicSign).toBe('invalidated')
    const pending = service.getOperationRecord(ids.multiTransaction)!
    const completed = updateOperationRecord(pending, { state: 'completed' }, service.runtime.nowUtc())
    service.setOperationRecord(completed)
    service.reverseTransaction(pending.transactionIds[1]!)
    const next = await client.getOperation({ operationId: pending.operationId })
    if (!next.ok) throw new Error('Expected reversal')
    expect(next.result.state).toBe('reversed')
    expect(BigInt(next.result.revision)).toBeGreaterThan(completed.revision)
  })

  it.each(['transfer', 'unshield'] as const)('checks proof prerequisites and holds uncertain %s funds', async kind => {
    const { client, service, create, authorize, key } = setup()
    const prepared = service.getOperationRecord(ids.proving)!
    service.completeSync(scope)
    for (const ref of prepared.quote.resources) service.verifyArtifact(ref)
    const intent: Intent = kind === 'transfer'
      ? { kind, scope, assetId, units: '1000000', method: 'broadcaster', destination: shield.destination }
      : { kind, scope, assetId, units: '1000000', method: 'selfRelay',
          destination: { kind: 'public', chainId: scope.chainId, value: 'sample-pub-addr-b' } }
    const { operationId, quote } = await create(intent)
    expect((await authorize(operationId)).ok).toBe(false)
    service.reservePrivateFunds(scope, operationId, assetId, intent.units)
    service.setOperationRecord(updateOperationRecord(service.getOperationRecord(operationId)!, {
      state: 'awaitingAuthorization',
      authorization: kind === 'transfer'
        ? { privateSpend: 'pending', publicSign: 'notRequired', nextPurpose: 'privateSpend' }
        : { privateSpend: 'pending', publicSign: 'pending', nextPurpose: 'privateSpend' },
      reserved: prepared.reserved,
    }, service.runtime.nowUtc()))
    expect((await authorize(operationId)).ok).toBe(true)
    if (kind === 'unshield') {
      expect((await client.submitOperation({ operationId }, key())).ok).toBe(false)
      expect((await authorize(operationId)).ok).toBe(true)
    }
    const ref = quote.resources.at(-1)!
    service.failArtifact(ref, true)
    expect((await client.submitOperation({ operationId }, key())).ok).toBe(false)
    service.verifyArtifact(ref)
    service.setNextSubmissionOutcome('uncertain')
    const submitted = await client.submitOperation({ operationId }, key())
    if (!submitted.ok) throw new Error('Expected a submission snapshot')
    expect(submitted.result.state).toBe('uncertain')
    expect(service.getTransactionRecord(submitted.result.transactionIds[0]!)?.state).toBe('unknown')
    expect((await client.cancelOperation({ operationId }, key())).ok).toBe(false)
    expect(service.getPrivateReservations(scope).some(r => r.operationId === operationId)).toBe(true)
    expect((await client.estimateOperation({ intent })).ok).toBe(false)
  })
})
