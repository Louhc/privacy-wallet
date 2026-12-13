import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Intent, Operation, Scope, Transaction } from '../../src/backend/client'
import { createMockRuntime } from '../../src/backend/mock/runtime'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import {
  SAMPLE_ASSET_SETH,
  SAMPLE_ASSET_SUSD,
  SAMPLE_AVAILABLE_NETWORK_STATUS,
  SAMPLE_CHAIN_ID,
  SAMPLE_COMMON_PROOF_RESOURCES,
  SAMPLE_GAS_ASSET_ID,
  SAMPLE_SHIELD_SPENDER,
} from '../../src/backend/mock/fixtures/holdings'
import {
  preparedOperationIds,
  preparedTransactionIds,
} from '../../src/backend/mock/fixtures/operations'
import {
  SAMPLE_FULL_WALLET_ID,
  SAMPLE_VIEW_ONLY_WALLET_ID,
} from '../../src/backend/mock/fixtures/wallets'
import {
  attachTransactionToOperation,
  createOperationRecord,
  fromOperationSnapshot,
  toOperationSnapshot,
  updateOperationRecord,
  validateOperationSnapshot,
} from '../../src/backend/mock/operations'
import {
  areIntentsEqual,
  areQuotesEqual,
  buildNetworkConfigFingerprint,
  createQuoteRecord,
  isQuoteExpired,
  SAMPLE_TRANSFER_PROOF_RESOURCE,
  SAMPLE_UNSHIELD_PROOF_RESOURCE,
  validateIntent,
} from '../../src/backend/mock/quotes'

const FULL_SCOPE: Scope = {
  walletId: SAMPLE_FULL_WALLET_ID,
  chainId: SAMPLE_CHAIN_ID,
}

const VIEW_ONLY_SCOPE: Scope = {
  walletId: SAMPLE_VIEW_ONLY_WALLET_ID,
  chainId: SAMPLE_CHAIN_ID,
}

describe('Quote records, operation snapshots, prepared fixtures, transactions, and operation queries (T060-T064)', () => {
  it('builds exact canonical quotes with tagged destinations, itemized fees, UTC expiry, conditional approval, and scoped resources (T060)', () => {
    const nowMs = Date.parse('2026-12-12T12:00:00Z')

    // 1. Shield with sufficient allowance omits approval
    const shieldIntent: Extract<Intent, { kind: 'shield' }> = {
      kind: 'shield',
      scope: FULL_SCOPE,
      assetId: SAMPLE_ASSET_SUSD.assetId,
      units: '5000000',
      accountId: 'sample-acct-a',
      destination: { kind: 'private', applicability: 'restricted', chainId: SAMPLE_CHAIN_ID, value: 'sample-priv-addr-a' },
      spender: { ...SAMPLE_SHIELD_SPENDER },
    }
    const shieldNoApproval = createQuoteRecord({
      quoteId: 'q-shield-1',
      intent: shieldIntent,
      nowMs,
      currentAllowance: '10000000',
      commonProofResources: SAMPLE_COMMON_PROOF_RESOURCES,
    })
    expect('code' in shieldNoApproval).toBe(false)
    if ('code' in shieldNoApproval) throw new Error('expected quote record')
    expect('approval' in shieldNoApproval.quote).toBe(false)
    expect(shieldNoApproval.quote.resources).toEqual([])
    expect(shieldNoApproval.quote.net).toEqual({
      chainId: SAMPLE_CHAIN_ID,
      assetId: SAMPLE_ASSET_SUSD.assetId,
      units: '5000000',
    })
    expect(shieldNoApproval.quote.fees).toEqual([
      {
        category: 'gas',
        value: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_GAS_ASSET_ID, units: '210000000000000' },
        payer: { kind: 'publicAccount', accountId: 'sample-acct-a' },
        treatment: 'additional',
      },
    ])
    expect(isQuoteExpired(shieldNoApproval.quote, nowMs)).toBe(false)
    expect(isQuoteExpired(shieldNoApproval.quote, shieldNoApproval.expiresAtMs)).toBe(true)

    // 2. Shield with insufficient allowance includes approval terms and approval gas fee
    const shieldApproval = createQuoteRecord({
      quoteId: 'q-shield-2',
      intent: { ...shieldIntent, units: '15000000' },
      nowMs,
      currentAllowance: '10000000',
    })
    expect('code' in shieldApproval).toBe(false)
    if ('code' in shieldApproval) throw new Error('expected quote record')
    expect(shieldApproval.quote.approval).toEqual({
      accountId: 'sample-acct-a',
      spender: SAMPLE_SHIELD_SPENDER,
      assetId: SAMPLE_ASSET_SUSD.assetId,
      units: '15000000',
    })
    expect(shieldApproval.quote.fees.some(f => f.category === 'approval')).toBe(true)

    // 3. Transfer broadcaster includes common + transfer-specific scoped resources and exact BigInt net deduction
    const transferIntent: Extract<Intent, { kind: 'transfer' }> = {
      kind: 'transfer',
      scope: FULL_SCOPE,
      assetId: SAMPLE_ASSET_SETH.assetId,
      units: '9007199254740993',
      destination: { kind: 'private', applicability: 'restricted', chainId: SAMPLE_CHAIN_ID, value: 'sample-priv-addr-b' },
      method: 'broadcaster',
    }
    const transferQuote = createQuoteRecord({
      quoteId: 'q-transfer-1',
      intent: transferIntent,
      nowMs,
      commonProofResources: SAMPLE_COMMON_PROOF_RESOURCES,
    })
    expect('code' in transferQuote).toBe(false)
    if ('code' in transferQuote) throw new Error('expected transfer quote')
    expect(transferQuote.quote.net.units).toBe('9007199254739993')
    expect(transferQuote.quote.resources).toEqual([
      {
        scope: FULL_SCOPE,
        resourceId: SAMPLE_COMMON_PROOF_RESOURCES[0]!.resourceId,
        version: SAMPLE_COMMON_PROOF_RESOURCES[0]!.version,
      },
      {
        scope: FULL_SCOPE,
        resourceId: SAMPLE_TRANSFER_PROOF_RESOURCE.resourceId,
        version: SAMPLE_TRANSFER_PROOF_RESOURCE.version,
      },
    ])

    // 4. Unshield selfRelay includes common + unshield-specific scoped resources and separate gas fee
    const unshieldIntent: Extract<Intent, { kind: 'unshield' }> = {
      kind: 'unshield',
      scope: FULL_SCOPE,
      assetId: SAMPLE_ASSET_SUSD.assetId,
      units: '1',
      destination: { kind: 'public', chainId: SAMPLE_CHAIN_ID, value: 'sample-pub-addr-1' },
      method: 'selfRelay',
    }
    const unshieldQuote = createQuoteRecord({
      quoteId: 'q-unshield-1',
      intent: unshieldIntent,
      nowMs,
      commonProofResources: SAMPLE_COMMON_PROOF_RESOURCES,
    })
    expect('code' in unshieldQuote).toBe(false)
    if ('code' in unshieldQuote) throw new Error('expected unshield quote')
    expect(unshieldQuote.quote.net.units).toBe('1')
    expect(unshieldQuote.quote.resources).toContainEqual({
      scope: FULL_SCOPE,
      resourceId: SAMPLE_UNSHIELD_PROOF_RESOURCE.resourceId,
      version: SAMPLE_UNSHIELD_PROOF_RESOURCE.version,
    })

    // 5. Rejects invalid amounts, wrong chain destinations, and detects quote/config changes
    expect(validateIntent({ ...transferIntent, units: '0' })?.code).toBe('invalid')
    expect(
      validateIntent({
        ...unshieldIntent,
        destination: { kind: 'public', chainId: '2002', value: 'wrong-chain' },
      })?.code,
    ).toBe('invalid')
    expect(areIntentsEqual(transferIntent, structuredClone(transferIntent))).toBe(true)
    expect(areQuotesEqual(transferQuote.quote, structuredClone(transferQuote.quote))).toBe(true)
    expect(
      areQuotesEqual(transferQuote.quote, {
        ...structuredClone(transferQuote.quote),
        net: { ...transferQuote.quote.net, units: '1' },
      }),
    ).toBe(false)

    const fpA = buildNetworkConfigFingerprint({
      ...SAMPLE_AVAILABLE_NETWORK_STATUS,
      available: true,
      shieldSpender: SAMPLE_SHIELD_SPENDER,
      proofResources: [...SAMPLE_COMMON_PROOF_RESOURCES],
    })
    const fpB = buildNetworkConfigFingerprint({
      ...SAMPLE_AVAILABLE_NETWORK_STATUS,
      available: true,
      shieldSpender: { kind: 'public', chainId: SAMPLE_CHAIN_ID, value: 'other-spender' },
      proofResources: [...SAMPLE_COMMON_PROOF_RESOURCES],
    })
    expect(fpA).not.toBe(fpB)
  })

  it('maintains authoritative operation snapshots with numeric revisions, optional progress, and deduplicated transaction IDs (T061)', () => {
    const nowMs = Date.parse('2026-12-12T12:00:00Z')
    const nowUtc = new Date(nowMs).toISOString()
    const quoteRes = createQuoteRecord({
      quoteId: 'q-op-1',
      intent: {
        kind: 'transfer',
        scope: FULL_SCOPE,
        assetId: SAMPLE_ASSET_SUSD.assetId,
        units: '1000000',
        destination: { kind: 'private', applicability: 'restricted', chainId: SAMPLE_CHAIN_ID, value: 'sample-priv-addr-b' },
        method: 'broadcaster',
      },
      nowMs,
      commonProofResources: SAMPLE_COMMON_PROOF_RESOURCES,
    })
    if ('code' in quoteRes) throw new Error('expected quote')

    const created = createOperationRecord({
      operationId: 'op-unit-1',
      quote: quoteRes.quote,
      nowUtc,
    })
    const snap1 = toOperationSnapshot(created)
    expect(snap1.state).toBe('created')
    expect(snap1.revision).toBe('1')
    expect(snap1.transactionIds).toEqual([])
    expect(snap1.allowedNext).toEqual(['authorize', 'cancel', 'refresh'])
    expect(snap1.authorization).toEqual({
      privateSpend: 'none',
      publicSign: 'notRequired',
      nextPurpose: 'privateSpend',
    })
    expect('progress' in snap1).toBe(false)
    expect(validateOperationSnapshot(snap1)).toBe(true)

    const proving = updateOperationRecord(
      created,
      {
        state: 'proving',
        progress: { stage: 'proving', sequence: '1', percent: 50 },
        reserved: [{ chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '1000000' }],
      },
      '2026-12-12T12:00:05.000Z',
    )
    expect(proving.revision).toBe(2n)
    expect(toOperationSnapshot(proving).progress).toEqual({
      stage: 'proving',
      sequence: '1',
      percent: 50,
    })

    const withTx = attachTransactionToOperation(proving, 'tx-unit-1', '2026-12-12T12:00:10.000Z')
    const withDupTx = attachTransactionToOperation(withTx, 'tx-unit-1', '2026-12-12T12:00:11.000Z')
    expect(withTx.transactionIds).toEqual(['tx-unit-1'])
    expect(withDupTx.transactionIds).toEqual(['tx-unit-1'])
    expect(withDupTx.revision).toBe(withTx.revision)

    const clearedProgress = updateOperationRecord(
      withTx,
      { state: 'pending', clearProgress: true },
      '2026-12-12T12:00:12.000Z',
    )
    const snapCleared = toOperationSnapshot(clearedProgress)
    expect('progress' in snapCleared).toBe(false)
    expect(fromOperationSnapshot(snapCleared).revision).toBe(4n)
  })

  it('serves prepared operations, scoped paged transactions, replacement preservation, and authoritative reversals (T062-T063)', async () => {
    const service = createMockService()
    const client = createMockClient(service)
    const opIds = preparedOperationIds(SAMPLE_FULL_WALLET_ID)
    const txIds = preparedTransactionIds(SAMPLE_FULL_WALLET_ID)

    // Paged browse across all 6 prepared operations (2 pages of 4 + 2)
    const page1 = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'browse' },
      page: { limit: 4 },
    })
    expect(page1.ok).toBe(true)
    if (!page1.ok || page1.result.kind !== 'page') throw new Error('expected browse page 1')
    expect(page1.result.page.items).toHaveLength(4)
    expect(page1.result.page.nextCursor).toBeDefined()

    const page2 = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'browse' },
      page: { limit: 4, cursor: page1.result.page.nextCursor! },
    })
    expect(page2.ok).toBe(true)
    if (!page2.ok || page2.result.kind !== 'page') throw new Error('expected browse page 2')
    expect(page2.result.page.items).toHaveLength(2)
    expect(page2.result.page.nextCursor).toBeUndefined()

    // State-filtered browse returns only matching operations
    const provingOnly = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'browse', state: 'proving' },
      page: { limit: 10 },
    })
    expect(provingOnly.ok).toBe(true)
    if (provingOnly.ok && provingOnly.result.kind === 'page') {
      expect(provingOnly.result.page.items.map(op => op.operationId)).toEqual([opIds.proving])
    }

    // Empty-transaction operation yields empty transaction page
    const emptyTxs = await client.listTransactions({
      scope: FULL_SCOPE,
      operationId: opIds.emptyTransaction,
      page: { limit: 10 },
    })
    expect(emptyTxs.ok).toBe(true)
    if (emptyTxs.ok) expect(emptyTxs.result.items).toEqual([])

    // Multi-transaction Shield yields independent approval + deposit transactions
    const multiTxs = await client.listTransactions({
      scope: FULL_SCOPE,
      operationId: opIds.multiTransaction,
      page: { limit: 10 },
    })
    expect(multiTxs.ok).toBe(true)
    if (multiTxs.ok) {
      expect(multiTxs.result.items.map(t => t.transactionId)).toEqual([
        txIds.multiApproval,
        txIds.multiDeposit,
      ])
    }

    // Replacement preserves original record with replacementId pointing to successor
    const origTx = await client.getTransaction({ transactionId: txIds.replacementOriginal })
    expect(origTx.ok).toBe(true)
    if (origTx.ok) {
      expect(origTx.result.state).toBe('replaced')
      expect(origTx.result.replacementId).toBe(txIds.replacementSuccessor)
    }

    // Dynamic replacement + reversal helpers preserve originals and advance numeric revisions
    const replaced = service.replaceTransaction(txIds.multiDeposit, {
      transactionId: 'tx-deposit-repl-2',
      source: 'local',
      value: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '12000000' },
      state: 'confirmed',
      hash: 'sample-hash-deposit-repl-2',
      confirmations: '3',
      revision: '1',
    })
    expect(replaced?.original.state).toBe('replaced')
    expect(replaced?.original.replacementId).toBe('tx-deposit-repl-2')
    expect(replaced?.original.revision).toBe('2')

    const reversed = service.reverseTransaction('tx-deposit-repl-2')
    expect(reversed?.state).toBe('reversed')
    expect(reversed?.revision).toBe('2')

    const fetchedReversed = await client.getTransaction({ transactionId: 'tx-deposit-repl-2' })
    expect(fetchedReversed.ok).toBe(true)
    if (fetchedReversed.ok) {
      expect(fetchedReversed.result.state).toBe('reversed')
      expect(fetchedReversed.result.hash).toBe('sample-hash-deposit-repl-2')
    }

    // Cross-wallet transaction filtering and ownership enforcement
    const crossWalletTxs = await client.listTransactions({
      scope: VIEW_ONLY_SCOPE,
      operationId: opIds.multiTransaction,
      page: { limit: 10 },
    })
    expect(crossWalletTxs.ok).toBe(false)
    if (!crossWalletTxs.ok) expect(crossWalletTxs.error.code).toBe('denied')

    const otherCallerClient = createMockClient(service, { callerId: 'other-caller' })
    const deniedTx = await otherCallerClient.getTransaction({ transactionId: txIds.multiApproval })
    expect(deniedTx.ok).toBe(false)
    if (!deniedTx.ok) expect(deniedTx.error.code).toBe('denied')
  })

  it('enforces scoped creationKey lookup semantics (limit 1, no cursor, found/unresolved/notAccepted) against shared receipts (T064)', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)
    const opIds = preparedOperationIds(SAMPLE_FULL_WALLET_ID)

    // Register a controlled create_operation handler to populate real WriteReceiptStore entries
    const sampleOp = service.getOperationRecord(opIds.emptyTransaction)!
    let mode: 'accept' | 'reject' = 'accept'
    service.registerHandler('create_operation', () => {
      if (mode === 'reject') {
        return { code: 'expired', message: 'review', retry: 'newReview' }
      }
      return toOperationSnapshot(sampleOp)
    })

    // 1. Missing receipt -> unresolved (never notAccepted)
    const missing = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'creationKey', key: 'key-never-seen' },
      page: { limit: 1 },
    })
    expect(missing.ok).toBe(true)
    if (missing.ok) expect(missing.result).toEqual({ kind: 'unresolved' })

    // 2. limit !== 1 or cursor present -> invalid
    const badLimit = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'creationKey', key: 'key-never-seen' },
      page: { limit: 5 },
    })
    expect(badLimit.ok).toBe(false)
    if (!badLimit.ok) expect(badLimit.error.code).toBe('invalid')

    const badCursor = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'creationKey', key: 'key-never-seen' },
      page: { limit: 1, cursor: 'cur-stale' },
    })
    expect(badCursor.ok).toBe(false)
    if (!badCursor.ok) expect(badCursor.error.code).toBe('invalid')

    // 3. Accepted write with dropped reply -> creationKey lookup returns latest authoritative operation
    runtime.scheduleFault({ command: 'create_operation', kind: 'drop', afterAccept: true })
    const acceptedArgs = {
      intent: sampleOp.quote.intent,
      confirmedQuote: sampleOp.quote,
    }
    const lost = await client.createOperation(acceptedArgs, { idempotencyKey: 'key-accepted-1' })
    expect(lost.ok).toBe(false)
    if (!lost.ok) expect(lost.error.code).toBe('unknownOutcome')

    // Advance authoritative operation state to verify lookup returns the LATEST snapshot
    service.setOperationRecord(
      updateOperationRecord(sampleOp, { state: 'pending' }, runtime.nowUtc()),
    )

    const found = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'creationKey', key: 'key-accepted-1' },
      page: { limit: 1 },
    })
    expect(found.ok).toBe(true)
    if (!found.ok || found.result.kind !== 'found') throw new Error('expected found lookup')
    expect(found.result.operation.operationId).toBe(opIds.emptyTransaction)
    expect(found.result.operation.state).toBe('pending')

    // Cross-wallet lookup for the same key returns unresolved (no leakage)
    const wrongWallet = await client.listOperations({
      scope: VIEW_ONLY_SCOPE,
      filters: { kind: 'creationKey', key: 'key-accepted-1' },
      page: { limit: 1 },
    })
    expect(wrongWallet.ok).toBe(true)
    if (wrongWallet.ok) expect(wrongWallet.result).toEqual({ kind: 'unresolved' })

    // 4. Definitive rejection receipt -> lookup returns notAccepted
    mode = 'reject'
    const rejected = await client.createOperation(acceptedArgs, {
      idempotencyKey: 'key-rejected-1',
    })
    expect(rejected.ok).toBe(false)
    if (!rejected.ok) expect(rejected.error.code).toBe('expired')

    const notAccepted = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'creationKey', key: 'key-rejected-1' },
      page: { limit: 1 },
    })
    expect(notAccepted.ok).toBe(true)
    if (notAccepted.ok) expect(notAccepted.result).toEqual({ kind: 'notAccepted' })

    // 5. In-flight pending write -> lookup returns unresolved until finished
    mode = 'accept'
    runtime.scheduleFault({ command: 'create_operation', kind: 'delay', releaseOnManual: true })
    const inflightPromise = client.createOperation(acceptedArgs, {
      idempotencyKey: 'key-inflight-1',
    })
    await Promise.resolve()

    const pendingLookup = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'creationKey', key: 'key-inflight-1' },
      page: { limit: 1 },
    })
    expect(pendingLookup.ok).toBe(true)
    if (pendingLookup.ok) expect(pendingLookup.result).toEqual({ kind: 'unresolved' })

    runtime.releaseNextDelayed()
    const inflightResult = await inflightPromise
    expect(inflightResult.ok).toBe(true)
    if (inflightResult.ok) {
      const op: Operation = inflightResult.result
      expect(op.operationId).toBe(opIds.emptyTransaction)
    }

    // 6. Locked wallet blocks list_operations
    const locked = await client.lockWallet(
      { walletId: SAMPLE_FULL_WALLET_ID },
      { idempotencyKey: 'idem-lock-for-query' },
    )
    expect(locked.ok).toBe(true)

    const lockedBrowse = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'browse' },
      page: { limit: 10 },
    })
    expect(lockedBrowse.ok).toBe(false)
    if (!lockedBrowse.ok) expect(lockedBrowse.error.code).toBe('locked')

    const lockedTx: Transaction | undefined = service.getTransactionRecord(
      preparedTransactionIds(SAMPLE_FULL_WALLET_ID).multiApproval,
    )
    expect(lockedTx).toBeDefined()
    const lockedTxRead = await client.getTransaction({ transactionId: lockedTx!.transactionId })
    expect(lockedTxRead.ok).toBe(false)
    if (!lockedTxRead.ok) expect(lockedTxRead.error.code).toBe('locked')
  })
})


describe('Execution record archive and active ledger', () => {
  const activePath = 'docs/execution-record.md'
  const archivePath = 'docs/archive/execution-record-frontend-0.3.0.md'

  it('links the active ledger to the byte-for-byte pre-implementation and Phase 1–15 archive', () => {
    const active = readFileSync(activePath, 'utf8')
    const archiveBytes = readFileSync(archivePath)
    const archive = archiveBytes.toString('utf8')

    expect(active).toContain(
      '[read-only frontend 0.3.0 archive](archive/execution-record-frontend-0.3.0.md)',
    )
    expect(createHash('sha256').update(archiveBytes).digest('hex')).toBe(
      '2c734ff6805edda6341ba31c07d0c73f15cfba94b3aeca4f6d40db4470cad0b1',
    )
    expect(archive).toContain('## 2026-12-12 — Design revision before Phase 1')

    const phaseHeadings = archive.split(/\r?\n/).filter(line => line.startsWith('## '))
    for (let phase = 1; phase <= 15; phase += 1) {
      const phasePattern = new RegExp(`Phase ${phase}(?:\\D|$)`)
      expect(phaseHeadings.some(heading => phasePattern.test(heading))).toBe(true)
    }
  })

  it('retains the concise T163 freeze evidence and an append-only Rust backend section', () => {
    const active = readFileSync(activePath, 'utf8')

    expect(active.split(/\r?\n/).length).toBeLessThanOrEqual(120)
    for (const evidence of [
      'Node `v24.21.0`',
      'npm `11.19.0`',
      'PowerShell `7.7.1`',
      'rustc 1.100.1',
      'Vitest `4.1.11`',
      'Playwright Chromium `1.65.1`',
      'privacy-wallet-native-ipc-0.3.0-58ad29916024',
      '91c3c70338fa191a52aebdbc91b00967365388ace26e776592aebaff27a93e3e',
      '283d4e9dfe6726f13efc517228c304b39bd7d45f218c21ffd688a1590f282ea8',
      '7f8f39e852441613966e20a113f8b767fc6ffcac073dca1c12ee69bd78ec81c0',
      '88846b8c5cb9fd000e642421b05baf1467526c85acb05c1db1a1a4d41f9d6fd2',
      '9f3dfbe9a0ad07c2853e43bf9b89bb81453545b9acc7bf11d12d841f2b0af718',
      '| Real service | Out of Scope |',
      '| Cryptography | Out of Scope |',
      '| On-chain | Out of Scope |',
      '## Rust backend execution record (append-only)',
    ]) {
      expect(active).toContain(evidence)
    }
    for (const criterion of ['SC-009', 'SC-010', 'SC-011', 'SC-012', 'SC-013']) {
      expect(active).toContain(`| ${criterion} `)
    }
  })
})
