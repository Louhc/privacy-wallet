import {
  CONTRACT_VERSION,
  type BackendClient,
  type ClientResponse,
  type Command,
  type CommandArgs,
  type CommandResult,
  type Progress,
  type ProgressCommand,
  type ProgressWriteCallOptions,
  type ReadCallOptions,
  type ReadCommand,
  type Refresh,
  type RefreshObserver,
  type Request,
  type SafeError,
  type Unsubscribe,
  type WriteCallOptions,
  type WriteCommand,
} from './client'
import {
  validateChannel,
  validateFailure,
  validateRefresh,
  validateRequest,
  validateSuccess,
} from './generated/validators'

export const READ_COMMANDS: readonly ReadCommand[] = [
  'get_app_health',
  'get_capabilities',
  'list_networks',
  'get_network_status',
  'list_assets',
  'list_wallets',
  'get_wallet',
  'get_public_account',
  'get_public_balances',
  'get_private_balances',
  'get_sync_status',
  'get_artifact_status',
  'estimate_operation',
  'list_operations',
  'get_operation',
  'list_transactions',
  'get_transaction',
  'list_pending_requests',
  'list_contacts',
  'get_settings',
]

export const WRITE_COMMANDS: readonly WriteCommand[] = [
  'create_wallet',
  'import_wallet',
  'unlock_wallet',
  'lock_wallet',
  'select_public_account',
  'start_sync',
  'ensure_artifacts',
  'prepare_shield',
  'create_operation',
  'approve_operation_token',
  'start_proving',
  'authorize_operation',
  'submit_operation',
  'cancel_operation',
  'create_contact',
  'update_contact',
  'delete_contact',
  'update_settings',
]

export const PROGRESS_COMMANDS: readonly ProgressCommand[] = [
  'start_sync',
  'ensure_artifacts',
  'start_proving',
  'submit_operation',
]

export const ALL_COMMANDS: readonly Command[] = [...READ_COMMANDS, ...WRITE_COMMANDS]

const WRITE_COMMAND_SET = new Set<string>(WRITE_COMMANDS)
const PROGRESS_COMMAND_SET = new Set<string>(PROGRESS_COMMANDS)

export function isWriteCommand(command: Command): command is WriteCommand {
  return WRITE_COMMAND_SET.has(command)
}

export function isProgressCommand(command: Command): command is ProgressCommand {
  return PROGRESS_COMMAND_SET.has(command)
}

let requestCounter = 0

export function nextRequestId(prefix = 'req'): string {
  requestCounter += 1
  return `${prefix}-${requestCounter}`
}

export type TransportErrorReason =
  | 'invalidRequest'
  | 'missingRuntime'
  | 'incompatible'
  | 'timeout'
  | 'transport'
  | 'malformedReply'

/**
 * Closed safe-error mapping. Never accepts or forwards raw transport strings,
 * exception messages, stack traces, or wallet payloads.
 */
export function mapTransportError(command: Command, reason: TransportErrorReason): SafeError {
  switch (reason) {
    case 'invalidRequest':
      return { code: 'invalid', message: 'checkInput', retry: 'never' }
    case 'missingRuntime':
      return { code: 'unavailable', message: 'unavailable', retry: 'never' }
    case 'incompatible':
      return { code: 'incompatible', message: 'unavailable', retry: 'never' }
    case 'timeout':
    case 'transport':
      return isWriteCommand(command)
        ? { code: 'unknownOutcome', message: 'refresh', retry: 'reconcile' }
        : { code: 'unavailable', message: 'refresh', retry: 'readAgain' }
    case 'malformedReply':
      return isWriteCommand(command)
        ? { code: 'unknownOutcome', message: 'refresh', retry: 'reconcile' }
        : { code: 'invalid', message: 'refresh', retry: 'readAgain' }
  }
}

/**
 * Strip keys whose value is `undefined` while strictly preserving explicit `null`
 * values so schema validation rejects `null` as distinct from absent fields.
 */
function stripUndefinedKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripUndefinedKeys)
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value)) {
      if (entry !== undefined) {
        out[key] = stripUndefinedKeys(entry)
      }
    }
    return out
  }
  return value
}

export function buildRequestEnvelope<C extends Command>(
  command: C,
  args: CommandArgs<C>,
  requestId: string,
  idempotencyKey?: string,
): unknown {
  const cleanedArgs = stripUndefinedKeys(args)
  if (isWriteCommand(command)) {
    return {
      kind: 'request',
      version: CONTRACT_VERSION,
      command,
      requestId,
      idempotencyKey,
      args: cleanedArgs,
    }
  }
  return {
    kind: 'request',
    version: CONTRACT_VERSION,
    command,
    requestId,
    args: cleanedArgs,
  }
}

export function validateOutgoingRequest(value: unknown): value is Request {
  return validateRequest(value)
}

export interface ReplyExpectation<C extends Command> {
  command: C
  requestId: string
  listOperationsFilterKind?: 'browse' | 'creationKey' | 'recoveryRef'
}

export function parseReply<C extends Command>(
  raw: unknown,
  expected: ReplyExpectation<C>,
): ClientResponse<C> {
  if (raw !== null && typeof raw === 'object' && 'version' in raw) {
    const version = (raw as { version?: unknown }).version
    if (typeof version === 'string' && version !== CONTRACT_VERSION) {
      return {
        ok: false,
        command: expected.command,
        requestId: expected.requestId,
        error: mapTransportError(expected.command, 'incompatible'),
      }
    }
  }

  if (validateSuccess(raw)) {
    if (
      raw.version !== CONTRACT_VERSION ||
      raw.command !== expected.command ||
      raw.requestId !== expected.requestId
    ) {
      return {
        ok: false,
        command: expected.command,
        requestId: expected.requestId,
        error: mapTransportError(expected.command, 'malformedReply'),
      }
    }

    if (expected.command === 'list_operations' && expected.listOperationsFilterKind) {
      const resultKind = (raw.result as { kind?: string }).kind
      const expectedBrowse = expected.listOperationsFilterKind === 'browse'
      const matchesBrowse = resultKind === 'page'
      const matchesLookup =
        resultKind === 'found' || resultKind === 'unresolved' || resultKind === 'notAccepted'
      if ((expectedBrowse && !matchesBrowse) || (!expectedBrowse && !matchesLookup)) {
        return {
          ok: false,
          command: expected.command,
          requestId: expected.requestId,
          error: mapTransportError(expected.command, 'malformedReply'),
        }
      }
    }

    return {
      ok: true,
      command: expected.command,
      requestId: expected.requestId,
      result: structuredClone(raw.result) as CommandResult<C>,
    }
  }

  if (validateFailure(raw)) {
    if (
      raw.version !== CONTRACT_VERSION ||
      raw.command !== expected.command ||
      raw.requestId !== expected.requestId
    ) {
      return {
        ok: false,
        command: expected.command,
        requestId: expected.requestId,
        error: mapTransportError(expected.command, 'malformedReply'),
      }
    }

    return {
      ok: false,
      command: expected.command,
      requestId: expected.requestId,
      error: {
        code: raw.error.code,
        message: raw.error.message,
        retry: raw.error.retry,
      },
    }
  }

  return {
    ok: false,
    command: expected.command,
    requestId: expected.requestId,
    error: mapTransportError(expected.command, 'malformedReply'),
  }
}

export function parseProgressChannel(raw: unknown): Progress | null {
  if (!validateChannel(raw) || raw.version !== CONTRACT_VERSION) {
    return null
  }
  return raw.progress.percent === undefined
    ? { stage: raw.progress.stage, sequence: raw.progress.sequence }
    : { stage: raw.progress.stage, sequence: raw.progress.sequence, percent: raw.progress.percent }
}

export function parseRefreshEvent(raw: unknown): Refresh | null {
  if (!validateRefresh(raw) || raw.version !== CONTRACT_VERSION) {
    return null
  }
  return {
    kind: 'refresh',
    version: CONTRACT_VERSION,
    topic: raw.topic,
  }
}

export interface ClientDispatchCore {
  read<C extends ReadCommand>(
    command: C,
    args: CommandArgs<C>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<C>>
  write<C extends WriteCommand>(
    command: C,
    args: CommandArgs<C>,
    options: C extends ProgressCommand ? ProgressWriteCallOptions : WriteCallOptions,
  ): Promise<ClientResponse<C>>
  onRefresh(observer: RefreshObserver): Unsubscribe
}

export function createTypedBackendClient(core: ClientDispatchCore): BackendClient {
  return {
    read: core.read,
    write: core.write,
    onRefresh: core.onRefresh,

    getAppHealth: options => core.read('get_app_health', {}, options),
    getCapabilities: options => core.read('get_capabilities', {}, options),
    listNetworks: (args, options) => core.read('list_networks', args, options),
    getNetworkStatus: (args, options) => core.read('get_network_status', args, options),
    listAssets: (args, options) => core.read('list_assets', args, options),

    listWallets: (args, options) => core.read('list_wallets', args, options),
    createWallet: (args, options) => core.write('create_wallet', args, options),
    importWallet: (args, options) => core.write('import_wallet', args, options),
    getWallet: (args, options) => core.read('get_wallet', args, options),
    unlockWallet: (args, options) => core.write('unlock_wallet', args, options),
    lockWallet: (args, options) => core.write('lock_wallet', args, options),
    getPublicAccount: (args, options) => core.read('get_public_account', args, options),
    selectPublicAccount: (args, options) => core.write('select_public_account', args, options),
    getPublicBalances: (args, options) => core.read('get_public_balances', args, options),
    getPrivateBalances: (args, options) => core.read('get_private_balances', args, options),

    startSync: (args, options) => core.write('start_sync', args, options),
    getSyncStatus: (args, options) => core.read('get_sync_status', args, options),
    getArtifactStatus: (args, options) => core.read('get_artifact_status', args, options),
    ensureArtifacts: (args, options) => core.write('ensure_artifacts', args, options),

    prepareShield: (args, options) => core.write('prepare_shield', args, options),
    estimateOperation: (args, options) => core.read('estimate_operation', args, options),
    createOperation: (args, options) => core.write('create_operation', args, options),
    approveOperationToken: (args, options) => core.write('approve_operation_token', args, options),
    startProving: (args, options) => core.write('start_proving', args, options),
    authorizeOperation: (args, options) => core.write('authorize_operation', args, options),
    submitOperation: (args, options) => core.write('submit_operation', args, options),
    cancelOperation: (args, options) => core.write('cancel_operation', args, options),
    listOperations: (args, options) => core.read('list_operations', args, options),
    getOperation: (args, options) => core.read('get_operation', args, options),
    listTransactions: (args, options) => core.read('list_transactions', args, options),
    getTransaction: (args, options) => core.read('get_transaction', args, options),
    listPendingRequests: (args, options) => core.read('list_pending_requests', args, options),

    listContacts: (args, options) => core.read('list_contacts', args, options),
    createContact: (args, options) => core.write('create_contact', args, options),
    updateContact: (args, options) => core.write('update_contact', args, options),
    deleteContact: (args, options) => core.write('delete_contact', args, options),
    getSettings: (args, options) => core.read('get_settings', args, options),
    updateSettings: (args, options) => core.write('update_settings', args, options),
  }
}
