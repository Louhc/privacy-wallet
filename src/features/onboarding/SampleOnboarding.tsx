import { useId, useState, type FormEvent } from 'react'
import type { Onboarded, SafeError, Sample, UInt, WalletType } from '../../backend/client'
import type { CapabilityGates } from '../../app/bootstrap'
import { StatusView } from '../../ui/StatusView'

export interface SampleOnboardingProps {
  readonly gates: CapabilityGates
  readonly pending: boolean
  readonly error: SafeError | null
  readonly lastOnboarded: Onboarded | null
  readonly onCreateSample: (setup: Sample) => Promise<unknown>
  readonly onImportSample: (
    importChoice: Sample,
    scanOrigin?: { chainId: UInt; height: UInt },
  ) => Promise<unknown>
}

const UINT_PATTERN = /^(0|[1-9][0-9]*)$/

export function SampleOnboarding({
  gates,
  pending,
  error,
  lastOnboarded,
  onCreateSample,
  onImportSample,
}: SampleOnboardingProps) {
  const createProfileId = useId()
  const createTypeId = useId()
  const importProfileId = useId()
  const importTypeId = useId()
  const useOriginId = useId()
  const originChainId = useId()
  const originHeightId = useId()

  const [createSampleId, setCreateSampleId] = useState<Sample['sampleId']>('sampleA')
  const [createWalletType, setCreateWalletType] = useState<WalletType>('full')

  const [importSampleId, setImportSampleId] = useState<Sample['sampleId']>('sampleB')
  const [importWalletType, setImportWalletType] = useState<WalletType>('viewOnly')
  const [includeScanOrigin, setIncludeScanOrigin] = useState(false)
  const [scanChainId, setScanChainId] = useState<UInt>(gates.networks[0] ?? '1001')
  const [scanHeight, setScanHeight] = useState('0')
  const [scanHeightInvalid, setScanHeightInvalid] = useState(false)

  if (!gates.sampleInteractionsAllowed || (!gates.createSample && !gates.importSample)) {
    return null
  }

  function handleCreateSubmit(event: FormEvent): void {
    event.preventDefault()
    if (pending || !gates.createSample) return
    void onCreateSample({
      kind: 'sample',
      sampleId: createSampleId,
      walletType: createWalletType,
    })
  }

  function handleImportSubmit(event: FormEvent): void {
    event.preventDefault()
    if (pending || !gates.importSample) return
    if (includeScanOrigin) {
      const trimmed = scanHeight.trim()
      if (!UINT_PATTERN.test(trimmed)) {
        setScanHeightInvalid(true)
        return
      }
      setScanHeightInvalid(false)
      void onImportSample(
        { kind: 'sample', sampleId: importSampleId, walletType: importWalletType },
        { chainId: scanChainId, height: trimmed },
      )
      return
    }
    setScanHeightInvalid(false)
    void onImportSample({ kind: 'sample', sampleId: importSampleId, walletType: importWalletType })
  }

  return (
    <div className="pw-onboarding-grid">
      <div className="pw-panel pw-onboarding-notice" role="note">
        <strong>Sample-only demo onboarding:</strong> Only fictitious sample profiles are offered.
        Real recovery phrases, private keys, and credentials are never accepted here.
      </div>

      {error ? (
        <StatusView
          kind="error"
          title="Sample onboarding did not complete"
          description="The wallet service rejected or could not confirm the sample onboarding request."
          safeError={error}
        />
      ) : null}

      {lastOnboarded?.status === 'completed' ? (
        <p className="pw-hint" role="status">
          Last sample wallet added: <code>{lastOnboarded.walletId}</code> (next step:{' '}
          <code>{lastOnboarded.next}</code>).
        </p>
      ) : null}

      <div className="pw-two-col">
        {gates.createSample ? (
          <section className="pw-panel" aria-label="Create sample wallet">
            <h2 className="pw-panel-title">Create sample wallet</h2>
            <p className="pw-hint">
              Creates a fictitious in-memory sample wallet with no real keys or funds.
            </p>
            <form className="pw-form" onSubmit={handleCreateSubmit}>
              <div className="pw-field">
                <label className="pw-label" htmlFor={createProfileId}>
                  Sample profile
                </label>
                <select
                  id={createProfileId}
                  className="pw-select"
                  value={createSampleId}
                  disabled={pending}
                  onChange={e => setCreateSampleId(e.target.value as Sample['sampleId'])}
                >
                  <option value="sampleA">Sample A (Fictitious Profile A)</option>
                  <option value="sampleB">Sample B (Fictitious Profile B)</option>
                </select>
              </div>

              <div className="pw-field">
                <label className="pw-label" htmlFor={createTypeId}>
                  Wallet type
                </label>
                <select
                  id={createTypeId}
                  className="pw-select"
                  value={createWalletType}
                  disabled={pending}
                  onChange={e => setCreateWalletType(e.target.value as WalletType)}
                >
                  <option value="full">Full sample wallet</option>
                  <option value="viewOnly">View-only sample wallet</option>
                </select>
              </div>

              <div className="pw-actions">
                <button
                  type="submit"
                  className="pw-button pw-button-primary"
                  disabled={pending}
                >
                  {pending ? 'Creating sample…' : 'Create sample wallet'}
                </button>
              </div>
            </form>
          </section>
        ) : null}

        {gates.importSample ? (
          <section className="pw-panel" aria-label="Import sample wallet">
            <h2 className="pw-panel-title">Import sample wallet</h2>
            <p className="pw-hint">
              Imports a fictitious sample profile with an optional network-bound scan origin.
            </p>
            <form className="pw-form" onSubmit={handleImportSubmit}>
              <div className="pw-field">
                <label className="pw-label" htmlFor={importProfileId}>
                  Sample profile
                </label>
                <select
                  id={importProfileId}
                  className="pw-select"
                  value={importSampleId}
                  disabled={pending}
                  onChange={e => setImportSampleId(e.target.value as Sample['sampleId'])}
                >
                  <option value="sampleA">Sample A (Fictitious Profile A)</option>
                  <option value="sampleB">Sample B (Fictitious Profile B)</option>
                </select>
              </div>

              <div className="pw-field">
                <label className="pw-label" htmlFor={importTypeId}>
                  Wallet type
                </label>
                <select
                  id={importTypeId}
                  className="pw-select"
                  value={importWalletType}
                  disabled={pending}
                  onChange={e => setImportWalletType(e.target.value as WalletType)}
                >
                  <option value="full">Full sample wallet</option>
                  <option value="viewOnly">View-only sample wallet</option>
                </select>
              </div>

              <div className="pw-checkbox-row">
                <input
                  id={useOriginId}
                  type="checkbox"
                  checked={includeScanOrigin}
                  disabled={pending || gates.networks.length === 0}
                  onChange={e => {
                    setIncludeScanOrigin(e.target.checked)
                    setScanHeightInvalid(false)
                  }}
                />
                <label htmlFor={useOriginId}>Specify network-bound scan origin</label>
              </div>

              {includeScanOrigin ? (
                <div className="pw-inline-fields">
                  <div className="pw-field">
                    <label className="pw-label" htmlFor={originChainId}>
                      Scan network
                    </label>
                    <select
                      id={originChainId}
                      className="pw-select"
                      value={scanChainId}
                      disabled={pending}
                      onChange={e => setScanChainId(e.target.value)}
                    >
                      {gates.networks.map(chainId => (
                        <option key={chainId} value={chainId}>
                          Chain {chainId}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="pw-field">
                    <label className="pw-label" htmlFor={originHeightId}>
                      Scan height
                    </label>
                    <input
                      id={originHeightId}
                      type="text"
                      inputMode="numeric"
                      className="pw-input"
                      value={scanHeight}
                      disabled={pending}
                      aria-invalid={scanHeightInvalid ? 'true' : undefined}
                      onChange={e => {
                        setScanHeight(e.target.value)
                        setScanHeightInvalid(false)
                      }}
                    />
                  </div>
                </div>
              ) : null}

              {scanHeightInvalid ? (
                <p className="pw-field-error" role="alert">
                  Scan height must be a non-negative whole number.
                </p>
              ) : null}

              <div className="pw-actions">
                <button type="submit" className="pw-button" disabled={pending}>
                  {pending ? 'Importing sample…' : 'Import sample wallet'}
                </button>
              </div>
            </form>
          </section>
        ) : null}
      </div>
    </div>
  )
}
