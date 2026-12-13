import type { Action, Private, Sample, UInt, WalletType } from '../../client'

export const SAMPLE_FULL_WALLET_ID = 'sample-wallet-a'
export const SAMPLE_VIEW_ONLY_WALLET_ID = 'sample-wallet-b'
export const DEFAULT_AUTO_LOCK_SECONDS = 300
export const DEFAULT_SAMPLE_CHAIN_ID: UInt = '1001'

export const FULL_WALLET_ACTIONS: readonly Action[] = Object.freeze([
  'view',
  'receive',
  'shield',
  'transfer',
  'unshield',
  'approve',
  'prove',
  'authorize',
  'submit',
  'cancel',
  'sync',
  'prepare',
  'selectAccount',
  'prepareShield',
  'contacts',
  'settings',
])

export const VIEW_ONLY_WALLET_ACTIONS: readonly Action[] = Object.freeze([
  'view',
  'receive',
  'sync',
  'contacts',
  'settings',
])

export interface MockWalletRecord {
  walletId: string
  ownerCallerId: string
  locked: boolean
  walletType: WalletType
  allowed: Action[]
  addresses: Private[]
  accountId?: string
  revision: bigint
  autoLockSeconds?: number
  lastActiveMs?: number
  scanOrigin?: {
    chainId: UInt
    height: UInt
  }
}

export interface CreateSampleWalletOptions {
  walletId: string
  ownerCallerId: string
  locked?: boolean
  revision?: bigint
  nowMs?: number
  autoLockSeconds?: number
  suffix?: string
  scanOrigin?: {
    chainId: UInt
    height: UInt
  }
}

/**
 * Builds an isolated fictitious sample wallet record from a schema-validated
 * Sample choice (sampleA | sampleB, full | viewOnly).
 * Permissions are stored explicitly and never inferred from walletType.
 */
export function createSampleWalletFromChoice(
  choice: Sample,
  options: CreateSampleWalletOptions,
): MockWalletRecord {
  const isSampleA = choice.sampleId === 'sampleA'
  const baseTag = isSampleA ? 'a' : 'b'
  const suffix = options.suffix ?? ''
  const chainId = options.scanOrigin?.chainId ?? DEFAULT_SAMPLE_CHAIN_ID

  const allowed: Action[] =
    choice.walletType === 'full' ? [...FULL_WALLET_ACTIONS] : [...VIEW_ONLY_WALLET_ACTIONS]

  const addresses: Private[] = [
    {
      kind: 'private',
      applicability: 'universal',
      value: `sample-priv-addr-${baseTag}${suffix}`,
    },
    {
      kind: 'private',
      applicability: 'restricted',
      chainId,
      value: `sample-priv-addr-${baseTag}${suffix}-net${chainId}`,
    },
  ]

  const record: MockWalletRecord = {
    walletId: options.walletId,
    ownerCallerId: options.ownerCallerId,
    locked: options.locked ?? false,
    walletType: choice.walletType,
    allowed,
    addresses,
    revision: options.revision ?? 0n,
    autoLockSeconds: options.autoLockSeconds ?? DEFAULT_AUTO_LOCK_SECONDS,
    ...(options.nowMs !== undefined ? { lastActiveMs: options.nowMs } : {}),
    ...(options.scanOrigin !== undefined ? { scanOrigin: structuredClone(options.scanOrigin) } : {}),
  }

  // Full sample wallets include an optional linked public account ID; view-only wallets omit it by default.
  if (choice.walletType === 'full') {
    record.accountId = `sample-acct-${baseTag}${suffix}`
  }

  return record
}

/**
 * Two isolated fictitious sample wallets (one full with linked account ID,
 * one view-only without linked account ID) for mock/unit testing.
 */
export function createDefaultSampleWallets(callerId: string, nowMs = 0): MockWalletRecord[] {
  const fullWallet = createSampleWalletFromChoice(
    { kind: 'sample', sampleId: 'sampleA', walletType: 'full' },
    {
      walletId: SAMPLE_FULL_WALLET_ID,
      ownerCallerId: callerId,
      locked: false,
      revision: 0n,
      nowMs,
    },
  )

  const viewOnlyWallet = createSampleWalletFromChoice(
    { kind: 'sample', sampleId: 'sampleB', walletType: 'viewOnly' },
    {
      walletId: SAMPLE_VIEW_ONLY_WALLET_ID,
      ownerCallerId: callerId,
      locked: false,
      revision: 0n,
      nowMs,
    },
  )

  return [fullWallet, viewOnlyWallet]
}
