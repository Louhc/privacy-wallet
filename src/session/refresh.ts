import type {
  BackendClient, Operation, PrivateBalances, PublicBalances, Scope, Transaction,
} from '../backend/client'
import { canonicalValueEqual, compareRevisions, createQueryGenerationTracker } from './records'

export interface OperationSnapshot {
  operation: Operation
  transactions: Transaction[]
  privateBalances: PrivateBalances | null
  publicBalances: PublicBalances | null
}

type Versioned = Operation | Transaction | PrivateBalances | PublicBalances

function compareSnapshot(previous: Versioned | undefined, next: Versioned) {
  if (!previous) return 'current'
  const order = compareRevisions(next.revision, previous.revision)
  if (order < 0) return 'stale'
  if (order === 0 && !canonicalValueEqual(previous, next)) return 'conflict'
  return 'current'
}

// One instance per unlocked wallet, network and session generation. No partial
// snapshot may acknowledge a write or allow a replacement.
export function createOperationRefresh(client: BackendClient, scope: Scope, isCurrent: () => boolean) {
  const queries = createQueryGenerationTracker()
  const latest = new Map<string, Versioned>()

  async function read(operationId: string, expected?: Operation): Promise<OperationSnapshot | null> {
    const token = queries.begin(operationId)
    const current = () => isCurrent() && queries.isCurrent(operationId, token)
    for (let attempt = 0; attempt < 2 && current(); attempt++) {
      const reply = await client.getOperation({ operationId })
      if (!current() || !reply.ok) return null
      const operation = reply.result
      const { intent } = operation.quote
      if (operation.operationId !== operationId || !canonicalValueEqual(intent.scope, scope) ||
          new Set(operation.transactionIds).size !== operation.transactionIds.length) return null
      if (expected) {
        if (expected.operationId !== operationId || !canonicalValueEqual(expected.quote, operation.quote)) return null
        const comparison = compareSnapshot(expected, operation)
        if (comparison === 'stale') return null
        if (comparison === 'conflict') continue
      }

      const [network, account, balances] = await Promise.all([
        client.getNetworkStatus({ chainId: scope.chainId }),
        client.getPublicAccount({ scope }),
        client.getPrivateBalances({ scope }),
      ])
      if (!current() || !network.ok || !network.result.available || network.result.chainId !== scope.chainId ||
          !account.ok || (!balances.ok && balances.error.code !== 'unavailable')) return null
      const privateBalances = balances.ok ? balances.result : null
      if (privateBalances && !canonicalValueEqual(privateBalances.scope, scope)) return null

      const updates: [string, Versioned][] = [['op:' + operationId, operation]]
      if (privateBalances) updates.push(['private', privateBalances])
      let publicBalances: PublicBalances | null = null
      const spender = network.result.shieldSpender
      if (spender && spender.chainId !== scope.chainId) return null
      if (account.result.kind === 'linked') {
        const shieldRead = intent.kind === 'shield' && spender !== undefined &&
          account.result.accountId === intent.accountId
        const selfRelayRead = intent.kind !== 'shield' && intent.method === 'selfRelay'
        if (shieldRead || selfRelayRead) {
          if (account.result.address.chainId !== scope.chainId) return null
          const { accountId } = account.result
          const pub = await client.getPublicBalances({
            scope,
            accountId,
            ...(shieldRead ? { spender: spender! } : {}),
          })
          if (!current() || !pub.ok || pub.result.accountId !== accountId ||
              !canonicalValueEqual(pub.result.scope, scope) ||
              (shieldRead && (!('spender' in pub.result) ||
                !canonicalValueEqual(pub.result.spender, spender) ||
                !pub.result.tokens.some(t => t.balance.assetId === intent.assetId))) ||
              pub.result.gas.chainId !== scope.chainId ||
              pub.result.tokens.some(token => token.balance.chainId !== scope.chainId)) {
            return null
          }
          publicBalances = pub.result
          updates.push([
            JSON.stringify(['public', accountId, shieldRead ? spender!.value : null]),
            publicBalances,
          ])
        }
      }

      const transactions: Transaction[] = []
      for (const transactionId of operation.transactionIds) {
        const tx = await client.getTransaction({ transactionId })
        if (!current() || !tx.ok || tx.result.operationId !== operationId ||
            tx.result.transactionId !== transactionId || !canonicalValueEqual(tx.result.scope, scope)) return null
        transactions.push(tx.result)
        updates.push(['tx:' + transactionId, tx.result])
      }

      // A cancellation or a new transaction may have landed between the first
      // operation read and the balance reads. Never publish a mixed revision.
      const end = await client.getOperation({ operationId })
      if (!current() || !end.ok || end.result.operationId !== operationId ||
          !canonicalValueEqual(operation.quote, end.result.quote)) return null
      if (!canonicalValueEqual(operation, end.result)) {
        if (compareRevisions(end.result.revision, operation.revision) <= 0) return null
        expected = end.result
        continue
      }
      const comparisons = updates.map(([key, value]) => compareSnapshot(latest.get(key), value))
      if (comparisons.includes('stale')) return null
      if (comparisons.includes('conflict')) continue
      for (const [key, value] of updates) latest.set(key, structuredClone(value))
      return { operation, transactions, privateBalances, publicBalances }
    }
    return null
  }

  return { read }
}

// The shell only needs an overview of the current page. It never uses browse
// results to settle a missing receipt or authorize a payment.
export async function readOperationSummary(client: BackendClient, scope: Scope) {
  const result = await client.listOperations({ scope, filters: { kind: 'browse' }, page: { limit: 50 } })
  if (!result.ok || result.result.kind !== 'page') return null
  const counts = new Map<Operation['state'], number>()
  for (const op of result.result.page.items) {
    if (!canonicalValueEqual(op.quote.intent.scope, scope)) return null
    counts.set(op.state, (counts.get(op.state) ?? 0) + 1)
  }
  return { counts, hasMore: result.result.page.nextCursor !== undefined }
}
