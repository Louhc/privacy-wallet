import { describe, expect, it } from 'vitest'
import type {
  Approval,
  Intent,
  Operation,
  Quote,
  Scope,
  Transaction,
} from '../../src/backend/client'
import { createMockRuntime } from '../../src/backend/mock/runtime'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import {
  SAMPLE_ASSET_SUSD,
  SAMPLE_CHAIN_ID,
  SAMPLE_GAS_ASSET_ID,
  SAMPLE_SHIELD_SPENDER,
  spenderAllowanceKey,
} from '../../src/backend/mock/fixtures/holdings'
import { SAMPLE_FULL_WALLET_ID } from '../../src/backend/mock/fixtures/wallets'

const SCOPE: Scope = { walletId: SAMPLE_FULL_WALLET_ID, chainId: SAMPLE_CHAIN_ID }
const ASSET_ID = SAMPLE_ASSET_SUSD.assetId
const ACCOUNT_ID = 'sample-acct-a'
const INITIAL_ALLOWANCE = '10000000'
const INITIAL_PUBLIC_BALANCE = '25000000'
const INITIAL_PENDING_DEPOSIT = '1000000'
const ROTATED_SPENDER = { kind: 'public' as const, chainId: SAMPLE_CHAIN_ID, value: 'sample-spender-rotated' }

function makeIntent(units: string): Extract<Intent, { kind: 'shield' }> {
  return {
    kind: 'shield',
    scope: SCOPE,
    assetId: ASSET_ID,
    units,
    accountId: ACCOUNT_ID,
    destination: { kind: 'private', chainId: SCOPE.chainId, value: 'sample-priv-addr-a' },
    spender: { ...SAMPLE_SHIELD_SPENDER },
  }
}

function setup() {
  const runtime = createMockRuntime()
  const service = createMockService({ runtime })
  const client = createMockClient(service)
  let seq = 0
  const key = () => ({ idempotencyKey: `shield-write-${++seq}` })

  async function estimate(intent = makeIntent('5000000')): Promise<Quote> {
    const reply = await client.estimateOperation({ intent })
    if (!reply.ok) throw new Error(`Expected an estimate, received ${reply.error.code}`)
    return reply.result
  }

  async function create(units: string): Promise<Operation> {
    const intent = makeIntent(units)
    const quote = await estimate(intent)
    const reply = await client.createOperation({ intent, confirmedQuote: quote }, key())
    if (!reply.ok) throw new Error(`Expected creation, received ${reply.error.code}`)
    return reply.result
  }

  function approve(
    operationId: string,
    approvalConsent: Approval,
    options?: { idempotencyKey?: string },
  ) {
    return client.approveOperationToken(
      { operationId, approvalConsent },
      options?.idempotencyKey !== undefined
        ? { idempotencyKey: options.idempotencyKey }
        : key(),
    )
  }

  function authorize(operationId: string) {
    return client.authorizeOperation({ operationId, authorizationInteraction: 'sample' }, key())
  }

  function submit(operationId: string) {
    return client.submitOperation({ operationId }, key())
  }

  async function current(operationId: string): Promise<Operation> {
    const reply = await client.getOperation({ operationId })
    if (!reply.ok) throw new Error(`Expected an operation snapshot, received ${reply.error.code}`)
    return reply.result
  }

  async function allowance(): Promise<string> {
    const balances = await client.getPublicBalances({
      scope: SCOPE,
      accountId: ACCOUNT_ID,
      spender: SAMPLE_SHIELD_SPENDER,
    })
    if (!balances.ok) throw new Error('Expected public balances')
    return balances.result.tokens.find(token => token.balance.assetId === ASSET_ID)!.allowance
  }

  async function transactions(operationId: string): Promise<Transaction[]> {
    const reply = await client.listTransactions({ scope: SCOPE, operationId, page: { limit: 10 } })
    if (!reply.ok) throw new Error('Expected transaction history')
    return reply.result.items
  }

  async function depositRow() {
    const balances = await client.getPrivateBalances({ scope: SCOPE })
    if (!balances.ok) throw new Error('Expected private balances')
    return balances.result.assets.find(row => row.assetId === ASSET_ID)!
  }

  function setAllowance(units: string, options?: { emitRefresh?: boolean }) {
    return service.setPublicAllowance(
      SCOPE, ACCOUNT_ID, SAMPLE_SHIELD_SPENDER, ASSET_ID, units, options,
    )
  }

  return {
    runtime, service, client, estimate, create, approve, authorize, submit,
    current, allowance, transactions, depositRow, setAllowance,
  }
}

describe('Shield allowance gating and separate approval/deposit transitions (T075)', () => {
  it('requests no approval at all when the current spender allowance already covers the amount', async () => {
    const { create, authorize, submit, transactions, allowance, depositRow } = setup()
    const operation = await create('5000000')

    expect(operation.quote.approval).toBeUndefined()
    expect(operation.state).toBe('created')
    expect(operation.allowedNext).toContain('authorize')
    expect(operation.allowedNext).not.toContain('approve')
    expect(operation.transactionIds).toEqual([])

    expect((await authorize(operation.operationId)).ok).toBe(true)
    expect((await submit(operation.operationId)).ok).toBe(true)

    const history = await transactions(operation.operationId)
    expect(history.map(tx => tx.role)).toEqual(['deposit'])
    expect(await allowance()).toBe('5000000')

    // The shielded amount is pending, never spendable, until the service says otherwise.
    const row = await depositRow()
    expect(row.pendingDeposit).toBe('6000000')
    expect(row.spendable).toBe('6000000')
  })

  it('requests only the necessary approval and keeps approval and deposit as separate transactions', async () => {
    const { create, approve, transactions, depositRow, allowance } = setup()
    const operation = await create('15000000')

    const required: Approval = {
      accountId: ACCOUNT_ID,
      spender: SAMPLE_SHIELD_SPENDER,
      assetId: ASSET_ID,
      units: '15000000',
    }
    expect(operation.quote.approval).toEqual(required)
    expect(operation.state).toBe('approvalRequired')
    expect(operation.allowedNext).toContain('approve')
    expect(operation.allowedNext).not.toContain('submit')
    expect(operation.transactionIds).toEqual([])

    // Consent to any other amount, account, asset or spender is refused without an effect.
    for (const wrong of [
      { ...required, units: '14000000' },
      { ...required, accountId: 'sample-acct-b' },
      { ...required, assetId: 'asset-seth' },
      {
        ...required,
        spender: {
          kind: 'public' as const,
          chainId: SCOPE.chainId,
          value: 'sample-spender-other',
        },
      },
    ]) {
      const refused = await approve(operation.operationId, wrong)
      expect(refused.ok).toBe(false)
      if (!refused.ok) expect(refused.error.code).toBe('changed')
    }
    expect(await transactions(operation.operationId)).toEqual([])

    // Explicit consent to the exact required terms accepts exactly one approval transaction.
    const accepted = await approve(operation.operationId, required, {
      idempotencyKey: 'shield-approval-consent',
    })
    expect(accepted.ok).toBe(true)
    if (!accepted.ok) throw new Error('Expected approval acceptance')
    expect(accepted.result.state).toBe('approving')
    expect(accepted.result.transactionIds).toHaveLength(1)

    const history = await transactions(operation.operationId)
    expect(history.map(tx => tx.role)).toEqual(['approval'])
    expect(history[0]!.state).toBe('pending')

    // An approval alone never moves funds into the private balance or spends an allowance.
    expect((await depositRow()).pendingDeposit).toBe(INITIAL_PENDING_DEPOSIT)
    expect(await allowance()).toBe(INITIAL_ALLOWANCE)

    // An identical replay returns the recorded logical outcome with no second transaction.
    const replay = await approve(operation.operationId, required, {
      idempotencyKey: 'shield-approval-consent',
    })
    expect(replay.ok).toBe(true)
    if (replay.ok) {
      expect(replay.result.operationId).toBe(operation.operationId)
      expect(replay.result.transactionIds).toEqual(accepted.result.transactionIds)
    }
    expect(await transactions(operation.operationId)).toHaveLength(1)

    // A second consent attempt under a new key cannot create a duplicate approval.
    const duplicate = await approve(operation.operationId, required)
    expect(duplicate.ok).toBe(false)
    if (!duplicate.ok) expect(duplicate.error.code).toBe('conflict')
  })

  it('blocks every deposit path until the approval is confirmed and the refreshed allowance suffices', async () => {
    const { create, approve, authorize, submit, service, transactions, allowance, depositRow, current } =
      setup()
    const operation = await create('15000000')
    expect((await approve(operation.operationId, operation.quote.approval!)).ok).toBe(true)

    // An unconfirmed approval never enables authorization or a deposit.
    expect((await authorize(operation.operationId)).ok).toBe(false)
    expect((await submit(operation.operationId)).ok).toBe(false)
    expect(await transactions(operation.operationId)).toHaveLength(1)
    expect((await depositRow()).pendingDeposit).toBe(INITIAL_PENDING_DEPOSIT)

    // A confirmed approval is still insufficient while the refreshed allowance is short.
    service.settleApprovalTransaction(operation.operationId, 'confirmed', { allowanceUnits: '0' })
    expect(await allowance()).toBe('0')
    expect((await authorize(operation.operationId)).ok).toBe(false)
    expect((await current(operation.operationId)).state).toBe('approving')

    // A sufficient refreshed allowance for the same account, asset and spender unblocks review.
    service.settleApprovalTransaction(operation.operationId, 'confirmed', {
      allowanceUnits: '15000000',
    })
    expect(await allowance()).toBe('15000000')
    const ready = await current(operation.operationId)
    expect(ready.state).toBe('awaitingAuthorization')
    expect(ready.allowedNext).toContain('authorize')
  })

  it('submits the deposit only after a confirmed approval and a sufficient refreshed allowance', async () => {
    const { create, approve, authorize, submit, service, transactions, allowance, depositRow } = setup()
    const operation = await create('15000000')
    expect((await approve(operation.operationId, operation.quote.approval!)).ok).toBe(true)

    service.settleApprovalTransaction(operation.operationId, 'confirmed', {
      allowanceUnits: '15000000',
    })
    const authorized = await authorize(operation.operationId)
    expect(authorized.ok).toBe(true)
    if (!authorized.ok) throw new Error('Expected authorization')
    expect(authorized.result.state).toBe('ready')

    const submitted = await submit(operation.operationId)
    expect(submitted.ok).toBe(true)

    const history = await transactions(operation.operationId)
    expect(history.map(tx => tx.role)).toEqual(['approval', 'deposit'])
    expect(history[0]!.state).toBe('confirmed')
    expect(await allowance()).toBe('0')
    expect((await depositRow()).pendingDeposit).toBe('16000000')
  })

  it('rechecks the allowance at submission and requires a new review when it drops', async () => {
    const { create, approve, authorize, submit, service, transactions, depositRow, setAllowance, current } =
      setup()
    const operation = await create('15000000')
    expect((await approve(operation.operationId, operation.quote.approval!)).ok).toBe(true)
    service.settleApprovalTransaction(operation.operationId, 'confirmed', {
      allowanceUnits: '15000000',
    })
    expect((await authorize(operation.operationId)).ok).toBe(true)

    setAllowance('0')
    const blocked = await submit(operation.operationId)
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) expect(blocked.error.code).toBe('changed')

    const snapshot = await current(operation.operationId)
    expect(snapshot.state).toBe('reviewRequired')
    expect(snapshot.allowedNext).not.toContain('submit')
    expect(await transactions(operation.operationId)).toHaveLength(1)
    expect((await depositRow()).pendingDeposit).toBe(INITIAL_PENDING_DEPOSIT)
  })

  it('reports a declined approval as its actual state and never proceeds with a deposit', async () => {
    const { create, approve, authorize, submit, service, transactions, depositRow, current } = setup()
    const operation = await create('15000000')
    service.setNextApprovalOutcome('declined')

    const declined = await approve(operation.operationId, operation.quote.approval!)
    expect(declined.ok).toBe(false)
    if (!declined.ok) expect(declined.error.code).toBe('declined')

    const snapshot = await current(operation.operationId)
    expect(snapshot.state).toBe('approvalRequired')
    expect(snapshot.allowedNext).not.toContain('approve')
    expect(snapshot.allowedNext).not.toContain('submit')
    expect(snapshot.allowedNext).not.toContain('authorize')

    expect(await transactions(operation.operationId)).toEqual([])
    expect((await authorize(operation.operationId)).ok).toBe(false)
    expect((await submit(operation.operationId)).ok).toBe(false)
    expect((await depositRow()).pendingDeposit).toBe(INITIAL_PENDING_DEPOSIT)
  })

  it('records a failed approval transaction and keeps the deposit blocked', async () => {
    const { create, approve, authorize, submit, service, transactions, depositRow, current } = setup()
    const operation = await create('15000000')
    expect((await approve(operation.operationId, operation.quote.approval!)).ok).toBe(true)

    service.settleApprovalTransaction(operation.operationId, 'failed')

    const snapshot = await current(operation.operationId)
    expect(snapshot.state).toBe('failed')
    expect(snapshot.allowedNext).toEqual(['refresh'])
    expect(snapshot.transactionIds).toHaveLength(1)

    const history = await transactions(operation.operationId)
    expect(history[0]!.role).toBe('approval')
    expect(history[0]!.state).toBe('failed')

    expect((await approve(operation.operationId, operation.quote.approval!)).ok).toBe(false)
    expect((await authorize(operation.operationId)).ok).toBe(false)
    expect((await submit(operation.operationId)).ok).toBe(false)
    expect((await depositRow()).pendingDeposit).toBe(INITIAL_PENDING_DEPOSIT)
  })

  it('keeps an uncertain approval unresolved with zero deposit effects until reconciliation', async () => {
    const { create, approve, authorize, submit, service, runtime, transactions, allowance, depositRow, current } =
      setup()
    const operation = await create('15000000')
    service.setNextApprovalOutcome('uncertain')

    // The reply is lost after the service accepted the approval request.
    runtime.scheduleFault({ command: 'approve_operation_token', kind: 'drop', afterAccept: true })
    const lost = await approve(operation.operationId, operation.quote.approval!)
    expect(lost.ok).toBe(false)
    if (!lost.ok) {
      expect(lost.error.code).toBe('unknownOutcome')
      expect(lost.error.retry).toBe('reconcile')
    }

    const history = await transactions(operation.operationId)
    expect(history.map(tx => tx.role)).toEqual(['approval'])
    expect(history[0]!.state).toBe('unknown')

    // Uncertainty blocks every conflicting write, including a repeated approval.
    const repeated = await approve(operation.operationId, operation.quote.approval!)
    expect(repeated.ok).toBe(false)
    if (!repeated.ok) expect(repeated.error.code).toBe('conflict')

    // No deposit is ever inferred from an unconfirmed approval.
    expect((await authorize(operation.operationId)).ok).toBe(false)
    expect((await submit(operation.operationId)).ok).toBe(false)
    expect((await depositRow()).pendingDeposit).toBe(INITIAL_PENDING_DEPOSIT)
    expect(await allowance()).toBe(INITIAL_ALLOWANCE)

    // Reconciliation reads the authoritative snapshot without repeating the write.
    const reconciled = await current(operation.operationId)
    expect(reconciled.state).toBe('approving')
    expect(reconciled.allowedNext).toEqual(['refresh'])
    expect(await transactions(operation.operationId)).toHaveLength(1)
  })

  it('waits for approval confirmation rather than assuming inclusion or a local timer', async () => {
    const { create, approve, authorize, service, runtime, current } = setup()
    const operation = await create('15000000')
    expect((await approve(operation.operationId, operation.quote.approval!)).ok).toBe(true)

    // Inclusion alone is not confirmation, even with a sufficient allowance.
    service.settleApprovalTransaction(operation.operationId, 'included', {
      allowanceUnits: '15000000',
    })
    expect((await current(operation.operationId)).state).toBe('approving')
    expect((await authorize(operation.operationId)).ok).toBe(false)

    // Advancing the service clock never confirms an approval on its own.
    runtime.advanceSeconds(30)
    expect((await current(operation.operationId)).state).toBe('approving')
    expect((await authorize(operation.operationId)).ok).toBe(false)

    service.settleApprovalTransaction(operation.operationId, 'confirmed', {
      allowanceUnits: '15000000',
    })
    expect((await current(operation.operationId)).state).toBe('awaitingAuthorization')
    expect((await authorize(operation.operationId)).ok).toBe(true)
  })

  it('rechecks the quote expiry before accepting approval consent', async () => {
    const { create, approve, runtime, current } = setup()
    const operation = await create('15000000')

    runtime.setNow(Date.parse(operation.quote.expiresAt) + 1000)
    const expired = await approve(operation.operationId, operation.quote.approval!)
    expect(expired.ok).toBe(false)
    if (!expired.ok) expect(expired.error.code).toBe('expired')

    const snapshot = await current(operation.operationId)
    expect(snapshot.state).toBe('reviewRequired')
    expect(snapshot.allowedNext).not.toContain('approve')
  })

  it('rechecks the current spender and blocks approval and deposit after a spender change', async () => {
    const { create, approve, authorize, submit, service, estimate, setAllowance, current, client } = setup()
    const operation = await create('15000000')

    service.setNetworkStatus(SCOPE.chainId, {
      chainId: SCOPE.chainId,
      available: true,
      height: '1005',
      shieldSpender: ROTATED_SPENDER,
      proofResources: [],
    })

    const rotated = await approve(operation.operationId, operation.quote.approval!)
    expect(rotated.ok).toBe(false)
    if (!rotated.ok) expect(rotated.error.code).toBe('changed')
    expect((await current(operation.operationId)).state).toBe('reviewRequired')

    // A sufficient allowance recorded for the previous spender cannot enable a deposit.
    setAllowance('15000000')
    expect((await authorize(operation.operationId)).ok).toBe(false)
    expect((await submit(operation.operationId)).ok).toBe(false)

    // Outstanding work must be reconciled before a new estimate for the rotated spender.
    const rotatedIntent: Extract<Intent, { kind: 'shield' }> = {
      ...makeIntent('15000000'),
      spender: ROTATED_SPENDER,
    }
    const blocked = await client.estimateOperation({ intent: rotatedIntent })
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) expect(blocked.error.code).toBe('conflict')

    expect((await client.cancelOperation({ operationId: operation.operationId }, {
      idempotencyKey: 'shield-cancel-rotated',
    })).ok).toBe(true)
    await client.getPrivateBalances({ scope: SCOPE })
    await client.getPublicBalances({ scope: SCOPE, accountId: ACCOUNT_ID, spender: ROTATED_SPENDER })

    const fresh = await estimate(rotatedIntent)
    if (fresh.intent.kind !== 'shield') throw new Error('Expected a Shield intent')
    expect(fresh.intent.spender.value).toBe(ROTATED_SPENDER.value)
    expect(fresh.quoteId).not.toBe(operation.quote.quoteId)
    expect(fresh.approval?.spender.value).toBe(ROTATED_SPENDER.value)
  })

  it('refuses an approval request that has become unnecessary', async () => {
    const { create, approve, setAllowance, transactions } = setup()
    const operation = await create('15000000')
    expect(operation.quote.approval).toBeDefined()

    // The allowance is raised before consent, so the reviewed approval is no longer required.
    setAllowance('15000000')
    const unnecessary = await approve(operation.operationId, operation.quote.approval!)
    expect(unnecessary.ok).toBe(false)
    if (!unnecessary.ok) expect(unnecessary.error.code).toBe('changed')
    expect(await transactions(operation.operationId)).toEqual([])
  })

  it('requires sufficient public funds, gas, a linked signer and current permission before Shield work', async () => {
    const { client, service } = setup()

    const overBalance = await client.estimateOperation({ intent: makeIntent('25000001') })
    expect(overBalance.ok).toBe(false)
    if (!overBalance.ok) expect(overBalance.error.code).toBe('insufficient')

    service.setPublicBalances({
      walletId: SCOPE.walletId,
      chainId: SCOPE.chainId,
      accountId: ACCOUNT_ID,
      gas: { chainId: SCOPE.chainId, assetId: SAMPLE_GAS_ASSET_ID, units: '1' },
      tokens: [
        {
          balance: { chainId: SCOPE.chainId, assetId: ASSET_ID, units: INITIAL_PUBLIC_BALANCE },
          allowancesBySpender: { [spenderAllowanceKey(SAMPLE_SHIELD_SPENDER)]: INITIAL_ALLOWANCE },
        },
      ],
      revision: 9n,
    })
    const noGas = await client.estimateOperation({ intent: makeIntent('5000000') })
    expect(noGas.ok).toBe(false)
    if (!noGas.ok) expect(noGas.error.code).toBe('insufficient')

    service.setPublicAccount(SCOPE.walletId, SCOPE.chainId, {
      kind: 'linked',
      accountId: ACCOUNT_ID,
      address: { kind: 'public', chainId: SCOPE.chainId, value: 'sample-pub-addr-a' },
      signerAvailable: false,
    })
    const noSigner = await client.estimateOperation({ intent: makeIntent('5000000') })
    expect(noSigner.ok).toBe(false)
    if (!noSigner.ok) expect(noSigner.error.code).toBe('unavailable')

    service.setWalletPermissions(SCOPE.walletId, ['view'])
    const denied = await client.estimateOperation({ intent: makeIntent('5000000') })
    expect(denied.ok).toBe(false)
    if (!denied.ok) expect(denied.error.code).toBe('denied')
  })
})
