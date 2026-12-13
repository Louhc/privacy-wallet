import {
  CONTRACT_VERSION,
  type Action,
  type BackendClient,
  type Capabilities,
  type Method,
  type OperationAuthPurpose,
  type SafeError,
  type UInt,
  type Version,
} from '../backend/client'

export type BootstrapPhase =
  | 'loading'
  | 'ready'
  | 'unavailable'
  | 'incompatible'
  | 'malformed'

export interface BootstrapOptions {
  readonly allowSampleInteractions: boolean
}

export interface CapabilityGates {
  readonly contractVersion: Version | null
  readonly networks: readonly UInt[]
  readonly actions: readonly Action[]
  readonly methods: readonly Method[]
  readonly signing: Capabilities['publicSigning']
  readonly interactions: Capabilities['interactions']
  readonly privateSpending: Capabilities['privateSpending']
  readonly userPreparation: boolean
  readonly shieldPreparation: boolean
  readonly sampleInteractionsAllowed: boolean
  readonly protectedInteractionsAllowed: boolean
  readonly createSample: boolean
  readonly importSample: boolean
  readonly createProtected: boolean
  readonly restoreProtected: boolean
  canUseNetwork(chainId: UInt): boolean
  canPerformAction(action: Action): boolean
  canUseMethod(method: Method): boolean
  canSign(): boolean
  canSpendPrivately(): boolean
  canAuthorizePurpose(purpose: OperationAuthPurpose): boolean
  canPrepareArtifacts(): boolean
  canPrepareShield(): boolean
}

export interface BootstrapState {
  readonly phase: BootstrapPhase
  readonly capabilities: Capabilities | null
  readonly gates: CapabilityGates
  readonly error: SafeError | null
  readonly incompatibilityReason?: 'contractVersion' | 'sampleAuthority'
  readonly checkedCount: number
}

export const DISABLED_GATES: CapabilityGates = Object.freeze({
  contractVersion: null,
  networks: Object.freeze([]),
  actions: Object.freeze([]),
  methods: Object.freeze([]),
  signing: 'unavailable',
  interactions: 'unavailable',
  privateSpending: 'unavailable',
  userPreparation: false,
  shieldPreparation: false,
  sampleInteractionsAllowed: false,
  protectedInteractionsAllowed: false,
  createSample: false,
  importSample: false,
  createProtected: false,
  restoreProtected: false,
  canUseNetwork: () => false,
  canPerformAction: () => false,
  canUseMethod: () => false,
  canSign: () => false,
  canSpendPrivately: () => false,
  canAuthorizePurpose: () => false,
  canPrepareArtifacts: () => false,
  canPrepareShield: () => false,
})

export function hasSimulatedOrSampleAuthority(capabilities: Capabilities): boolean {
  return (
    capabilities.profile === 'sample' ||
    capabilities.interactions === 'simulated' ||
    capabilities.publicSigning === 'simulated' ||
    capabilities.privateSpending === 'simulated' ||
    capabilities.createSample === true ||
    capabilities.importSample === true
  )
}

export function evaluateCapabilityGates(
  capabilities: Capabilities | null,
  options: BootstrapOptions,
): CapabilityGates {
  if (!capabilities || capabilities.contractVersion !== CONTRACT_VERSION) {
    return DISABLED_GATES
  }

  const allowSample = options.allowSampleInteractions === true
  if (!allowSample && hasSimulatedOrSampleAuthority(capabilities)) {
    return DISABLED_GATES
  }

  const networks = Object.freeze([...capabilities.networks])
  const actions = Object.freeze([...capabilities.actions])
  const methods = Object.freeze([...capabilities.methods])
  const networkSet = new Set<UInt>(networks)
  const actionSet = new Set<Action>(actions)
  const methodSet = new Set<Method>(methods)

  const sampleMode = allowSample && capabilities.interactions === 'simulated'
  const protectedMode = !allowSample && capabilities.interactions === 'protected'
  const signing: Capabilities['publicSigning'] =
    sampleMode && capabilities.publicSigning === 'simulated'
      ? 'simulated'
      : protectedMode && capabilities.publicSigning === 'protected'
        ? 'protected'
        : 'unavailable'
  const createSample = sampleMode && capabilities.createSample === true
  const importSample = sampleMode && capabilities.importSample === true
  const createProtected = protectedMode && capabilities.createProtected === true
  const restoreProtected = protectedMode && capabilities.restoreProtected === true
  const userPreparation = capabilities.userPreparation === true && actionSet.has('prepare')
  const shieldPreparation =
    capabilities.shieldPreparation === true &&
    actionSet.has('prepareShield') &&
    signing !== 'unavailable'
  const sampleInteractionsAllowed =
    sampleMode && (createSample || importSample || signing === 'simulated')
  const privateSpending =
    sampleMode && capabilities.privateSpending === 'simulated'
      ? 'simulated'
      : protectedMode && capabilities.privateSpending === 'protected'
        ? 'protected'
        : 'unavailable'

  return Object.freeze<CapabilityGates>({
    contractVersion: capabilities.contractVersion,
    networks,
    actions,
    methods,
    signing,
    interactions: capabilities.interactions,
    privateSpending,
    userPreparation,
    shieldPreparation,
    sampleInteractionsAllowed,
    protectedInteractionsAllowed: protectedMode,
    createSample,
    importSample,
    createProtected,
    restoreProtected,
    canUseNetwork: (chainId: UInt) => networkSet.has(chainId),
    canPerformAction: (action: Action) => actionSet.has(action),
    canUseMethod: (method: Method) => methodSet.has(method),
    canSign: () => signing !== 'unavailable',
    canSpendPrivately: () => privateSpending !== 'unavailable',
    canAuthorizePurpose: (purpose: OperationAuthPurpose) =>
      purpose === 'publicSign' ? signing !== 'unavailable' : privateSpending !== 'unavailable',
    canPrepareArtifacts: () => userPreparation,
    canPrepareShield: () => shieldPreparation,
  })
}

export function createInitialBootstrapState(): BootstrapState {
  return {
    phase: 'loading',
    capabilities: null,
    gates: DISABLED_GATES,
    error: null,
    checkedCount: 0,
  }
}

function classifyFailurePhase(error: SafeError): Exclude<BootstrapPhase, 'loading' | 'ready'> {
  if (error.code === 'incompatible') {
    return 'incompatible'
  }
  if (error.code === 'invalid') {
    return 'malformed'
  }
  return 'unavailable'
}

/**
 * Validates service health, exact contract version (0.3.0), and declared capabilities.
 * Fails visibly with closed safe errors and disabled gates without simulated fallback.
 */
export async function runBootstrapCheck(
  client: BackendClient,
  options: BootstrapOptions,
  previousCheckedCount = 0,
): Promise<BootstrapState> {
  const checkedCount = previousCheckedCount + 1

  const health = await client.getAppHealth()
  if (!health.ok) {
    return {
      phase: classifyFailurePhase(health.error),
      capabilities: null,
      gates: DISABLED_GATES,
      error: health.error,
      checkedCount,
    }
  }

  if (health.result.status !== 'ready') {
    return {
      phase: 'unavailable',
      capabilities: null,
      gates: DISABLED_GATES,
      error: { code: 'unavailable', message: 'unavailable', retry: 'readAgain' },
      checkedCount,
    }
  }

  const caps = await client.getCapabilities()
  if (!caps.ok) {
    return {
      phase: classifyFailurePhase(caps.error),
      capabilities: null,
      gates: DISABLED_GATES,
      error: caps.error,
      checkedCount,
    }
  }

  if (caps.result.contractVersion !== CONTRACT_VERSION) {
    return {
      phase: 'incompatible',
      capabilities: null,
      gates: DISABLED_GATES,
      error: { code: 'incompatible', message: 'unavailable', retry: 'never' },
      incompatibilityReason: 'contractVersion',
      checkedCount,
    }
  }

  if (options.allowSampleInteractions !== true && hasSimulatedOrSampleAuthority(caps.result)) {
    return {
      phase: 'incompatible',
      capabilities: null,
      gates: DISABLED_GATES,
      error: { code: 'incompatible', message: 'unavailable', retry: 'never' },
      incompatibilityReason: 'sampleAuthority',
      checkedCount,
    }
  }

  const gates = evaluateCapabilityGates(caps.result, options)
  return {
    phase: 'ready',
    capabilities: structuredClone(caps.result),
    gates,
    error: null,
    checkedCount,
  }
}

export interface BootstrapController {
  check(): Promise<BootstrapState | null>
  getState(): BootstrapState
}

export function createBootstrapController(
  client: BackendClient,
  options: BootstrapOptions,
  onChange?: (state: BootstrapState) => void,
): BootstrapController {
  let state = createInitialBootstrapState()
  let latestCheckToken = 0

  function setState(next: BootstrapState): void {
    state = next
    onChange?.(state)
  }

  return {
    async check() {
      latestCheckToken += 1
      const token = latestCheckToken
      setState({
        ...state,
        phase: 'loading',
        error: null,
      })

      const result = await runBootstrapCheck(client, options, state.checkedCount)
      if (token !== latestCheckToken) {
        return null
      }
      setState(result)
      return result
    },

    getState() {
      return state
    },
  }
}
