import type { Id, Intent, Scope, Transaction, UInt } from '../../client'
import {
  createOperationRecord,
  type MockOperationRecord,
} from '../operations'
import { createQuoteRecord } from '../quotes'
import {
  SAMPLE_ASSET_SETH,
  SAMPLE_ASSET_SUSD,
  SAMPLE_CHAIN_ID,
  SAMPLE_COMMON_PROOF_RESOURCES,
  SAMPLE_SHIELD_SPENDER,
  type MockReservationRecord,
} from './holdings'
import type { MockWalletRecord } from './wallets'

export interface PreparedOperationIds {
  readonly proving: Id
  readonly unknownOutcome: Id
  readonly emptyTransaction: Id
  readonly multiTransaction: Id
  readonly replacement: Id
  readonly reversed: Id
}

export interface PreparedTransactionIds {
  readonly unknownOutcome: Id
  readonly multiApproval: Id
  readonly multiDeposit: Id
  readonly replacementOriginal: Id
  readonly replacementSuccessor: Id
  readonly reversed: Id
}

export interface PreparedOperationsBundle {
  readonly operations: MockOperationRecord[]
  readonly transactions: Transaction[]
  readonly reservations: MockReservationRecord[]
}

export function preparedOperationIds(walletId: Id): PreparedOperationIds {
  return {
    // Matches the 1 SUSD prepared reservation in fixtures/holdings.ts
    proving: `op-prepared-res-${walletId}`,
    unknownOutcome: `op-prepared-unknown-${walletId}`,
    emptyTransaction: `op-prepared-empty-${walletId}`,
    multiTransaction: `op-prepared-multi-${walletId}`,
    replacement: `op-prepared-replacement-${walletId}`,
    reversed: `op-prepared-reversed-${walletId}`,
  }
}

export function preparedTransactionIds(walletId: Id): PreparedTransactionIds {
  return {
    unknownOutcome: `tx-prepared-unknown-${walletId}`,
    multiApproval: `tx-prepared-approval-${walletId}`,
    multiDeposit: `tx-prepared-deposit-${walletId}`,
    replacementOriginal: `tx-prepared-orig-${walletId}`,
    replacementSuccessor: `tx-prepared-repl-${walletId}`,
    reversed: `tx-prepared-rev-${walletId}`,
  }
}

function mustQuote(
  quoteId: Id,
  intent: Intent,
  nowMs: number,
  options?: { currentAllowance?: UInt },
) {
  const created = createQuoteRecord({
    quoteId,
    intent,
    nowMs,
    commonProofResources: SAMPLE_COMMON_PROOF_RESOURCES,
    ...(options?.currentAllowance !== undefined
      ? { currentAllowance: options.currentAllowance }
      : {}),
  })
  if ('code' in created) {
    throw new Error(`Failed to construct prepared fixture quote ${quoteId}: ${created.code}`)
  }
  return created.quote
}

export interface PreparedWalletOperationsOptions {
  walletId: Id
  chainId?: UInt
  accountId: Id
  nowMs: number
}

/**
 * Builds deterministic prepared operation and transaction examples for a full sample wallet:
 * 1. Proving operation (`op-prepared-res-<walletId>`) holding 1 SUSD reservation (matches holdings.ts).
 * 2. Unknown-outcome broadcast (`op-prepared-unknown-<walletId>`) holding 0.25 SETH reservation + unknown tx.
 * 3. Empty-transaction ready operation (`op-prepared-empty-<walletId>`) with zero transactions.
 * 4. Multi-transaction Shield (`op-prepared-multi-<walletId>`) with separate confirmed approval & pending deposit txs.
 * 5. Replacement Unshield (`op-prepared-replacement-<walletId>`) preserving replaced original linked to successor tx.
 * 6. Reversed Transfer (`op-prepared-reversed-<walletId>`) where a newer authoritative reversal supersedes completion.
 */
export function createPreparedWalletOperations(
  options: PreparedWalletOperationsOptions,
): PreparedOperationsBundle {
  const chainId = options.chainId ?? SAMPLE_CHAIN_ID
  const scope: Scope = { walletId: options.walletId, chainId }
  const nowUtc = new Date(options.nowMs).toISOString()
  const opIds = preparedOperationIds(options.walletId)
  const txIds = preparedTransactionIds(options.walletId)

  // 1. Prepared proving transfer with 1 SUSD scoped reservation
  const provingQuote = mustQuote(
    `quote-prepared-proving-${options.walletId}`,
    {
      kind: 'transfer',
      scope,
      assetId: SAMPLE_ASSET_SUSD.assetId,
      units: '1000000',
      destination: {
        kind: 'private',
        applicability: 'restricted',
        chainId,
        value: 'sample-priv-addr-b',
      },
      method: 'broadcaster',
    },
    options.nowMs,
  )
  const provingOp = createOperationRecord({
    operationId: opIds.proving,
    quote: provingQuote,
    nowUtc,
    state: 'proving',
    allowedNext: ['cancel', 'refresh'],
    authorization: { privateSpend: 'granted', publicSign: 'notRequired' },
    reserved: [
      {
        chainId,
        assetId: SAMPLE_ASSET_SUSD.assetId,
        units: '1000000',
      },
    ],
    transactionIds: [],
    progress: { stage: 'proving', sequence: '2', percent: 45 },
    revision: 2n,
    broadcastAttempted: false,
  })

  // 2. Prepared unknown-outcome broadcast unshield with retained 0.25 SETH scoped reservation
  const unknownUnits: UInt = '250000000000000000'
  const unknownQuote = mustQuote(
    `quote-prepared-unknown-${options.walletId}`,
    {
      kind: 'unshield',
      scope,
      assetId: SAMPLE_ASSET_SETH.assetId,
      units: unknownUnits,
      destination: {
        kind: 'public',
        chainId,
        value: 'sample-pub-addr-unknown-dest',
      },
      method: 'selfRelay',
    },
    options.nowMs,
  )
  const unknownOp = createOperationRecord({
    operationId: opIds.unknownOutcome,
    quote: unknownQuote,
    nowUtc,
    state: 'uncertain',
    allowedNext: ['refresh'],
    authorization: { privateSpend: 'granted', publicSign: 'granted' },
    reserved: [
      {
        chainId,
        assetId: SAMPLE_ASSET_SETH.assetId,
        units: unknownUnits,
      },
    ],
    transactionIds: [txIds.unknownOutcome],
    revision: 3n,
    broadcastAttempted: true,
  })
  const unknownTx: Transaction = {
    transactionId: txIds.unknownOutcome,
    operationId: opIds.unknownOutcome,
    scope: structuredClone(scope),
    source: 'local',
    role: 'unshield',
    value: structuredClone(unknownQuote.net),
    state: 'unknown',
    revision: '1',
  }

  // 3. Prepared empty-transaction operation (zero transactions is valid)
  const emptyQuote = mustQuote(
    `quote-prepared-empty-${options.walletId}`,
    {
      kind: 'transfer',
      scope,
      assetId: SAMPLE_ASSET_SUSD.assetId,
      units: '500000',
      destination: {
        kind: 'private',
        applicability: 'restricted',
        chainId,
        value: 'sample-priv-addr-b',
      },
      method: 'selfRelay',
    },
    options.nowMs,
  )
  const emptyOp = createOperationRecord({
    operationId: opIds.emptyTransaction,
    quote: emptyQuote,
    nowUtc,
    state: 'ready',
    allowedNext: ['submit', 'cancel', 'refresh'],
    authorization: { privateSpend: 'granted', publicSign: 'granted' },
    reserved: [],
    transactionIds: [],
    revision: 2n,
    broadcastAttempted: false,
  })

  // 4. Prepared multi-transaction Shield (independent confirmed approval + pending deposit)
  const multiQuote = mustQuote(
    `quote-prepared-multi-${options.walletId}`,
    {
      kind: 'shield',
      scope,
      assetId: SAMPLE_ASSET_SUSD.assetId,
      units: '12000000',
      accountId: options.accountId,
      destination: {
        kind: 'private',
        applicability: 'restricted',
        chainId,
        value: 'sample-priv-addr-a',
      },
      spender: { ...SAMPLE_SHIELD_SPENDER, chainId },
    },
    options.nowMs,
    { currentAllowance: '0' },
  )
  const multiOp = createOperationRecord({
    operationId: opIds.multiTransaction,
    quote: multiQuote,
    nowUtc,
    state: 'pending',
    allowedNext: ['refresh'],
    authorization: { privateSpend: 'notRequired', publicSign: 'granted' },
    reserved: [],
    transactionIds: [txIds.multiApproval, txIds.multiDeposit],
    revision: 4n,
    broadcastAttempted: true,
  })
  const multiApprovalTx: Transaction = {
    transactionId: txIds.multiApproval,
    operationId: opIds.multiTransaction,
    scope: structuredClone(scope),
    source: 'local',
    role: 'approval',
    value: {
      chainId,
      assetId: SAMPLE_ASSET_SUSD.assetId,
      units: '12000000',
    },
    state: 'confirmed',
    hash: `sample-hash-approval-${options.walletId}`,
    confirmations: '12',
    revision: '2',
  }
  const multiDepositTx: Transaction = {
    transactionId: txIds.multiDeposit,
    operationId: opIds.multiTransaction,
    scope: structuredClone(scope),
    source: 'local',
    role: 'deposit',
    value: structuredClone(multiQuote.net),
    state: 'pending',
    hash: `sample-hash-deposit-${options.walletId}`,
    confirmations: '0',
    revision: '1',
  }

  // 5. Prepared replacement unshield (original preserved as 'replaced' linked to successor)
  const replacementQuote = mustQuote(
    `quote-prepared-replacement-${options.walletId}`,
    {
      kind: 'unshield',
      scope,
      assetId: SAMPLE_ASSET_SUSD.assetId,
      units: '750000',
      destination: {
        kind: 'public',
        chainId,
        value: 'sample-pub-addr-repl-dest',
      },
      method: 'broadcaster',
    },
    options.nowMs,
  )
  const replacementOp = createOperationRecord({
    operationId: opIds.replacement,
    quote: replacementQuote,
    nowUtc,
    state: 'pending',
    allowedNext: ['refresh'],
    authorization: { privateSpend: 'granted', publicSign: 'granted' },
    reserved: [],
    transactionIds: [txIds.replacementOriginal, txIds.replacementSuccessor],
    revision: 4n,
    broadcastAttempted: true,
  })
  const replacementOrigTx: Transaction = {
    transactionId: txIds.replacementOriginal,
    operationId: opIds.replacement,
    scope: structuredClone(scope),
    source: 'local',
    role: 'unshield',
    value: structuredClone(replacementQuote.net),
    state: 'replaced',
    hash: `sample-hash-orig-${options.walletId}`,
    replacementId: txIds.replacementSuccessor,
    revision: '2',
  }
  const replacementSuccTx: Transaction = {
    transactionId: txIds.replacementSuccessor,
    operationId: opIds.replacement,
    scope: structuredClone(scope),
    source: 'local',
    role: 'unshield',
    value: structuredClone(replacementQuote.net),
    state: 'included',
    hash: `sample-hash-repl-${options.walletId}`,
    confirmations: '1',
    revision: '1',
  }

  // 6. Prepared reversed transfer (newer authoritative reversal superseding prior completion)
  const reversedQuote = mustQuote(
    `quote-prepared-reversed-${options.walletId}`,
    {
      kind: 'transfer',
      scope,
      assetId: SAMPLE_ASSET_SUSD.assetId,
      units: '400000',
      destination: {
        kind: 'private',
        applicability: 'restricted',
        chainId,
        value: 'sample-priv-addr-b',
      },
      method: 'broadcaster',
    },
    options.nowMs,
  )
  const reversedOp = createOperationRecord({
    operationId: opIds.reversed,
    quote: reversedQuote,
    nowUtc,
    state: 'reversed',
    allowedNext: ['refresh'],
    authorization: { privateSpend: 'granted', publicSign: 'granted' },
    reserved: [],
    transactionIds: [txIds.reversed],
    revision: 5n,
    broadcastAttempted: true,
  })
  const reversedTx: Transaction = {
    transactionId: txIds.reversed,
    operationId: opIds.reversed,
    scope: structuredClone(scope),
    source: 'local',
    role: 'transfer',
    value: structuredClone(reversedQuote.net),
    state: 'reversed',
    hash: `sample-hash-rev-${options.walletId}`,
    confirmations: '0',
    revision: '4',
  }

  const reservations: MockReservationRecord[] = [
    {
      operationId: opIds.proving,
      walletId: options.walletId,
      chainId,
      assetId: SAMPLE_ASSET_SUSD.assetId,
      units: '1000000',
    },
    {
      operationId: opIds.unknownOutcome,
      walletId: options.walletId,
      chainId,
      assetId: SAMPLE_ASSET_SETH.assetId,
      units: unknownUnits,
    },
  ]

  return {
    operations: [provingOp, unknownOp, emptyOp, multiOp, replacementOp, reversedOp],
    transactions: [
      unknownTx,
      multiApprovalTx,
      multiDepositTx,
      replacementOrigTx,
      replacementSuccTx,
      reversedTx,
    ],
    reservations,
  }
}

export function createDefaultOperationsFixtures(
  wallets: readonly MockWalletRecord[],
  nowMs: number,
): PreparedOperationsBundle {
  const operations: MockOperationRecord[] = []
  const transactions: Transaction[] = []
  const reservations: MockReservationRecord[] = []

  for (const wallet of wallets) {
    if (wallet.accountId === undefined) continue
    const bundle = createPreparedWalletOperations({
      walletId: wallet.walletId,
      accountId: wallet.accountId,
      nowMs,
    })
    operations.push(...bundle.operations)
    transactions.push(...bundle.transactions)
    reservations.push(...bundle.reservations)
  }

  return { operations, transactions, reservations }
}
