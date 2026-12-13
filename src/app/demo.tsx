import { StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Account, Action, Method, PendingRequest, Progress, Transaction } from '../backend/client'
import type { MockDeliveryFault } from '../backend/mock/runtime'
import {
  createMockClient,
  createMockService,
  type ResolvePendingRequestPatch,
} from '../backend/mock/service'
import { DemoApp } from './DemoApp'

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('Root container #root not found.')
}

// Start the standalone demo entry with a clean empty in-memory wallet list so users
// can create and import fictitious sample wallets from scratch.
const service = createMockService({ seed: { wallets: [] } })
let root: Root | null = null

function mountDemoUi(): void {
  if (root) {
    root.unmount()
  }
  const freshClient = createMockClient(service)
  root = createRoot(rootElement!)
  root.render(
    <StrictMode>
      <DemoApp
        client={freshClient}
        nowMs={() => service.runtime.nowMs()}
        environment={{
          label: 'Demo Preview',
          allowSampleInteractions: true,
          demoBannerText:
            'Offline demo preview using fictitious sample data only. No real keys, signing, proofs, or funds.',
        }}
      />
    </StrictMode>,
  )
}

// Record emitted refresh notices and channel frames in memory for demo-only E2E
// sentinel inspection. This file is never bundled into the native release output.
const recordedRefreshEvents: unknown[] = []
const recordedProgressFrames: unknown[] = []
service.runtime.subscribeRefresh(raw => {
  recordedRefreshEvents.push(structuredClone(raw))
})

const origEmitRawChannelFrame = service.runtime.emitRawChannelFrame.bind(service.runtime)
service.runtime.emitRawChannelFrame = (channelId, raw) => {
  recordedProgressFrames.push(structuredClone(raw))
  return origEmitRawChannelFrame(channelId, raw)
}

;(globalThis as Record<string, unknown>)['__PW_DEMO_RUNTIME__'] = {
  advanceSeconds(seconds: number) {
    service.runtime.advanceSeconds(seconds)
  },
  scheduleFault(fault: MockDeliveryFault) {
    service.runtime.scheduleFault(fault)
  },
  releaseNextDelayed() {
    return service.runtime.releaseNextDelayed()
  },
  setWalletPermissions(walletId: string, allowed: Action[], emitRefresh = false) {
    service.setWalletPermissions(walletId, allowed, { emitRefresh })
  },
  setWalletAutoLock(walletId: string, seconds: number) {
    service.setWalletAutoLock(walletId, seconds)
  },
  setWalletPrivateAddress(walletId: string, address: string) {
    const rec = service.getWalletRecord(walletId)
    if (!rec) return
    rec.addresses = [{
      kind: 'private',
      applicability: 'restricted',
      chainId: '1001',
      value: address,
    }]
    rec.revision += 1n
    service.setWalletRecord(rec)
  },
  setNextApprovalOutcome(outcome: 'pending' | 'declined' | 'uncertain') {
    service.setNextApprovalOutcome(outcome)
  },
  settleApprovalTransaction(
    operationId: string,
    state: 'included' | 'confirmed' | 'failed' | 'dropped',
    allowanceUnits?: string,
  ) {
    return service.settleApprovalTransaction(operationId, state, {
      ...(allowanceUnits !== undefined ? { allowanceUnits } : {}),
    })
  },
  rotateShieldSpender(chainId: string, value: string) {
    return service.rotateShieldSpender(chainId, value)
  },
  setNextAuthorizationOutcome(outcome: 'declined') {
    service.setNextAuthorizationOutcome(outcome)
  },
  setPrivateBalances(record: Parameters<typeof service.setPrivateBalances>[0]) {
    service.setPrivateBalances({ ...record, revision: BigInt(record.revision) })
  },
  setPublicAccount(walletId: string, chainId: string, account: Account) {
    service.setPublicAccount(walletId, chainId, account)
  },
  preparePrivateSpend(walletId: string, chainId: string) {
    service.preparePrivateSpend({ walletId, chainId })
  },
  completeArtifactPreparation(walletId: string, chainId: string) {
    return service.completeArtifactPreparation({ walletId, chainId })
  },
  setNetworkMethods(chainId: string, methods: Method[]) {
    service.setNetworkMethods(chainId, methods)
  },
  rejectPreferredMethod(method: Method) {
    const capabilities = service.getCapabilitiesSnapshot()
    service.setCapabilities({
      ...capabilities,
      methods: capabilities.methods.filter(item => item !== method),
    })
  },
  createClient() {
    return createMockClient(service)
  },
  setNetworkStatusChain(chainId: string, reportedChainId: string) {
    service.setReportedNetworkChain(chainId, reportedChainId)
  },
  rotateBroadcasterFee(chainId: string, assetId: string, units: string) {
    const current = service.getNetworkBroadcaster(chainId)
    service.setNetworkBroadcaster(chainId, {
      ...current,
      feeUnitsByAsset: { ...current.feeUnitsByAsset, [assetId]: units },
    })
  },
  setProvingProgressSteps(operationId: string, steps: Progress[]) {
    service.setProvingProgressSteps(operationId, steps)
  },
  completeProving(operationId: string) {
    return service.completeProving(operationId)
  },
  setNextSubmissionOutcome(outcome: 'pending' | 'uncertain') {
    service.setNextSubmissionOutcome(outcome)
  },
  recordTransaction(
    tx: Transaction,
    options?: { attachToOperation?: boolean; emitRefresh?: boolean },
  ) {
    return service.recordTransaction(tx, options)
  },
  reverseTransaction(transactionId: string, options?: { emitRefresh?: boolean }) {
    return service.reverseTransaction(transactionId, options)
  },
  recordPendingRequest(
    request: PendingRequest,
    options?: { callerId?: string; creationKey?: string; applyHolds?: boolean; emitRefresh?: boolean },
  ) {
    return service.recordPendingRequest(request, options)
  },
  resolvePendingRequest(
    recoveryRef: string,
    patch: ResolvePendingRequestPatch,
    options?: { emitRefresh?: boolean },
  ) {
    return service.resolvePendingRequest(recoveryRef, patch, options)
  },
  invalidateCursors() {
    service.invalidateCursors()
  },
  seedCompletedOperations(walletId: string, chainId: string, count: number) {
    return service.seedCompletedOperations({ walletId, chainId }, count)
  },
  remountFreshUi() {
    mountDemoUi()
  },
  listOperationSummaries() {
    return service.listOperationSummaries()
  },
  getRecordedTelemetry() {
    return {
      refreshEvents: structuredClone(recordedRefreshEvents),
      progressFrames: structuredClone(recordedProgressFrames),
    }
  },
  reset() {
    recordedRefreshEvents.length = 0
    recordedProgressFrames.length = 0
    service.reset()
    service.runtime.emitRefresh('wallet')
  },
}

mountDemoUi()
