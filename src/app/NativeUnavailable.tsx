import { CONTRACT_VERSION, type SafeError } from '../backend/client'
import type { BootstrapPhase, BootstrapState } from './bootstrap'
import { StatusView } from '../ui/StatusView'

export interface NativeUnavailableProps {
  readonly phase: Exclude<BootstrapPhase, 'loading' | 'ready'>
  readonly safeError: SafeError | null
  readonly incompatibilityReason?: BootstrapState['incompatibilityReason']
  readonly onRetry: () => void
}

const PHASE_COPY: Record<
  Exclude<BootstrapPhase, 'loading' | 'ready'>,
  {
    readonly kind: 'unavailable' | 'error'
    readonly title: string
    readonly description: string
    readonly steps: readonly string[]
  }
> = {
  unavailable: {
    kind: 'unavailable',
    title: 'Wallet service unavailable',
    description:
      'No compatible desktop wallet service is available. Dependent wallet actions are disabled and no demo fallback is active.',
    steps: [
      'Confirm the desktop application was launched with its native Tauri runtime and compatible wallet service.',
      'Ensure no external or demo fallback is substituted when the service is absent.',
      'Retry the connection once the wallet service is ready.',
    ],
  },
  incompatible: {
    kind: 'error',
    title: 'Incompatible wallet service',
    description: `The connected wallet service does not match required IPC contract version ${CONTRACT_VERSION}. Dependent wallet actions are disabled and no demo fallback is active.`,
    steps: [
      `Update the desktop shell and wallet service so both speak IPC ${CONTRACT_VERSION}.`,
      'Retry the compatibility check after restarting the compatible service.',
    ],
  },
  malformed: {
    kind: 'error',
    title: 'Invalid service response',
    description:
      'The wallet service returned a reply that failed IPC contract validation. Dependent wallet actions are disabled and no demo fallback is active.',
    steps: [
      'Do not proceed with sensitive wallet actions until the service responds with valid contract messages.',
      'Verify service health and retry the compatibility check.',
    ],
  },
}

/**
 * Renders the native unavailable, incompatible, or malformed startup/reconnection state
 * with clear recovery guidance, all dependent actions disabled, and zero demo wallet controls.
 */
export function NativeUnavailable({ phase, safeError, incompatibilityReason, onRetry }: NativeUnavailableProps) {
  const copy = phase === 'incompatible' && incompatibilityReason === 'sampleAuthority'
    ? {
        kind: 'error' as const,
        title: 'Desktop service requires protected authority',
        description:
          'The connected service offers simulated or sample authority, which is incompatible with the desktop wallet. Dependent wallet actions are disabled and no demo fallback is active.',
        steps: [
          'Connect a desktop wallet service that declares protected wallet interactions and signing authority.',
          'Retry the compatibility check after restarting the protected service.',
        ],
      }
    : PHASE_COPY[phase]

  return (
    <div className="pw-native-unavailable" data-testid="native-unavailable">
      <StatusView
        kind={copy.kind}
        title={copy.title}
        description={copy.description}
        safeError={safeError}
        actions={[
          {
            label: 'Retry connection',
            onClick: onRetry,
            primary: true,
          },
        ]}
      />

      <section className="pw-panel" aria-label="Service recovery guidance">
        <h2 className="pw-panel-title">Recovery guidance</h2>
        <ul className="pw-guidance-list">
          {copy.steps.map(step => (
            <li key={step}>{step}</li>
          ))}
        </ul>
      </section>
    </div>
  )
}
