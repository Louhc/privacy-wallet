import type { Id, Scope, UInt, Wallet } from '../backend/client'

export type SessionInvalidationReason = 'none' | 'switch' | 'lock' | 'disconnect' | 'resume'
export type SessionLockState = 'unknown' | 'unlocked' | 'locking' | 'locked'

export interface SessionState {
  readonly generation: number
  readonly selectedWallet: Id | null
  readonly chainId: UInt | null
  readonly masked: boolean
  readonly lockState: SessionLockState
  readonly wallet: Wallet | null
  readonly needsFreshRead: boolean
  readonly invalidationReason: SessionInvalidationReason
}

export type SessionAction =
  | { type: 'SELECT_WALLET'; walletId: Id | null }
  | { type: 'SELECT_NETWORK'; chainId: UInt | null }
  | { type: 'SET_SCOPE'; scope: Scope | null }
  | { type: 'LOCK_REQUESTED' }
  | { type: 'LOCK_CONFIRMED'; walletId: Id; revision: UInt }
  | { type: 'LOCK_NOTICE' }
  | { type: 'LOCK_AMBIGUOUS' }
  | { type: 'DISCONNECTED' }
  | { type: 'RESUMED' }
  | { type: 'UNLOCK_CONFIRMED'; generation: number; wallet: Wallet }
  | { type: 'WALLET_SNAPSHOT_RECEIVED'; generation: number; wallet: Wallet }

const UINT_PATTERN = /^(0|[1-9][0-9]*)$/

function parseRevision(value: UInt): bigint | null {
  return UINT_PATTERN.test(value) ? BigInt(value) : null
}

function isNonEmptyId(value: string | null): value is string {
  return typeof value === 'string' && value.length > 0 && !/\s/.test(value)
}

export function createInitialSessionState(initial?: {
  selectedWallet?: Id | null
  chainId?: UInt | null
}): SessionState {
  return {
    generation: 1,
    selectedWallet: initial?.selectedWallet ?? null,
    chainId: initial?.chainId ?? null,
    masked: true,
    lockState: 'unknown',
    wallet: null,
    needsFreshRead: true,
    invalidationReason: 'none',
  }
}

export function getSelectedScope(state: SessionState): Scope | null {
  if (!isNonEmptyId(state.selectedWallet) || !isNonEmptyId(state.chainId)) {
    return null
  }
  return {
    walletId: state.selectedWallet,
    chainId: state.chainId,
  }
}

export function getActiveScope(state: SessionState): Scope | null {
  if (state.masked || state.lockState !== 'unlocked') {
    return null
  }
  return getSelectedScope(state)
}

export function canAcceptPrivateReply(
  state: SessionState,
  replyGeneration: number,
  scope: Scope,
): boolean {
  if (state.masked) {
    return false
  }
  if (replyGeneration !== state.generation) {
    return false
  }
  const selected = getSelectedScope(state)
  if (!selected) {
    return false
  }
  return scope.walletId === selected.walletId && scope.chainId === selected.chainId
}

export function sessionReducer(state: SessionState, action: SessionAction): SessionState {
  switch (action.type) {
    case 'SELECT_WALLET': {
      const nextWallet = action.walletId
      if (nextWallet === state.selectedWallet && state.masked && state.wallet === null) {
        return state
      }
      return {
        ...state,
        generation: state.generation + 1,
        selectedWallet: nextWallet,
        chainId: state.selectedWallet !== null && nextWallet !== state.selectedWallet
          ? null
          : state.chainId,
        masked: true,
        lockState: 'unknown',
        wallet: null,
        needsFreshRead: nextWallet !== null,
        invalidationReason: 'switch',
      }
    }

    case 'SELECT_NETWORK': {
      const nextChain = action.chainId
      if (nextChain === state.chainId) {
        return state
      }
      return {
        ...state,
        generation: state.generation + 1,
        chainId: nextChain,
        masked: true,
        wallet: null,
        needsFreshRead: state.selectedWallet !== null,
        invalidationReason: 'switch',
      }
    }

    case 'SET_SCOPE': {
      const nextWallet = action.scope?.walletId ?? null
      const nextChain = action.scope?.chainId ?? null
      return {
        ...state,
        generation: state.generation + 1,
        selectedWallet: nextWallet,
        chainId: nextChain,
        masked: true,
        lockState: nextWallet === state.selectedWallet ? state.lockState : 'unknown',
        wallet: null,
        needsFreshRead: nextWallet !== null,
        invalidationReason: 'switch',
      }
    }

    case 'LOCK_REQUESTED':
      return {
        ...state,
        generation: state.generation + 1,
        masked: true,
        lockState: 'locking',
        wallet: null,
        needsFreshRead: true,
        invalidationReason: 'lock',
      }

    case 'LOCK_CONFIRMED': {
      if (state.selectedWallet !== null && action.walletId !== state.selectedWallet) {
        return state
      }
      return {
        ...state,
        generation: state.generation + 1,
        masked: true,
        lockState: 'locked',
        wallet: {
          kind: 'locked',
          walletId: action.walletId,
          revision: action.revision,
        },
        needsFreshRead: false,
        invalidationReason: 'lock',
      }
    }

    case 'LOCK_NOTICE':
    case 'LOCK_AMBIGUOUS':
      return {
        ...state,
        generation: state.generation + 1,
        masked: true,
        lockState: 'unknown',
        wallet: null,
        needsFreshRead: true,
        invalidationReason: 'lock',
      }

    case 'DISCONNECTED':
      return {
        ...state,
        generation: state.generation + 1,
        masked: true,
        lockState: 'unknown',
        wallet: null,
        needsFreshRead: true,
        invalidationReason: 'disconnect',
      }

    case 'RESUMED':
      return {
        ...state,
        generation: state.generation + 1,
        masked: true,
        lockState: 'unknown',
        wallet: null,
        needsFreshRead: true,
        invalidationReason: 'resume',
      }

    case 'UNLOCK_CONFIRMED':
    case 'WALLET_SNAPSHOT_RECEIVED': {
      if (action.generation !== state.generation) {
        return state
      }
      if (state.selectedWallet === null || action.wallet.walletId !== state.selectedWallet) {
        return state
      }

      const incomingRev = parseRevision(action.wallet.revision)
      if (incomingRev === null) {
        return state
      }

      if (state.wallet && state.wallet.walletId === action.wallet.walletId) {
        const currentRev = parseRevision(state.wallet.revision)
        if (currentRev !== null && incomingRev < currentRev) {
          return state
        }
      }

      if (action.wallet.kind === 'locked') {
        return {
          ...state,
          generation: state.generation + 1,
          masked: true,
          lockState: 'locked',
          wallet: structuredClone(action.wallet),
          needsFreshRead: false,
          invalidationReason: 'lock',
        }
      }

      return {
        ...state,
        masked: false,
        lockState: 'unlocked',
        wallet: structuredClone(action.wallet),
        needsFreshRead: false,
        invalidationReason: 'none',
      }
    }
  }
}
