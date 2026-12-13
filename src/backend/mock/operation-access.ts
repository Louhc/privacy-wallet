import type { Action, Id, SafeError } from '../client'
import type { ExecutionStore } from './execution'
import type { MockOperationRecord } from './operations'

export type OperationAccessAction = Extract<
  Action,
  'view' | 'cancel' | 'approve' | 'prove' | 'authorize' | 'submit'
>

/**
 * Reads one operation only after re-checking current ownership, lock state, network
 * support and the permission required for the requested action. Every transition
 * entry point uses this so a revoked permission can never be bypassed by replay.
 */
export function readOperationRecord(
  store: ExecutionStore,
  operationId: Id,
  callerId: string,
  action: OperationAccessAction,
): MockOperationRecord | SafeError {
  store.enforceAutoLocks()
  const op = store.operations.get(operationId)
  if (!op) return { code: 'notFound', message: 'refresh', retry: 'readAgain' }
  const { scope } = op.quote.intent
  const wallet = store.assertWalletAccess(callerId, scope.walletId, {
    chainId: scope.chainId,
    requireUnlocked: true,
    requireAction: action,
  })
  if ('code' in wallet) return wallet
  return op
}
