import {
  CONTRACT_VERSION,
  type Action,
  type BackendClient,
  type Capabilities,
  type Method,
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
  readonly signing: Capabilities['signing']
  readonly userPreparation: boolean
  readonly sampleInteractionsAllowed: boolean
  readonly createSample: boolean
  readonly importSample: boolean
  canUseNetwork(chainId: UInt): boolean
  canPerformAction(action: Action): boolean
  canUseMethod(method: Method): boolean
  canSign(): boolean
  canPrepareArtifacts(): boolean
}

export interface BootstrapState {
  readonly phase: BootstrapPhase
  readonly capabilities: Capabilities | null
  readonly gates: CapabilityGates
  readonly error: SafeError | null
  readonly checkedCount: number
}

export const DISABLED_GATES: CapabilityGates = Object.freeze({
  contractVersion: null,
  networks: Object.freeze([]),
  actions: Object.freeze([]),
  methods: Object.freeze([]),
  signing: 'unavailable',
  userPreparation: false,
  sampleInteractionsAllowed: false,
  createSample: false,
  importSample: false,
  canUseNetwork: () => false,
  canPerformAction: () => false,
  canUseMethod: () => false,
  canSign: () => false,
  canPrepareArtifacts: () => false,
})

export function evaluateCapabilityGates(
  capabilities: Capabilities | null,
  options: BootstrapOptions,
): CapabilityGates {
  if (!capabilities || capabilities.contractVersion !== CONTRACT_VERSION) {
    return DISABLED_GATES
  }

  const networks = Object.freeze([...capabilities.networks])
  const actions = Object.freeze([...capabilities.actions])
  const methods = Object.freeze([...capabilities.methods])
  const networkSet = new Set<UInt>(networks)
  const actionSet = new Set<Action>(actions)
  const methodSet = new Set<Method>(methods)

  const allowSample = options.allowSampleInteractions === true
  const signing: Capabilities['signing'] =
    allowSample && capabilities.signing === 'simulated' ? 'simulated' : 'unavailable'
  const createSample = allowSample && capabilities.createSample === true
  const importSample = allowSample && capabilities.importSample === true
  const userPreparation = capabilities.userPreparation === true && actionSet.has('prepare')
  const sampleInteractionsAllowed =
    allowSample && (createSample || importSample || signing === 'simulated')

  return Object.freeze<CapabilityGates>({
    contractVersion: capabilities.contractVersion,
    networks,
    actions,
    methods,
    signing,
    userPreparation,
    sampleInteractionsAllowed,
    createSample,
    importSample,
    canUseNetwork: (chainId: UInt) => networkSet.has(chainId),
    canPerformAction: (action: Action) => actionSet.has(action),
    canUseMethod: (method: Method) => methodSet.has(method),
    canSign: () => signing === 'simulated',
    canPrepareArtifacts: () => userPreparation,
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
 * Validates service health, exact contract version (0.2.0), and declared capabilities.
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
