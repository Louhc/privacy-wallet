import { useEffect, useId, useRef, type ReactNode } from 'react'

export interface ReviewDialogProps {
  readonly open: boolean
  readonly title: string
  readonly description?: string
  readonly children: ReactNode
  readonly footer?: ReactNode
  readonly onClose: () => void
  readonly dismissDisabled?: boolean
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
    element => !element.hasAttribute('disabled') && element.getAttribute('aria-hidden') !== 'true',
  )
}

export function ReviewDialog({
  open,
  title,
  description,
  children,
  footer,
  onClose,
  dismissDisabled = false,
}: ReviewDialogProps) {
  const titleId = useId()
  const descriptionId = useId()
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(onClose)
  const dismissDisabledRef = useRef(dismissDisabled)
  onCloseRef.current = onClose
  dismissDisabledRef.current = dismissDisabled

  useEffect(() => {
    if (!open) {
      return
    }

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null

    const dialog = dialogRef.current
    if (dialog) {
      const focusable = getFocusableElements(dialog)
      const firstTarget = focusable[0] ?? dialog
      firstTarget.focus()
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      const currentDialog = dialogRef.current
      if (!currentDialog) return

      if (event.key === 'Escape') {
        if (!dismissDisabledRef.current) {
          event.preventDefault()
          onCloseRef.current()
        }
        return
      }

      if (event.key !== 'Tab') {
        return
      }

      const focusable = getFocusableElements(currentDialog)
      if (focusable.length === 0) {
        event.preventDefault()
        currentDialog.focus()
        return
      }

      const first = focusable[0]!
      const last = focusable[focusable.length - 1]!
      const active = document.activeElement

      if (event.shiftKey) {
        if (active === first || !currentDialog.contains(active)) {
          event.preventDefault()
          last.focus()
        }
      } else if (active === last || !currentDialog.contains(active)) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      const previous = previousFocusRef.current
      previousFocusRef.current = null
      if (previous && previous.isConnected) {
        previous.focus()
      }
    }
  }, [open])

  if (!open) {
    return null
  }

  return (
    <div className="pw-dialog-backdrop" data-review-dialog="true">
      <div
        ref={dialogRef}
        className="pw-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
      >
        <div className="pw-dialog-header">
          <h2 id={titleId} className="pw-dialog-title">
            {title}
          </h2>
          <button
            type="button"
            className="pw-button"
            onClick={onClose}
            disabled={dismissDisabled}
            aria-label="Close dialog"
          >
            Close
          </button>
        </div>
        <div className="pw-dialog-body" tabIndex={0}>
          {description ? (
            <p id={descriptionId} className="pw-status-description">
              {description}
            </p>
          ) : null}
          {children}
        </div>
        {footer ? <div className="pw-dialog-footer">{footer}</div> : null}
      </div>
    </div>
  )
}
