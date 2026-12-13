import type {
  CommandArgs,
  Id,
  SafeError,
  Scope,
  WriteCommand,
} from '../client'
import { WRITE_COMMANDS } from '../validation'

export const ALL_WRITE_COMMANDS: readonly WriteCommand[] = WRITE_COMMANDS

export interface WriteReceiptScope {
  readonly callerId: string
  readonly scopeKey: string
  readonly walletId?: Id
  readonly chainId?: string
  readonly operationId?: Id
  readonly conflictKeys: readonly string[]
}

export type WriteReceiptOutcome =
  | { readonly kind: 'pending' }
  | { readonly kind: 'success'; readonly result: unknown }
  | { readonly kind: 'failure'; readonly error: SafeError }

export interface WriteReceipt {
  readonly scope: WriteReceiptScope
  readonly idempotencyKey: Id
  readonly command: WriteCommand
  readonly normalizedRequest: string
  readonly outcome: WriteReceiptOutcome
  readonly unresolved: boolean
  readonly createdAtUtc: string
  readonly updatedAtUtc: string
}

export type OperationScopeResolver = (operationId: Id) => Scope | undefined

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize)
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const entry = (value as Record<string, unknown>)[key]
      if (entry !== undefined) {
        out[key] = canonicalize(entry)
      }
    }
    return out
  }
  return value
}

/**
 * Deterministic canonical representation of a write command and its arguments.
 * Strictly excludes delivery requestId and transport channel handles.
 */
export function normalizeWriteRequest<C extends WriteCommand>(
  command: C,
  args: CommandArgs<C>,
): string {
  return JSON.stringify(canonicalize({ command, args }))
}

export function deriveWriteReceiptScope<C extends WriteCommand>(
  callerId: string,
  command: C,
  args: CommandArgs<C>,
  resolveOperationScope?: OperationScopeResolver,
): WriteReceiptScope {
  switch (command) {
    case 'create_wallet':
    case 'import_wallet':
      return {
        callerId,
        scopeKey: `onboarding:${callerId}`,
        conflictKeys: [`onboarding:${callerId}`],
      }

    case 'unlock_wallet': {
      const { walletId } = args as CommandArgs<'unlock_wallet'>
      return {
        callerId,
        scopeKey: `wallet:${callerId}:${walletId}`,
        walletId,
        conflictKeys: [`wallet-auth:${callerId}:${walletId}`],
      }
    }

    case 'lock_wallet': {
      const { walletId } = args as CommandArgs<'lock_wallet'>
      return {
        callerId,
        scopeKey: `wallet:${callerId}:${walletId}`,
        walletId,
        // Protective lock has its own conflict key so unresolved operational writes
        // can never block locking a wallet.
        conflictKeys: [`wallet-lock:${callerId}:${walletId}`],
      }
    }

    case 'select_public_account':
    case 'prepare_shield': {
      const { scope } = args as CommandArgs<'select_public_account' | 'prepare_shield'>
      return {
        callerId,
        scopeKey: `scope:${callerId}:${scope.walletId}:${scope.chainId}`,
        walletId: scope.walletId,
        chainId: scope.chainId,
        conflictKeys: [`${command}:${callerId}:${scope.walletId}:${scope.chainId}`],
      }
    }

    case 'start_sync': {
      const { scope } = args as CommandArgs<'start_sync'>
      return {
        callerId,
        scopeKey: `scope:${callerId}:${scope.walletId}:${scope.chainId}`,
        walletId: scope.walletId,
        chainId: scope.chainId,
        conflictKeys: [`sync:${callerId}:${scope.walletId}:${scope.chainId}`],
      }
    }

    case 'ensure_artifacts': {
      const { resourceRef } = args as CommandArgs<'ensure_artifacts'>
      const { scope, resourceId, version } = resourceRef
      return {
        callerId,
        scopeKey: `scope:${callerId}:${scope.walletId}:${scope.chainId}`,
        walletId: scope.walletId,
        chainId: scope.chainId,
        conflictKeys: [
          `artifact:${callerId}:${scope.walletId}:${scope.chainId}:${resourceId}:${version}`,
        ],
      }
    }

    case 'create_operation': {
      const { intent } = args as CommandArgs<'create_operation'>
      const { scope } = intent
      return {
        callerId,
        scopeKey: `scope:${callerId}:${scope.walletId}:${scope.chainId}`,
        walletId: scope.walletId,
        chainId: scope.chainId,
        conflictKeys: [`operation-scope:${callerId}:${scope.walletId}:${scope.chainId}`],
      }
    }

    case 'approve_operation_token':
    case 'start_proving':
    case 'authorize_operation':
    case 'submit_operation':
    case 'cancel_operation': {
      const { operationId } = args as { operationId: Id }
      const opScope = resolveOperationScope?.(operationId)
      if (opScope) {
        return {
          callerId,
          scopeKey: `scope:${callerId}:${opScope.walletId}:${opScope.chainId}`,
          walletId: opScope.walletId,
          chainId: opScope.chainId,
          operationId,
          conflictKeys: [
            `operation:${callerId}:${operationId}`,
            `operation-scope:${callerId}:${opScope.walletId}:${opScope.chainId}`,
          ],
        }
      }
      return {
        callerId,
        scopeKey: `operation:${callerId}:${operationId}`,
        operationId,
        conflictKeys: [`operation:${callerId}:${operationId}`],
      }
    }

    case 'create_contact':
    case 'update_contact':
    case 'delete_contact': {
      const { context } = args as { context: { walletId: Id } }
      return {
        callerId,
        scopeKey: `wallet:${callerId}:${context.walletId}`,
        walletId: context.walletId,
        conflictKeys: [`contacts:${callerId}:${context.walletId}`],
      }
    }

    case 'update_settings': {
      const { context } = args as CommandArgs<'update_settings'>
      return {
        callerId,
        scopeKey: `wallet:${callerId}:${context.walletId}`,
        walletId: context.walletId,
        conflictKeys: [`settings:${callerId}:${context.walletId}`],
      }
    }
  }
}

function isSafeError(value: unknown): value is SafeError {
  if (value === null || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    Object.keys(record).length === 3 &&
    typeof record['code'] === 'string' &&
    typeof record['message'] === 'string' &&
    typeof record['retry'] === 'string'
  )
}

function makeReceiptStorageKey(scopeKey: string, idempotencyKey: Id): string {
  return `${scopeKey}::${idempotencyKey}`
}

export interface ExecuteWriteReceiptParams<C extends WriteCommand> {
  callerId: string
  command: C
  idempotencyKey: Id
  args: CommandArgs<C>
  resolveOperationScope?: OperationScopeResolver
  authorize: () => SafeError | null
  run: () => Promise<unknown>
}

export class WriteReceiptStore {
  private readonly receipts = new Map<string, WriteReceipt>()
  private readonly inFlight = new Map<string, Promise<unknown>>()
  private readonly nowUtc: () => string

  constructor(nowUtc: () => string) {
    this.nowUtc = nowUtc
  }

  async execute<C extends WriteCommand>(params: ExecuteWriteReceiptParams<C>): Promise<unknown> {
    // Always enforce current ownership, lock, capability, and permission checks
    // before accepting a new write OR replaying an existing receipt.
    const authError = params.authorize()
    if (authError !== null) {
      return structuredClone(authError)
    }

    const scope = deriveWriteReceiptScope(
      params.callerId,
      params.command,
      params.args,
      params.resolveOperationScope,
    )
    const normalizedRequest = normalizeWriteRequest(params.command, params.args)
    const storageKey = makeReceiptStorageKey(scope.scopeKey, params.idempotencyKey)

    const existing = this.receipts.get(storageKey)
    if (existing) {
      if (existing.command !== params.command || existing.normalizedRequest !== normalizedRequest) {
        return {
          code: 'conflict',
          message: 'review',
          retry: 'newReview',
        } satisfies SafeError
      }

      const pendingExecution = this.inFlight.get(storageKey)
      if (pendingExecution) {
        const outcome = await pendingExecution
        return structuredClone(outcome)
      }

      if (existing.outcome.kind === 'success') {
        return structuredClone(existing.outcome.result)
      }
      if (existing.outcome.kind === 'failure') {
        return structuredClone(existing.outcome.error)
      }
      return {
        code: 'unknownOutcome',
        message: 'refresh',
        retry: 'reconcile',
      } satisfies SafeError
    }

    // Atomically reject conflicting writes while any overlapping receipt is in flight
    // or unresolved — even if the client lost its keys and generated a new key.
    if (this.hasUnresolvedConflict(scope.conflictKeys)) {
      return {
        code: 'conflict',
        message: 'refresh',
        retry: 'reconcile',
      } satisfies SafeError
    }

    const timestamp = this.nowUtc()
    const initialReceipt: WriteReceipt = {
      scope,
      idempotencyKey: params.idempotencyKey,
      command: params.command,
      normalizedRequest,
      outcome: { kind: 'pending' },
      unresolved: true,
      createdAtUtc: timestamp,
      updatedAtUtc: timestamp,
    }
    this.receipts.set(storageKey, initialReceipt)

    const execution = (async (): Promise<unknown> => {
      try {
        const rawOutcome = await params.run()
        const finishedAt = this.nowUtc()
        if (isSafeError(rawOutcome)) {
          const isUncertain = rawOutcome.code === 'unknownOutcome'
          this.receipts.set(storageKey, {
            ...initialReceipt,
            outcome: { kind: 'failure', error: structuredClone(rawOutcome) },
            unresolved: isUncertain,
            updatedAtUtc: finishedAt,
          })
          return structuredClone(rawOutcome)
        }

        this.receipts.set(storageKey, {
          ...initialReceipt,
          outcome: { kind: 'success', result: structuredClone(rawOutcome) },
          unresolved: false,
          updatedAtUtc: finishedAt,
        })
        return structuredClone(rawOutcome)
      } catch {
        const safeUncertain: SafeError = {
          code: 'unknownOutcome',
          message: 'refresh',
          retry: 'reconcile',
        }
        this.receipts.set(storageKey, {
          ...initialReceipt,
          outcome: { kind: 'failure', error: safeUncertain },
          unresolved: true,
          updatedAtUtc: this.nowUtc(),
        })
        return structuredClone(safeUncertain)
      } finally {
        this.inFlight.delete(storageKey)
      }
    })()

    this.inFlight.set(storageKey, execution)
    return structuredClone(await execution)
  }

  hasUnresolvedConflict(conflictKeys: readonly string[]): boolean {
    if (conflictKeys.length === 0) return false
    const requested = new Set(conflictKeys)
    for (const receipt of this.receipts.values()) {
      if (!receipt.unresolved) continue
      for (const key of receipt.scope.conflictKeys) {
        if (requested.has(key)) {
          return true
        }
      }
    }
    return false
  }

  get(scopeKey: string, idempotencyKey: Id): WriteReceipt | undefined {
    const receipt = this.receipts.get(makeReceiptStorageKey(scopeKey, idempotencyKey))
    return receipt ? structuredClone(receipt) : undefined
  }

  findByCreationKey(callerId: string, scope: Scope, creationKey: Id): WriteReceipt | undefined {
    const scopeKey = `scope:${callerId}:${scope.walletId}:${scope.chainId}`
    const receipt = this.receipts.get(makeReceiptStorageKey(scopeKey, creationKey))
    if (!receipt || receipt.command !== 'create_operation') {
      return undefined
    }
    return structuredClone(receipt)
  }

  markUnresolved(scopeKey: string, idempotencyKey: Id): boolean {
    const storageKey = makeReceiptStorageKey(scopeKey, idempotencyKey)
    const existing = this.receipts.get(storageKey)
    if (!existing) return false
    this.receipts.set(storageKey, {
      ...existing,
      unresolved: true,
      updatedAtUtc: this.nowUtc(),
    })
    return true
  }

  resolveUnresolved(
    scopeKey: string,
    idempotencyKey: Id,
    outcome: Exclude<WriteReceiptOutcome, { readonly kind: 'pending' }>,
  ): boolean {
    const storageKey = makeReceiptStorageKey(scopeKey, idempotencyKey)
    const existing = this.receipts.get(storageKey)
    if (!existing) return false
    this.receipts.set(storageKey, {
      ...existing,
      outcome: structuredClone(outcome),
      unresolved: false,
      updatedAtUtc: this.nowUtc(),
    })
    return true
  }

  list(): readonly WriteReceipt[] {
    return [...this.receipts.values()].map(entry => structuredClone(entry))
  }

  clear(): void {
    this.receipts.clear()
    this.inFlight.clear()
  }
}

export function createWriteReceiptStore(nowUtc: () => string): WriteReceiptStore {
  return new WriteReceiptStore(nowUtc)
}
