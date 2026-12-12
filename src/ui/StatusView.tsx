import type { SafeError } from '../backend/client'
import { formatSafeErrorForDisplay } from '../session/privacy'

export type StatusKind =
  | 'loading'
  | 'empty'
  | 'unavailable'
  | 'disabled'
  | 'locked'
  | 'error'

export interface StatusAction {
  readonly label: string
  readonly onClick: () => void
  readonly primary?: boolean
  readonly disabled?: boolean
}

export interface StatusViewProps {
  readonly kind: StatusKind
  readonly title: string
  readonly description: string
  readonly safeError?: SafeError | null
  readonly actions?: readonly StatusAction[]
}

const KIND_LABELS: Record<StatusKind, string> = {
  loading: 'Loading',
  empty: 'Empty',
  unavailable: 'Unavailable',
  disabled: 'Disabled',
  locked: 'Locked',
  error: 'Error',
}

export function StatusView({
  kind,
  title,
  description,
  safeError,
  actions,
}: StatusViewProps) {
  const isAlert = kind === 'error' || kind === 'unavailable' || kind === 'locked'
  const formattedError = safeError ? formatSafeErrorForDisplay(safeError) : null

  return (
    <section
      className="pw-status"
      data-status-kind={kind}
      role={isAlert ? 'alert' : 'status'}
      aria-live={isAlert ? 'assertive' : 'polite'}
    >
      <div className="pw-status-badge">{KIND_LABELS[kind]}</div>
      <h2 className="pw-status-title">{title}</h2>
      <p className="pw-status-description">{description}</p>
      {formattedError ? (
        <p className="pw-status-detail" data-error-code={formattedError.code}>
          {formattedError.guidance} {formattedError.retryGuidance}
        </p>
      ) : null}
      {actions && actions.length > 0 ? (
        <div className="pw-actions">
          {actions.map(action => (
            <button
              key={action.label}
              type="button"
              className={action.primary ? 'pw-button pw-button-primary' : 'pw-button'}
              onClick={action.onClick}
              disabled={action.disabled}
            >
              {action.label}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  )
}
