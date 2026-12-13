import type {
  Action,
  Artifact,
  Capabilities,
  EligibilityStatus,
  NetworkStatus,
  Progress,
  ProofRequirement,
  RequestByCommand,
  Resource,
  SafeError,
  Scope,
  Sync,
  UInt,
} from '../client'
import type { MockWalletRecord } from './fixtures/wallets'

export interface ReadinessStoreContext {
  readonly syncStates: Map<string, Sync>
  readonly syncProgressSteps: Map<string, Progress[]>
  readonly artifacts: Map<string, Artifact>
  readonly artifactProgressSteps: Map<string, Progress[]>
  enforceAutoLocks(): void
  getCapabilities(): Capabilities
  getNetworkStatus(chainId: UInt): NetworkStatus | undefined
  getPrivateEligibilityStatus(scope: Scope): EligibilityStatus | null
  nowUtc(): string
  emitProgress(channelId: string, progress: Progress): boolean
  emitRefresh(topic: 'sync' | 'resources'): void
  assertWalletAccess(
    callerId: string,
    walletId: string,
    options?: { requireUnlocked?: boolean; requireAction?: Action; chainId?: string },
  ): MockWalletRecord | SafeError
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

export function syncStateKey(scope: Scope): string {
  return `${scope.walletId}:${scope.chainId}`
}

export function artifactStateKey(resourceRef: Resource): string {
  return `${resourceRef.scope.walletId}:${resourceRef.scope.chainId}:${resourceRef.resourceId}:${resourceRef.version}`
}

function defaultSyncSnapshot(
  store: ReadinessStoreContext,
  scope: Scope,
  wallet: MockWalletRecord,
): Sync {
  const networkStatus = store.getNetworkStatus(scope.chainId)
  const target = networkStatus?.available && networkStatus.height !== undefined
    ? networkStatus.height
    : '0'
  const origin =
    wallet.scanOrigin !== undefined && wallet.scanOrigin.chainId === scope.chainId
      ? wallet.scanOrigin.height
      : '0'
  const caps = store.getCapabilities()
  const canRetry = caps.actions.includes('sync') && wallet.allowed.includes('sync')
  return {
    scope: structuredClone(scope),
    origin,
    current: origin,
    target,
    stage: 'idle',
    eligibilityStage: 'ready',
    supportedActions: ['scan'],
    updatedAt: store.nowUtc(),
    canRetry,
    revision: '0',
  }
}

function projectSyncSnapshot(
  sync: Sync,
  caps: Capabilities,
  wallet: MockWalletRecord,
): Sync {
  const syncPermitted = caps.actions.includes('sync') && wallet.allowed.includes('sync')
  const recoveryInProgress = sync.stage === 'syncing' || sync.eligibilityStage === 'checking'
  const fullyReady = sync.stage === 'ready' && sync.eligibilityStage === 'ready'
  const effectiveCanRetry = recoveryInProgress || fullyReady
    ? false
    : sync.canRetry && syncPermitted
  return {
    ...structuredClone(sync),
    canRetry: effectiveCanRetry,
  }
}

function projectArtifactSnapshot(
  artifact: Artifact,
  caps: Capabilities,
  wallet: MockWalletRecord,
): Artifact {
  const preparePermitted =
    caps.userPreparation &&
    caps.actions.includes('prepare') &&
    wallet.allowed.includes('prepare')
  const effectiveCanRetry =
    artifact.stage === 'fetching' ||
    artifact.stage === 'verifying' ||
    artifact.stage === 'verified'
      ? false
      : artifact.canRetry && preparePermitted
  return {
    ...structuredClone(artifact),
    canRetry: effectiveCanRetry,
  }
}

/**
 * Only the authoritative `ready` stage satisfies a sync prerequisite.
 * Matching `current === target` ratios in any other stage never count as ready.
 */
export function isSyncReady(sync: Sync | undefined): boolean {
  return sync !== undefined && sync.stage === 'ready'
}

export function handleGetSyncStatus(
  store: ReadinessStoreContext,
  request: RequestByCommand<'get_sync_status'>,
  callerId: string,
): Sync | SafeError {
  store.enforceAutoLocks()
  const { scope } = request.args

  const wallet = store.assertWalletAccess(callerId, scope.walletId, {
    requireUnlocked: true,
    requireAction: 'view',
    chainId: scope.chainId,
  })
  if (isSafeError(wallet)) return wallet

  const existing =
    store.syncStates.get(syncStateKey(scope)) ?? defaultSyncSnapshot(store, scope, wallet)
  return projectSyncSnapshot(existing, store.getCapabilities(), wallet)
}

export function handleStartSync(
  store: ReadinessStoreContext,
  request: RequestByCommand<'start_sync'>,
  callerId: string,
  channelId?: string,
): Sync | SafeError {
  store.enforceAutoLocks()
  const { scope } = request.args

  const wallet = store.assertWalletAccess(callerId, scope.walletId, {
    requireUnlocked: true,
    requireAction: 'sync',
    chainId: scope.chainId,
  })
  if (isSafeError(wallet)) return wallet

  const networkStatus = store.getNetworkStatus(scope.chainId)
  if (!networkStatus) {
    return { code: 'unsupported', message: 'checkInput', retry: 'never' }
  }
  if (!networkStatus.available) {
    return { code: 'unavailable', message: 'unavailable', retry: 'readAgain' }
  }

  const key = syncStateKey(scope)
  const existing = store.syncStates.get(key) ?? defaultSyncSnapshot(store, scope, wallet)
  const action = request.args.action ?? 'scan'

  if (!existing.supportedActions.includes(action)) {
    return { code: 'unsupported', message: 'unavailable', retry: 'never' }
  }
  if (action === 'scan' && existing.stage === 'failed' && !existing.canRetry) {
    return { code: 'denied', message: 'refresh', retry: 'never' }
  }
  if (action !== 'scan' && !existing.canRetry) {
    return { code: 'denied', message: 'refresh', retry: 'never' }
  }

  if (action !== 'scan') {
    const nextSnapshot: Sync = {
      ...structuredClone(existing),
      eligibilityStage: 'checking',
      updatedAt: store.nowUtc(),
      canRetry: false,
      revision: (BigInt(existing.revision) + 1n).toString(),
    }
    store.syncStates.set(key, nextSnapshot)
    store.emitRefresh('sync')
    return projectSyncSnapshot(nextSnapshot, store.getCapabilities(), wallet)
  }

  const target = networkStatus.height ?? existing.target

  // If already ready at or beyond current chain height, return current ready snapshot.
  if (existing.stage === 'ready' && BigInt(existing.current) >= BigInt(target)) {
    return projectSyncSnapshot(existing, store.getCapabilities(), wallet)
  }

  const nextSnapshot: Sync = {
    scope: structuredClone(scope),
    origin: existing.origin,
    current: existing.current,
    target,
    stage: 'syncing',
    eligibilityStage: existing.eligibilityStage,
    supportedActions: [...existing.supportedActions],
    updatedAt: store.nowUtc(),
    canRetry: false,
    revision: (BigInt(existing.revision) + 1n).toString(),
  }
  store.syncStates.set(key, nextSnapshot)

  if (channelId !== undefined) {
    const steps = store.syncProgressSteps.get(key)
    if (steps && steps.length > 0) {
      for (const frame of steps) {
        store.emitProgress(channelId, frame)
      }
    }
  }

  store.emitRefresh('sync')
  return projectSyncSnapshot(nextSnapshot, store.getCapabilities(), wallet)
}

export function handleGetArtifactStatus(
  store: ReadinessStoreContext,
  request: RequestByCommand<'get_artifact_status'>,
  callerId: string,
): Artifact | SafeError {
  store.enforceAutoLocks()
  const { resourceRef } = request.args

  const wallet = store.assertWalletAccess(callerId, resourceRef.scope.walletId, {
    requireUnlocked: true,
    requireAction: 'view',
    chainId: resourceRef.scope.chainId,
  })
  if (isSafeError(wallet)) return wallet

  const key = artifactStateKey(resourceRef)
  const existing = store.artifacts.get(key)
  if (!existing) {
    const missing: Artifact = {
      resourceRef: structuredClone(resourceRef),
      stage: 'missing',
      canRetry: true,
      revision: '0',
    }
    return projectArtifactSnapshot(missing, store.getCapabilities(), wallet)
  }
  return projectArtifactSnapshot(existing, store.getCapabilities(), wallet)
}

export function handleEnsureArtifacts(
  store: ReadinessStoreContext,
  request: RequestByCommand<'ensure_artifacts'>,
  callerId: string,
  channelId?: string,
): Artifact | SafeError {
  store.enforceAutoLocks()
  const caps = store.getCapabilities()
  if (!caps.userPreparation) {
    return { code: 'unsupported', message: 'unavailable', retry: 'never' }
  }

  const { resourceRef } = request.args
  const wallet = store.assertWalletAccess(callerId, resourceRef.scope.walletId, {
    requireUnlocked: true,
    requireAction: 'prepare',
    chainId: resourceRef.scope.chainId,
  })
  if (isSafeError(wallet)) return wallet

  const networkStatus = store.getNetworkStatus(resourceRef.scope.chainId)
  if (!networkStatus) {
    return { code: 'unsupported', message: 'checkInput', retry: 'never' }
  }
  if (!networkStatus.available) {
    return { code: 'unavailable', message: 'unavailable', retry: 'readAgain' }
  }

  const key = artifactStateKey(resourceRef)
  const existing = store.artifacts.get(key) ?? {
    resourceRef: structuredClone(resourceRef),
    stage: 'missing' as const,
    canRetry: true,
    revision: '0',
  }

  if (existing.stage === 'failed' && !existing.canRetry) {
    return { code: 'denied', message: 'refresh', retry: 'never' }
  }

  if (existing.stage === 'verified') {
    return projectArtifactSnapshot(existing, caps, wallet)
  }

  // Accepted preparation returns `fetching` (download alone is never verified).
  const nextSnapshot: Artifact = {
    resourceRef: structuredClone(resourceRef),
    stage: 'fetching',
    canRetry: false,
    revision: (BigInt(existing.revision) + 1n).toString(),
  }
  store.artifacts.set(key, nextSnapshot)

  if (channelId !== undefined) {
    const steps = store.artifactProgressSteps.get(key)
    if (steps && steps.length > 0) {
      for (const frame of steps) {
        store.emitProgress(channelId, frame)
      }
    }
  }

  store.emitRefresh('resources')
  return projectArtifactSnapshot(nextSnapshot, caps, wallet)
}

export function areRequiredArtifactsVerified(
  store: ReadinessStoreContext,
  scope: Scope,
  requirements: readonly ProofRequirement[],
): boolean {
  for (const req of requirements) {
    const key = artifactStateKey({
      scope,
      resourceId: req.resourceId,
      version: req.version,
    })
    const artifact = store.artifacts.get(key)
    if (!artifact || artifact.stage !== 'verified') {
      return false
    }
  }
  return true
}

export function isScopeReadyForPrivateSpend(
  store: ReadinessStoreContext,
  scope: Scope,
  extraRequirements: readonly ProofRequirement[] = [],
): boolean {
  const networkStatus = store.getNetworkStatus(scope.chainId)
  if (!networkStatus || !networkStatus.available) {
    return false
  }
  const sync = store.syncStates.get(syncStateKey(scope))
  if (sync === undefined || !isSyncReady(sync) || sync.eligibilityStage !== 'ready') {
    return false
  }
  if (store.getPrivateEligibilityStatus(scope) !== 'ready') {
    return false
  }
  const allRequirements: ProofRequirement[] = [
    ...networkStatus.proofResources,
    ...extraRequirements,
  ]
  return areRequiredArtifactsVerified(store, scope, allRequirements)
}

export function setSyncStateInStore(
  store: ReadinessStoreContext,
  scope: Scope,
  patch: Partial<Omit<Sync, 'scope' | 'revision'>> & { revision?: UInt },
  options?: { emitRefresh?: boolean },
): Sync {
  const key = syncStateKey(scope)
  const prev = store.syncStates.get(key)
  const nextRev =
    patch.revision !== undefined
      ? patch.revision
      : prev
        ? (BigInt(prev.revision) + 1n).toString()
        : '1'
  const unavailableReason = patch.unavailableReason ?? prev?.unavailableReason
  const next: Sync = {
    scope: structuredClone(scope),
    origin: patch.origin ?? prev?.origin ?? '0',
    current: patch.current ?? prev?.current ?? '0',
    target: patch.target ?? prev?.target ?? '1000',
    stage: patch.stage ?? prev?.stage ?? 'idle',
    eligibilityStage: patch.eligibilityStage ?? prev?.eligibilityStage ?? 'ready',
    supportedActions: [...(patch.supportedActions ?? prev?.supportedActions ?? ['scan'])],
    ...(unavailableReason !== undefined ? { unavailableReason } : {}),
    updatedAt: patch.updatedAt ?? store.nowUtc(),
    canRetry: patch.canRetry ?? prev?.canRetry ?? true,
    revision: nextRev,
  }
  store.syncStates.set(key, next)
  if (options?.emitRefresh) {
    store.emitRefresh('sync')
  }
  return structuredClone(next)
}

export function completeSyncInStore(
  store: ReadinessStoreContext,
  scope: Scope,
  options?: { emitRefresh?: boolean },
): Sync {
  const networkStatus = store.getNetworkStatus(scope.chainId)
  const prev = store.syncStates.get(syncStateKey(scope))
  const target =
    networkStatus?.available && networkStatus.height !== undefined
      ? networkStatus.height
      : prev?.target ?? '1000'
  return setSyncStateInStore(
    store,
    scope,
    {
      current: target,
      target,
      stage: 'ready',
      canRetry: false,
    },
    { emitRefresh: options?.emitRefresh ?? true },
  )
}

export function failSyncInStore(
  store: ReadinessStoreContext,
  scope: Scope,
  canRetry: boolean,
  options?: { emitRefresh?: boolean },
): Sync {
  return setSyncStateInStore(
    store,
    scope,
    {
      stage: 'failed',
      canRetry,
    },
    { emitRefresh: options?.emitRefresh ?? true },
  )
}

export function setArtifactStateInStore(
  store: ReadinessStoreContext,
  resourceRef: Resource,
  patch: { stage: Artifact['stage']; canRetry?: boolean; unavailableReason?: Artifact['unavailableReason']; revision?: UInt },
  options?: { emitRefresh?: boolean },
): Artifact {
  const key = artifactStateKey(resourceRef)
  const prev = store.artifacts.get(key)
  const nextRev =
    patch.revision !== undefined
      ? patch.revision
      : prev
        ? (BigInt(prev.revision) + 1n).toString()
        : '1'
  const unavailableReason = patch.unavailableReason ?? prev?.unavailableReason
  const next: Artifact = {
    resourceRef: structuredClone(resourceRef),
    stage: patch.stage,
    ...(unavailableReason !== undefined ? { unavailableReason } : {}),
    canRetry:
      patch.canRetry ??
      (patch.stage === 'missing' || patch.stage === 'failed'),
    revision: nextRev,
  }
  store.artifacts.set(key, next)
  if (options?.emitRefresh) {
    store.emitRefresh('resources')
  }
  return structuredClone(next)
}
