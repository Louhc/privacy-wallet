import type { Progress, SafeError, Unsubscribe } from '../backend/client'

export type SensitiveCleanupReason = 'switch' | 'lock' | 'disconnect' | 'resume' | 'unmount'

export type SensitiveCleanupCallback = (reason: SensitiveCleanupReason) => void

/**
 * Honest disclosure required by Constitution III and data-model.md:
 * clearing UI state hides sensitive views and releases JavaScript references,
 * without claiming physical JavaScript memory erasure.
 */
export const PRIVACY_DISCLOSURE_NOTE =
  'Locking or switching wallets hides sensitive views and clears active UI forms and in-memory session caches immediately. Releasing JavaScript references cannot guarantee physical memory erasure.'

export interface SensitiveCleanupRegistry {
  register(callback: SensitiveCleanupCallback): Unsubscribe
  clearAll(reason: SensitiveCleanupReason): void
  registeredCount(): number
}

/**
 * Centralizes transient sensitive-view, form draft, quote, error, progress,
 * and in-memory cache cleanup without persisting any request or private data.
 */
export function createSensitiveCleanupRegistry(): SensitiveCleanupRegistry {
  const callbacks = new Set<SensitiveCleanupCallback>()

  return {
    register(callback) {
      callbacks.add(callback)
      return () => {
        callbacks.delete(callback)
      }
    },

    clearAll(reason) {
      for (const callback of [...callbacks]) {
        try {
          callback(reason)
        } catch {
          // Never log or propagate payload-bearing exceptions during cleanup.
        }
      }
    },

    registeredCount() {
      return callbacks.size
    },
  }
}

export interface SafeErrorPresentation {
  readonly code: SafeError['code']
  readonly title: string
  readonly guidance: string
  readonly retryGuidance: string
}

const SAFE_ERROR_TITLES: Record<SafeError['code'], string> = {
  unavailable: 'Service unavailable',
  incompatible: 'Incompatible service version',
  invalid: 'Invalid request or response',
  locked: 'Wallet locked',
  denied: 'Action not permitted',
  notReady: 'Prerequisites not ready',
  insufficient: 'Insufficient available balance',
  expired: 'Review terms expired',
  changed: 'Review terms changed',
  conflict: 'Conflicting request or revision',
  unknownOutcome: 'Outcome unconfirmed',
  unsupported: 'Action not supported',
  notFound: 'Record not found',
  declined: 'Request declined',
  failed: 'Operation failed',
  pending: 'Request pending',
  stale: 'Stale state',
  blocked: 'Action blocked',
  interrupted: 'Request interrupted',
}

const SAFE_MESSAGE_GUIDANCE: Record<SafeError['message'], string> = {
  refresh: 'Refresh wallet state from the service before trying again.',
  unlock: 'Unlock the wallet to continue.',
  checkInput: 'Check the entered values and try again.',
  review: 'Review the updated terms before continuing.',
  wait: 'Wait for the current service check to finish.',
  contactSupport: 'Inspect service status or contact support.',
  unavailable: 'The required wallet service or capability is not available.',
}

const SAFE_RETRY_GUIDANCE: Record<SafeError['retry'], string> = {
  never: 'Automatic retry is disabled for this condition.',
  readAgain: 'Request a fresh read when the service is reachable.',
  reconcile: 'Reconcile the current state from the service before retrying.',
  newReview: 'Start a fresh review before submitting a new request.',
}

/**
 * Sentinel-safe error formatter: derives all text exclusively from the closed
 * schema error enums and never echoes arbitrary strings, raw errors, or payloads.
 */
export function formatSafeErrorForDisplay(error: SafeError): SafeErrorPresentation {
  return {
    code: error.code,
    title: SAFE_ERROR_TITLES[error.code],
    guidance: SAFE_MESSAGE_GUIDANCE[error.message],
    retryGuidance: SAFE_RETRY_GUIDANCE[error.retry],
  }
}

const SAFE_PROGRESS_LABELS: Record<Progress['stage'], string> = {
  queued: 'Queued',
  syncing: 'Synchronizing',
  fetching: 'Fetching resources',
  verifying: 'Verifying resources',
  proving: 'Generating proof',
  submitting: 'Submitting',
  waiting: 'Waiting for service',
}

/**
 * Sentinel-safe progress formatter: uses only the closed stage enum and
 * validated integer percent (0-100) when present.
 */
export function formatSafeProgressLabel(stage: Progress['stage'], percent?: number): string {
  const base = SAFE_PROGRESS_LABELS[stage]
  if (
    percent !== undefined &&
    Number.isInteger(percent) &&
    percent >= 0 &&
    percent <= 100
  ) {
    return `${base} (${percent}%)`
  }
  return base
}

export interface SafeDiagnosticSummary {
  readonly bootstrapPhase: string
  readonly lockState: string
  readonly generation: number
  readonly errorCode: SafeError['code'] | 'none'
}

/**
 * Builds an allowlisted diagnostic summary containing zero wallet IDs,
 * addresses, drafts, or raw payloads.
 */
export function createSafeDiagnosticSummary(input: {
  bootstrapPhase: string
  lockState: string
  generation: number
  errorCode?: SafeError['code'] | null
}): SafeDiagnosticSummary {
  return Object.freeze({
    bootstrapPhase: input.bootstrapPhase,
    lockState: input.lockState,
    generation: input.generation,
    errorCode: input.errorCode ?? 'none',
  })
}

/**
 * Returns a fresh blank draft object with identical keys to replace transient form state.
 */
export function scrubFormDraft<T extends Record<string, string>>(template: T): T {
  const cleared: Record<string, string> = {}
  for (const key of Object.keys(template)) {
    cleared[key] = ''
  }
  return cleared as T
}
