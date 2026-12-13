import type {
  Account,
  Artifact,
  Asset,
  EligibilityEntry,
  EligibilityStatus,
  Network,
  NetworkStatus,
  ProofRequirement,
  Public,
  Resource,
  Sync,
  UInt,
  Value,
} from '../../client'
import type { MockWalletRecord } from './wallets'

export const SAMPLE_CHAIN_ID: UInt = '1001'

export const SAMPLE_NETWORK: Network = Object.freeze({
  chainId: SAMPLE_CHAIN_ID,
  label: 'Sample Privacy Network',
})

export const SAMPLE_SHIELD_SPENDER: Public = Object.freeze({
  kind: 'public',
  chainId: SAMPLE_CHAIN_ID,
  value: 'sample-spender-1001',
})

export const SAMPLE_COMMON_PROOF_RESOURCES: readonly ProofRequirement[] = Object.freeze([
  Object.freeze({ resourceId: 'sample-common-circuit', version: 'v1' }),
])

export const SAMPLE_ASSET_SUSD: Asset = Object.freeze({
  chainId: SAMPLE_CHAIN_ID,
  assetId: 'asset-susd',
  contract: {
    kind: 'public' as const,
    chainId: SAMPLE_CHAIN_ID,
    value: 'sample-token-contract-susd',
  },
  symbol: 'SUSD',
  decimals: '6',
})

export const SAMPLE_ASSET_SETH: Asset = Object.freeze({
  chainId: SAMPLE_CHAIN_ID,
  assetId: 'asset-seth',
  contract: {
    kind: 'public' as const,
    chainId: SAMPLE_CHAIN_ID,
    value: 'sample-token-contract-seth',
  },
  symbol: 'SETH',
  decimals: '18',
})

/**
 * Distinct gas asset ID kept strictly separate from fungible token holdings.
 */
export const SAMPLE_GAS_ASSET_ID = 'asset-sgas'

export const SAMPLE_GAS_ASSET = Object.freeze({
  chainId: SAMPLE_CHAIN_ID,
  assetId: SAMPLE_GAS_ASSET_ID,
  symbol: 'SGAS',
  decimals: '18',
})

export interface MockNetworkRecord {
  network: Network
  status: NetworkStatus
  assets: Asset[]
}

export interface MockPublicAccountRecord {
  walletId: string
  chainId: UInt
  account: Account
}

export interface MockPublicTokenBalanceEntry {
  balance: Value
  /** Allowances keyed by `${spender.chainId}:${spender.value}` */
  allowancesBySpender?: Record<string, UInt>
  /** Optional convenience fallback allowance for the default sample spender */
  allowance?: UInt
}

export interface MockPublicBalancesRecord {
  walletId: string
  chainId: UInt
  accountId: string
  gas: Value
  tokens: MockPublicTokenBalanceEntry[]
  revision: bigint
  unavailable?: boolean
}

export interface MockReservationRecord {
  operationId: string
  walletId: string
  chainId: UInt
  assetId: string
  units: UInt
  /** Service-only internal input IDs held by this reservation; never serialized over IPC. */
  inputIds?: string[]
}

export interface MockPrivateInputRecord {
  /** Service-only invented eligible note/input ID; never serialized over IPC. */
  inputId: string
  units: UInt
  reservedByOperationId?: string
  spentByOperationId?: string
}

export interface MockPendingChangeRecord {
  operationId: string
  assetId: string
  units: UInt
  bucket: 'incoming' | 'ineligible'
}

export type ShieldReceiptBucket = 'pendingDeposit' | 'incoming' | 'ineligible' | 'spendable'

export interface MockReceiptAttributionRecord {
  attributionId: string
  assetId: string
  units: UInt
  bucket: ShieldReceiptBucket
  stageRank: number
  revision: bigint
  reversed?: boolean
}

export interface MockRawPrivateAssetBuckets {
  assetId: string
  spendable: UInt
  incoming: UInt
  pendingDeposit: UInt
  reserved: UInt
  ineligible?: UInt
  eligibility?: EligibilityEntry[]
  /** Optional service-only discrete eligible inputs for whole-input reservation accounting. */
  inputs?: MockPrivateInputRecord[]
  /** Optional overlap fields normalized by private-balances.ts before reporting */
  overlappingReservedInSpendable?: UInt
  overlappingPendingInIncoming?: UInt
}

export interface MockPrivateBalancesRecord {
  walletId: string
  chainId: UInt
  eligibilityStatus?: EligibilityStatus
  assets: MockRawPrivateAssetBuckets[]
  reservations: MockReservationRecord[]
  /** Deduplicated attribution ledger keyed by attributionId for self/scanned deposits */
  attributions?: Record<string, MockReceiptAttributionRecord>
  /** Unavailable change outputs awaiting service eligibility promotion, keyed by operationId */
  pendingChange?: Record<string, MockPendingChangeRecord[]>
  settledReservations?: Record<string, MockReservationRecord[]>
  revision: bigint
  unavailable?: boolean
}

export interface MockHoldingsSeedBundle {
  publicAccounts: MockPublicAccountRecord[]
  publicBalances: MockPublicBalancesRecord[]
  privateBalances: MockPrivateBalancesRecord[]
  syncStates: Sync[]
  artifacts: Artifact[]
}

export function spenderAllowanceKey(spender: Public): string {
  return `${spender.chainId}:${spender.value}`
}

export const SAMPLE_AVAILABLE_NETWORK_STATUS: Extract<NetworkStatus, { available: true }> = {
  chainId: SAMPLE_CHAIN_ID,
  available: true,
  deploymentId: 'sample-railgun-deployment-1001',
  protocolVersion: 'sample-railgun-v1',
  gasAsset: { ...SAMPLE_GAS_ASSET },
  height: '1000',
  shieldSpender: { ...SAMPLE_SHIELD_SPENDER },
  proofResources: SAMPLE_COMMON_PROOF_RESOURCES.map(req => ({ ...req })),
  methods: ['broadcaster', 'selfRelay'],
  feeAssets: [SAMPLE_ASSET_SUSD.assetId, SAMPLE_ASSET_SETH.assetId],
  senderVisibility: ['hidden', 'disclosed'],
}

export function createDefaultSampleNetworks(): MockNetworkRecord[] {
  return [
    {
      network: { ...SAMPLE_NETWORK },
      status: structuredClone(SAMPLE_AVAILABLE_NETWORK_STATUS),
      assets: [{ ...SAMPLE_ASSET_SUSD }, { ...SAMPLE_ASSET_SETH }],
    },
  ]
}

export interface PreparedWalletHoldingsOptions {
  walletId: string
  chainId?: UInt
  accountId?: string
  nowUtc: string
}

/**
 * Creates prepared fictitious public, private, sync, and artifact readiness records
 * for one sample wallet:
 * - SUSD (6 decimals): 6 spendable + 2 incoming + 1 pendingDeposit + 1 reserved = 10 tracked
 *   with a matching reservation entry explaining the 1 reserved SUSD.
 * - SETH (18 decimals): 1.000000000000000001 private spendable and 9007199254740993 public units.
 * - Distinct SGAS balance kept separate from token holdings.
 * - Paused/stale sync (600/1000) and missing common proof resource v1 for Story 2 readiness tests.
 */
export function createPreparedWalletHoldings(
  options: PreparedWalletHoldingsOptions,
): MockHoldingsSeedBundle {
  const chainId = options.chainId ?? SAMPLE_CHAIN_ID
  const { walletId, accountId, nowUtc } = options
  const defaultSpenderKey = spenderAllowanceKey(SAMPLE_SHIELD_SPENDER)

  const publicAccounts: MockPublicAccountRecord[] = [
    {
      walletId,
      chainId,
      account:
        accountId !== undefined
          ? {
              kind: 'linked',
              accountId,
              address: {
                kind: 'public',
                chainId,
                value: `sample-pub-addr-${accountId.replace(/^sample-acct-/, '')}`,
              },
              signerAvailable: true,
              shieldPreparation: 'notRequired',
            }
          : { kind: 'absent' },
    },
  ]

  const publicBalances: MockPublicBalancesRecord[] =
    accountId !== undefined
      ? [
          {
            walletId,
            chainId,
            accountId,
            gas: {
              chainId,
              assetId: SAMPLE_GAS_ASSET_ID,
              units: '500000000000000000',
            },
            tokens: [
              {
                balance: {
                  chainId,
                  assetId: SAMPLE_ASSET_SUSD.assetId,
                  units: '25000000',
                },
                allowancesBySpender: {
                  [defaultSpenderKey]: '10000000',
                },
              },
              {
                balance: {
                  chainId,
                  assetId: SAMPLE_ASSET_SETH.assetId,
                  units: '9007199254740993',
                },
                allowancesBySpender: {
                  [defaultSpenderKey]: '0',
                },
              },
            ],
            revision: 1n,
          },
        ]
      : []

  const privateBalances: MockPrivateBalancesRecord[] =
    accountId !== undefined
      ? [
          {
            walletId,
            chainId,
            assets: [
              {
                assetId: SAMPLE_ASSET_SUSD.assetId,
                spendable: '6000000',
                incoming: '2000000',
                pendingDeposit: '1000000',
                reserved: '1000000',
              },
              {
                assetId: SAMPLE_ASSET_SETH.assetId,
                spendable: '1000000000000000001',
                incoming: '0',
                pendingDeposit: '0',
                reserved: '0',
              },
            ],
            reservations: [
              {
                operationId: `op-prepared-res-${walletId}`,
                walletId,
                chainId,
                assetId: SAMPLE_ASSET_SUSD.assetId,
                units: '1000000',
              },
            ],
            revision: 1n,
          },
        ]
      : [
          {
            walletId,
            chainId,
            assets: [
              {
                assetId: SAMPLE_ASSET_SUSD.assetId,
                spendable: '0',
                incoming: '500000',
                pendingDeposit: '0',
                reserved: '0',
              },
              {
                assetId: SAMPLE_ASSET_SETH.assetId,
                spendable: '0',
                incoming: '0',
                pendingDeposit: '0',
                reserved: '0',
              },
            ],
            reservations: [],
            revision: 1n,
          },
        ]

  const syncStates: Sync[] = [
    {
      scope: { walletId, chainId },
      origin: '0',
      current: '600',
      target: '1000',
      stage: 'stale',
      eligibilityStage: 'ready',
      supportedActions: ['scan'],
      updatedAt: nowUtc,
      canRetry: true,
      revision: '1',
    },
  ]

  const artifacts: Artifact[] = SAMPLE_COMMON_PROOF_RESOURCES.map(req => {
    const resourceRef: Resource = {
      scope: { walletId, chainId },
      resourceId: req.resourceId,
      version: req.version,
    }
    return {
      resourceRef,
      stage: 'missing',
      canRetry: true,
      revision: '1',
    }
  })

  return {
    publicAccounts,
    publicBalances,
    privateBalances,
    syncStates,
    artifacts,
  }
}

export function createDefaultHoldingsFixtures(
  wallets: readonly MockWalletRecord[],
  nowUtc: string,
): MockHoldingsSeedBundle {
  const bundle: MockHoldingsSeedBundle = {
    publicAccounts: [],
    publicBalances: [],
    privateBalances: [],
    syncStates: [],
    artifacts: [],
  }

  for (const wallet of wallets) {
    const prepared = createPreparedWalletHoldings({
      walletId: wallet.walletId,
      ...(wallet.accountId !== undefined ? { accountId: wallet.accountId } : {}),
      nowUtc,
    })
    bundle.publicAccounts.push(...prepared.publicAccounts)
    bundle.publicBalances.push(...prepared.publicBalances)
    bundle.privateBalances.push(...prepared.privateBalances)
    bundle.syncStates.push(...prepared.syncStates)
    bundle.artifacts.push(...prepared.artifacts)
  }

  return bundle
}
