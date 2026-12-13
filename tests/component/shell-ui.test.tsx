import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '../../src/app/App'
import { DemoApp } from '../../src/app/DemoApp'
import { AppShell } from '../../src/ui/AppShell'
import { ReviewDialog } from '../../src/ui/ReviewDialog'
import { StatusView, type StatusKind } from '../../src/ui/StatusView'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import { createNativeClient } from '../../src/backend/native/client'

describe('Shared accessible UI shell, status views, and dialog focus (T027/T023)', () => {
  it('renders distinct accessible presentations for all six status kinds', () => {
    const kinds: StatusKind[] = ['loading', 'empty', 'unavailable', 'disabled', 'locked', 'error']

    for (const kind of kinds) {
      const { unmount } = render(
        <StatusView
          kind={kind}
          title={`Title for ${kind}`}
          description={`Description for ${kind}`}
          safeError={
            kind === 'error'
              ? { code: 'invalid', message: 'refresh', retry: 'readAgain' }
              : null
          }
        />,
      )
      const region = document.querySelector(`[data-status-kind="${kind}"]`)
      expect(region).not.toBeNull()
      expect(screen.getByText(`Title for ${kind}`)).toBeInTheDocument()
      unmount()
    }
  })

  it('traps Tab focus inside ReviewDialog, closes on Escape, and restores focus to trigger', async () => {
    const user = userEvent.setup()

    function Harness() {
      const [open, setOpen] = useState(false)
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open review
          </button>
          <ReviewDialog
            open={open}
            title="Review terms"
            description="Inspect all parameters before continuing."
            onClose={() => setOpen(false)}
            footer={
              <button type="button" onClick={() => setOpen(false)}>
                Confirm review
              </button>
            }
          >
            <p>Sample terms content</p>
          </ReviewDialog>
        </div>
      )
    }

    render(<Harness />)
    const trigger = screen.getByRole('button', { name: 'Open review' })
    trigger.focus()
    expect(trigger).toHaveFocus()

    await user.click(trigger)
    const dialog = screen.getByRole('dialog', { name: 'Review terms' })
    expect(dialog).toBeInTheDocument()

    // Focus moves inside dialog (first focusable button: Close).
    const closeButton = screen.getByRole('button', { name: 'Close dialog' })
    const confirmButton = screen.getByRole('button', { name: 'Confirm review' })
    expect(closeButton).toHaveFocus()

    // Tab cycles within the dialog and wraps back around.
    await user.tab() // body (tabIndex=0)
    await user.tab() // Confirm review
    expect(confirmButton).toHaveFocus()
    await user.tab() // wraps back to Close
    expect(closeButton).toHaveFocus()

    // Shift+Tab wraps back to last focusable element inside dialog.
    await user.tab({ shift: true })
    expect(confirmButton).toHaveFocus()

    // Escape closes dialog and restores focus to the trigger button.
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('supports arrow-key navigation in AppShell while skipping disabled sections', async () => {
    const user = userEvent.setup()
    let selected = 'overview'

    render(
      <AppShell
        title="Privacy Wallet"
        environmentLabel="Demo Preview"
        demoBannerText="Fictitious data only"
        navItems={[
          { id: 'overview', label: 'Overview' },
          { id: 'payments', label: 'Payments', disabled: true },
          { id: 'activity', label: 'Activity' },
        ]}
        activeNavId={selected}
        onSelectNav={id => {
          selected = id
        }}
      >
        <p>Main view</p>
      </AppShell>,
    )

    const overview = screen.getByRole('button', { name: 'Overview' })
    const payments = screen.getByRole('button', { name: 'Payments' })
    const activity = screen.getByRole('button', { name: 'Activity' })

    expect(payments).toBeDisabled()
    overview.focus()
    await user.keyboard('{ArrowDown}')
    expect(activity).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(selected).toBe('activity')
  })

  it('renders ready demo state with mock client and unavailable state with missing native runtime', async () => {
    const mockClient = createMockClient(createMockService())
    const { unmount } = render(
      <DemoApp
        client={mockClient}
        environment={{
          label: 'Demo Preview',
          allowSampleInteractions: true,
          demoBannerText: 'Offline demo preview using fictitious sample data only.',
        }}
      />,
    )

    await waitFor(() => {
      expect(document.querySelector('[data-bootstrap-phase="ready"]')).not.toBeNull()
    })
    expect(document.querySelector('[data-demo-banner="true"]')).not.toBeNull()
    unmount()

    const nativeClient = createNativeClient({
      transport: {
        isAvailable: () => false,
        invoke: async () => ({}),
        createProgressChannel: () => ({ handle: null, dispose: () => {} }),
        listenRefresh: async () => () => {},
      },
    })
    render(
      <App
        client={nativeClient}
        environment={{
          label: 'Desktop',
          allowSampleInteractions: false,
        }}
      />,
    )

    await waitFor(() => {
      expect(document.querySelector('[data-bootstrap-phase="unavailable"]')).not.toBeNull()
    })
    expect(document.querySelector('[data-demo-banner="true"]')).toBeNull()
    expect(screen.getByRole('button', { name: 'Overview' })).toBeDisabled()
  })
})
