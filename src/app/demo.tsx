import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import type { Action } from '../backend/client'
import type { MockDeliveryFault } from '../backend/mock/runtime'
import { createMockClient, createMockService } from '../backend/mock/service'
import { DemoApp } from './DemoApp'

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('Root container #root not found.')
}

// Start the standalone demo entry with a clean empty in-memory wallet list so users
// can create and import fictitious sample wallets from scratch.
const service = createMockService({ seed: { wallets: [] } })
const client = createMockClient(service)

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

createRoot(rootElement).render(
  <StrictMode>
    <DemoApp
      client={client}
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
