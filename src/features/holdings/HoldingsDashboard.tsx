import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  Account,
  Action,
  Artifact,
  BackendClient,
  PrivateBalances,
  PublicBalances,
  Resource,
  SafeError,
  Scope,
  Sync,
  SyncAction,
  Value,
} from '../../backend/client'
import type { CapabilityGates } from '../../app/bootstrap'
import type { DiscoveryState } from '../../session/discovery'
import type { SensitiveCleanupRegistry } from '../../session/privacy'
import { StatusView } from '../../ui/StatusView'
import { formatExactUnits, sumExactUnits, validateAssetDecimals } from './amounts'
import { ReadinessGate } from './ReadinessGate'
import { ReadinessPanel } from './ReadinessPanel'

export interface HoldingsDashboardProps {
  readonly client: BackendClient
  readonly scope: Scope
  readonly generation: number
  readonly discovery: DiscoveryState
  readonly permissions: ReadonlySet<Action>
  readonly gates: CapabilityGates
  readonly cleanup: SensitiveCleanupRegistry
  readonly refreshVersion: number
}

interface HoldingsData {
  readonly loading: boolean
  readonly privateBalances: PrivateBalances | null
  readonly privateBalancesError: SafeError | null
  readonly publicAccount: Account | null
  readonly publicBalances: PublicBalances | null
  readonly publicBalancesError: SafeError | null
  readonly sync: Sync | null
  readonly syncError: SafeError | null
  readonly artifacts: readonly Artifact[]
  readonly artifactsError: SafeError | null
}

const EMPTY_DATA: HoldingsData = {
  loading: false,
  privateBalances: null,
  privateBalancesError: null,
  publicAccount: null,
  publicBalances: null,
  publicBalancesError: null,
  sync: null,
  syncError: null,
  artifacts: [],
  artifactsError: null,
}

function recoveryKey(kind: 'sync' | 'prepare'): string {
  return `${kind}-${globalThis.crypto.randomUUID()}`
}

export function HoldingsDashboard({
  client,
  scope,
  generation,
  discovery,
  permissions,
  gates,
  cleanup,
  refreshVersion,
}: HoldingsDashboardProps) {
  const [data, setData] = useState<HoldingsData>({ ...EMPTY_DATA, loading: true })
  const [loadVersion, setLoadVersion] = useState(0)
  const [pendingRecovery, setPendingRecovery] = useState<string | null>(null)
  const [recoveryError, setRecoveryError] = useState<SafeError | null>(null)
  const requestVersionRef = useRef(0)
  const pendingRecoveryRef = useRef<string | null>(null)
  const mountedRef = useRef(true)
  const scopeIdentity = `${scope.walletId}:${scope.chainId}:${generation}`
  const scopeIdentityRef = useRef(scopeIdentity)
  scopeIdentityRef.current = scopeIdentity

  const reload = useCallback(() => setLoadVersion(version => version + 1), [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      requestVersionRef.current += 1
    }
  }, [])

  useEffect(() => {
    return cleanup.register(() => {
      requestVersionRef.current += 1
      pendingRecoveryRef.current = null
      setData(EMPTY_DATA)
      setPendingRecovery(null)
      setRecoveryError(null)
    })
  }, [cleanup])

  useEffect(() => {
    const requestVersion = ++requestVersionRef.current
    const capturedScope = { walletId: scope.walletId, chainId: scope.chainId }
    const requirements = discovery.commonProofRequirements.map(requirement => ({ ...requirement }))
    const spender = discovery.shieldSpender ? { ...discovery.shieldSpender } : null

    setData({ ...EMPTY_DATA, loading: true })
    setRecoveryError(null)

    if (discovery.availability !== 'available') {
      setData(EMPTY_DATA)
      return () => {
        if (requestVersionRef.current === requestVersion) requestVersionRef.current += 1
      }
    }

    let active = true

    async function load(): Promise<void> {
      const [privateResult, accountResult, syncResult, ...artifactResults] = await Promise.all([
        client.getPrivateBalances({ scope: capturedScope }),
        client.getPublicAccount({ scope: capturedScope }),
        client.getSyncStatus({ scope: capturedScope }),
        ...requirements.map(requirement =>
          client.getArtifactStatus({
            resourceRef: {
              scope: capturedScope,
              resourceId: requirement.resourceId,
              version: requirement.version,
            },
          }),
        ),
      ])

      if (!active || requestVersionRef.current !== requestVersion) return

      let publicBalances: PublicBalances | null = null
      let publicBalancesError: SafeError | null = null
      const account = accountResult.ok ? accountResult.result : null
      if (account?.kind === 'linked') {
        const publicResult = await client.getPublicBalances({
          scope: capturedScope,
          accountId: account.accountId,
          ...(spender ? { spender } : {}),
        })
        if (!active || requestVersionRef.current !== requestVersion) return
        if (publicResult.ok) publicBalances = publicResult.result
        else publicBalancesError = publicResult.error
      } else if (!accountResult.ok) {
        publicBalancesError = accountResult.error
      }

      const artifacts: Artifact[] = []
      let artifactsError: SafeError | null = null
      for (const result of artifactResults) {
        if (result.ok) artifacts.push(result.result)
        else artifactsError ??= result.error
      }

      setData({
        loading: false,
        privateBalances: privateResult.ok ? privateResult.result : null,
        privateBalancesError: privateResult.ok ? null : privateResult.error,
        publicAccount: account,
        publicBalances,
        publicBalancesError,
        sync: syncResult.ok ? syncResult.result : null,
        syncError: syncResult.ok ? null : syncResult.error,
        artifacts,
        artifactsError,
      })
    }

    void load()
    return () => {
      active = false
      if (requestVersionRef.current === requestVersion) requestVersionRef.current += 1
    }
  }, [
    client,
    scope.walletId,
    scope.chainId,
    generation,
    discovery.availability,
    discovery.configEpoch,
    discovery.commonProofRequirements,
    discovery.shieldSpender,
    refreshVersion,
    loadVersion,
  ])

  async function startSync(action: SyncAction): Promise<void> {
    if (pendingRecoveryRef.current !== null) return
    const capturedScopeIdentity = scopeIdentity
    pendingRecoveryRef.current = action
    setPendingRecovery(action)
    setRecoveryError(null)

    const result = await client.startSync(
      { scope: { walletId: scope.walletId, chainId: scope.chainId }, action },
      { idempotencyKey: recoveryKey('sync') },
    )
    if (!mountedRef.current || scopeIdentityRef.current !== capturedScopeIdentity) return

    pendingRecoveryRef.current = null
    setPendingRecovery(null)
    if (!result.ok) setRecoveryError(result.error)
    else setData(current => ({ ...current, sync: result.result }))
    reload()
  }

  async function prepareArtifact(resourceRef: Resource): Promise<void> {
    if (pendingRecoveryRef.current !== null) return
    const key = `artifact:${resourceRef.resourceId}:${resourceRef.version}`
    const capturedScopeIdentity = scopeIdentity
    pendingRecoveryRef.current = key
    setPendingRecovery(key)
    setRecoveryError(null)

    const result = await client.ensureArtifacts(
      { resourceRef },
      { idempotencyKey: recoveryKey('prepare') },
    )
    if (!mountedRef.current || scopeIdentityRef.current !== capturedScopeIdentity) return

    pendingRecoveryRef.current = null
    setPendingRecovery(null)
    if (!result.ok) {
      setRecoveryError(result.error)
    } else {
      setData(current => ({
        ...current,
        artifacts: [
          ...current.artifacts.filter(
            artifact =>
              artifact.resourceRef.resourceId !== resourceRef.resourceId ||
              artifact.resourceRef.version !== resourceRef.version,
          ),
          result.result,
        ],
      }))
    }
    reload()
  }

  function metadata(assetId: string) {
    return discovery.assets.find(
      item => item.asset.chainId === scope.chainId && item.asset.assetId === assetId,
    ) ?? null
  }

  function exactValue(assetId: string, units: string): string {
    const asset = metadata(assetId)
    if (!asset) return `${units} base units (${assetId})`
    const formatted = formatExactUnits(units, asset.asset.decimals)
    return formatted.ok
      ? `${formatted.display} ${asset.asset.symbol}`
      : `${units} base units (${asset.asset.symbol}; display precision unsupported)`
  }

  function exactGasValue(gas: Value): string {
    const gasAsset = discovery.status?.available ? discovery.status.gasAsset : null
    if (gasAsset && gasAsset.chainId === gas.chainId && gasAsset.assetId === gas.assetId) {
      const precision = validateAssetDecimals(gasAsset.decimals)
      if (!precision.ok) {
        return `${gas.units} base units (${gasAsset.symbol}; display precision unsupported)`
      }
      const formatted = formatExactUnits(gas.units, gasAsset.decimals)
      return formatted.ok
        ? `${formatted.display} ${gasAsset.symbol}`
        : `${gas.units} base units (${gasAsset.symbol}; display precision unsupported)`
    }
    return exactValue(gas.assetId, gas.units)
  }

  function renderAssetIdentity(assetId: string) {
    const asset = metadata(assetId)?.asset ?? null
    if (!asset) return <code>{assetId}</code>
    return (
      <span className="pw-asset-identity">
        <strong>{asset.symbol}</strong>{' '}
        <span className="pw-hint">
          (<code>{asset.assetId}</code>
          {asset.contract.value !== asset.assetId ? (
            <> · <code>{asset.contract.value}</code></>
          ) : null})
        </span>
      </span>
    )
  }

  const privateRows = data.privateBalances?.assets ?? []

  if (data.loading) {
    return (
      <StatusView
        kind="loading"
        title="Loading current holdings"
        description="Reading scoped balances and readiness from the wallet service."
      />
    )
  }

  return (
    <>
      <section className="pw-panel" aria-label="Holdings">
        <div className="pw-panel-header">
          <div>
            <h2 className="pw-panel-title">Holdings</h2>
            <p className="pw-hint">
              Public tokens, network gas, and private availability buckets are reported separately.
            </p>
          </div>
          <button
            type="button"
            className="pw-button"
            disabled={data.loading}
            onClick={reload}
          >
            {data.loading ? 'Refreshing…' : 'Refresh holdings'}
          </button>
        </div>

        <div className="pw-holdings-group" data-testid="public-holdings">
          <h3 className="pw-subsection-title">Public account and network gas</h3>
          {data.publicBalances ? (
            <>
              <p className="pw-hint">
                Account {data.publicBalances.accountId} · Shield spender{' '}
                <code>{'spender' in data.publicBalances ? data.publicBalances.spender.value : 'Not requested'}</code>
              </p>
              <div className="pw-meta-item" data-testid="gas-balance">
                <strong>Network gas:</strong>{' '}
                {exactGasValue(data.publicBalances.gas)}
                <span className="pw-disclosure">Gas is never added to token or private balances.</span>
              </div>
              <div className="pw-table-scroll" tabIndex={0} aria-label="Public token balances">
                <table className="pw-holdings-table">
                  <thead>
                    <tr><th scope="col">Asset</th><th scope="col">Public balance</th><th scope="col">Spender allowance</th></tr>
                  </thead>
                  <tbody>
                    {data.publicBalances.tokens.map(token => (
                      <tr key={token.balance.assetId}>
                        <th scope="row">{renderAssetIdentity(token.balance.assetId)}</th>
                        <td data-testid={`public-balance-${token.balance.assetId}`}>
                          {exactValue(token.balance.assetId, token.balance.units)}
                        </td>
                        <td data-testid={`public-allowance-${token.balance.assetId}`}>
                          {'allowance' in token
                            ? exactValue(token.balance.assetId, token.allowance)
                            : 'Not requested'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : data.publicAccount?.kind === 'absent' ? (
            <p className="pw-hint">No public account is linked for this wallet and network.</p>
          ) : (
            <StatusView
              kind="unavailable"
              title="Public balances unavailable"
              description="Public token and allowance values cannot be inferred from private balances or zero."
              safeError={data.publicBalancesError}
            />
          )}
        </div>

        <div className="pw-holdings-group">
          <h3 className="pw-subsection-title">Private availability</h3>
          {data.privateBalances ? (
            <>
              <p className="pw-hint" data-testid="private-eligibility-status">
                Eligibility status: <strong>{data.privateBalances.eligibilityStatus}</strong>
              </p>
              <div className="pw-table-scroll" tabIndex={0} aria-label="Private asset balances">
                <table className="pw-holdings-table">
                  <thead>
                    <tr>
                      <th scope="col">Asset</th><th scope="col">Tracked</th><th scope="col">Spendable</th>
                      <th scope="col">Incoming</th><th scope="col">Pending deposit</th><th scope="col">Reserved</th>
                      <th scope="col">Ineligible</th>
                    </tr>
                  </thead>
                  <tbody>
                    {privateRows.map(row => {
                      const tracked = sumExactUnits([
                        row.spendable,
                        row.incoming,
                        row.pendingDeposit,
                        row.reserved,
                        row.ineligible,
                      ])
                      const symbol = metadata(row.assetId)?.asset.symbol ?? row.assetId
                      return (
                        <tr key={row.assetId} data-testid={`private-asset-${row.assetId}`}>
                          <th scope="row">
                            {renderAssetIdentity(row.assetId)}
                            {row.eligibility.length > 0 ? (
                              <ul className="pw-readiness-list" aria-label={`${symbol} eligibility reasons`}>
                                {row.eligibility.map(entry => (
                                  <li key={`${entry.reason}:${entry.bucket}`} data-testid={`eligibility-${entry.reason}`}>
                                    <strong>{entry.reason}</strong>: {exactValue(row.assetId, entry.units)} in {entry.bucket}.
                                    {entry.recoveryAction ? ` Recovery: ${entry.recoveryAction}.` : ''}
                                    {entry.unavailableReason ? ` Reason: ${entry.unavailableReason}.` : ''}
                                  </li>
                                ))}
                              </ul>
                            ) : null}
                          </th>
                          <td data-testid="tracked-balance">{exactValue(row.assetId, tracked)}</td>
                          <td data-testid="spendable-balance">{exactValue(row.assetId, row.spendable)}</td>
                          <td data-testid="incoming-balance">{exactValue(row.assetId, row.incoming)}</td>
                          <td data-testid="pending-deposit-balance">{exactValue(row.assetId, row.pendingDeposit)}</td>
                          <td data-testid="reserved-balance">{exactValue(row.assetId, row.reserved)}</td>
                          <td data-testid="ineligible-balance">{exactValue(row.assetId, row.ineligible)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <p className="pw-disclosure" data-testid="reservation-explanation">
                Reserved funds are held by wallet operations for their reviewed intents. They are
                already included once in tracked funds and are not spendable. Operation activity
                provides the operation-level reservation breakdown.
              </p>
            </>
          ) : (
            <div data-testid="private-balances-unavailable">
              <StatusView
                kind="unavailable"
                title="Private balances unavailable"
                description="Unavailable balances are different from zero. Spending remains blocked until a current scoped read succeeds."
                safeError={data.privateBalancesError}
              />
            </div>
          )}
        </div>
      </section>

      <section className="pw-panel" aria-label="Readiness and amount readiness check">
        <ReadinessPanel
          networkAvailability={discovery.availability}
          sync={data.sync}
          syncError={data.syncError}
          requirements={discovery.commonProofRequirements}
          artifacts={data.artifacts}
          artifactsError={data.artifactsError}
          permissions={permissions}
          gates={gates}
          pendingRecovery={pendingRecovery}
          recoveryError={recoveryError}
          onStartSync={action => void startSync(action)}
          onPrepareArtifact={resourceRef => void prepareArtifact(resourceRef)}
        />
        <ReadinessGate
          key={`${scope.walletId}:${scope.chainId}:${generation}`}
          assets={discovery.assets}
          privateBalances={data.privateBalances}
          privateBalancesError={data.privateBalancesError}
          networkAvailability={discovery.availability}
          sync={data.sync}
          syncError={data.syncError}
          requirements={discovery.commonProofRequirements}
          artifacts={data.artifacts}
          artifactsError={data.artifactsError}
          permissions={permissions}
        />
      </section>
    </>
  )
}
