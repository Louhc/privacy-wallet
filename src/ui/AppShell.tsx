import { useRef, type KeyboardEvent, type ReactNode } from 'react'

export interface NavItem {
  readonly id: string
  readonly label: string
  readonly disabled?: boolean
  readonly badge?: string
}

export interface AppShellProps {
  readonly title: string
  readonly environmentLabel: string
  readonly demoBannerText?: string
  readonly navItems: readonly NavItem[]
  readonly activeNavId: string
  readonly onSelectNav: (id: string) => void
  readonly headerActions?: ReactNode
  readonly announcement?: string
  readonly bootstrapPhase?: string
  readonly children: ReactNode
}

export function AppShell({
  title,
  environmentLabel,
  demoBannerText,
  navItems,
  activeNavId,
  onSelectNav,
  headerActions,
  announcement,
  bootstrapPhase,
  children,
}: AppShellProps) {
  const navRefs = useRef<(HTMLButtonElement | null)[]>([])

  function handleNavKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') {
      return
    }
    const enabledIndices = navItems
      .map((item, idx) => (item.disabled ? -1 : idx))
      .filter(idx => idx >= 0)
    if (enabledIndices.length === 0) return

    event.preventDefault()
    const currentIndex = navRefs.current.findIndex(el => el === document.activeElement)
    const enabledPos = enabledIndices.indexOf(currentIndex)

    let targetIndex = enabledIndices[0]!
    if (event.key === 'Home') {
      targetIndex = enabledIndices[0]!
    } else if (event.key === 'End') {
      targetIndex = enabledIndices[enabledIndices.length - 1]!
    } else if (event.key === 'ArrowDown') {
      targetIndex = enabledIndices[(enabledPos + 1) % enabledIndices.length]!
    } else if (event.key === 'ArrowUp') {
      targetIndex =
        enabledIndices[(enabledPos - 1 + enabledIndices.length) % enabledIndices.length]!
    }
    navRefs.current[targetIndex]?.focus()
  }

  return (
    <div
      className="pw-shell"
      data-app-shell="true"
      data-bootstrap-phase={bootstrapPhase}
    >
      <a className="pw-skip-link" href="#main-content">
        Skip to main content
      </a>

      {demoBannerText ? (
        <div className="pw-demo-banner" role="note" data-demo-banner="true">
          <span className="pw-demo-pill">Demo</span>
          <span>{demoBannerText}</span>
        </div>
      ) : null}

      <header className="pw-header">
        <div className="pw-brand">
          <h1 className="pw-brand-title">{title}</h1>
          <span className="pw-brand-env">{environmentLabel}</span>
        </div>
        {headerActions ? <div className="pw-header-actions">{headerActions}</div> : null}
      </header>

      <div className="pw-body">
        <nav
          className="pw-nav"
          aria-label="Wallet sections"
          onKeyDown={handleNavKeyDown}
        >
          {navItems.map((item, index) => {
            const isCurrent = !item.disabled && item.id === activeNavId
            return (
              <button
                key={item.id}
                ref={el => {
                  navRefs.current[index] = el
                }}
                type="button"
                className="pw-nav-button"
                disabled={item.disabled}
                aria-current={isCurrent ? 'page' : undefined}
                onClick={() => {
                  if (!item.disabled) {
                    onSelectNav(item.id)
                  }
                }}
              >
                <span>{item.label}</span>
                {item.badge ? <span>{item.badge}</span> : null}
              </button>
            )
          })}
        </nav>

        <main id="main-content" className="pw-main" tabIndex={-1}>
          {children}
        </main>
      </div>

      <div className="pw-sr-only" role="status" aria-live="polite">
        {announcement ?? ''}
      </div>
    </div>
  )
}
