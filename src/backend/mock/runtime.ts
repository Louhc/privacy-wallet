import {
  CONTRACT_VERSION,
  type Command,
  type Progress,
  type Refresh,
  type SafeError,
  type Unsubscribe,
} from '../client'

export type MockDeliveryFault =
  | { command?: Command; kind: 'drop'; afterAccept?: boolean }
  | { command?: Command; kind: 'delay'; releaseOnManual?: boolean; delayMs?: number }
  | { command?: Command; kind: 'malformed'; payload: unknown }
  | { command?: Command; kind: 'failure'; error: SafeError }

export class MockDroppedReplyError extends Error {
  constructor() {
    super('Mock delivery dropped')
    this.name = 'MockDroppedReplyError'
  }
}

interface DelayedEntry {
  releaseAtMs: number | null
  release: () => void
  cancel: () => void
}

export interface MockRuntimeOptions {
  initialUtc?: string
}

const DEFAULT_INITIAL_UTC = '2026-12-12T12:00:00Z'

export class MockRuntime {
  private readonly initialMs: number
  private currentMs: number
  private faults: MockDeliveryFault[] = []
  private delayed: DelayedEntry[] = []
  private readonly channels = new Map<string, (raw: unknown) => void>()
  private readonly refreshListeners = new Set<(raw: unknown) => void>()
  private readonly resetHooks = new Set<() => void>()
  private readonly clockHooks = new Set<(nowMs: number) => void>()

  constructor(options?: MockRuntimeOptions) {
    const parsed = Date.parse(options?.initialUtc ?? DEFAULT_INITIAL_UTC)
    if (!Number.isFinite(parsed)) {
      throw new Error('Invalid initialUtc timestamp')
    }
    this.initialMs = parsed
    this.currentMs = parsed
  }

  nowMs(): number {
    return this.currentMs
  }

  nowUtc(): string {
    return new Date(this.currentMs).toISOString()
  }

  setNow(utcOrMs: string | number): void {
    const nextMs = typeof utcOrMs === 'number' ? utcOrMs : Date.parse(utcOrMs)
    if (!Number.isFinite(nextMs)) {
      throw new Error('Invalid clock value')
    }
    this.currentMs = nextMs
    this.releaseDueClockDelays()
    this.notifyClockHooks()
  }

  advanceMs(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) {
      throw new Error('Clock advance must be a finite non-negative number')
    }
    this.currentMs += ms
    this.releaseDueClockDelays()
    this.notifyClockHooks()
  }

  onClockChange(callback: (nowMs: number) => void): Unsubscribe {
    this.clockHooks.add(callback)
    return () => {
      this.clockHooks.delete(callback)
    }
  }

  advanceSeconds(seconds: number): void {
    this.advanceMs(seconds * 1000)
  }

  scheduleFault(fault: MockDeliveryFault): void {
    this.faults.push(fault)
  }

  consumeFault(command: Command): MockDeliveryFault | undefined {
    const index = this.faults.findIndex(
      entry => entry.command === undefined || entry.command === command,
    )
    if (index < 0) return undefined
    const [matched] = this.faults.splice(index, 1)
    return matched
  }

  async waitForDelay(fault: Extract<MockDeliveryFault, { kind: 'delay' }>): Promise<void> {
    const releaseAtMs =
      fault.releaseOnManual === true
        ? null
        : typeof fault.delayMs === 'number' && fault.delayMs >= 0
          ? this.currentMs + fault.delayMs
          : null

    if (releaseAtMs !== null && releaseAtMs <= this.currentMs) {
      return
    }

    await new Promise<void>((resolve, reject) => {
      const entry: DelayedEntry = {
        releaseAtMs,
        release: () => resolve(),
        cancel: () => reject(new MockDroppedReplyError()),
      }
      this.delayed.push(entry)
    })
  }

  pendingDelayedCount(): number {
    return this.delayed.length
  }

  releaseNextDelayed(): boolean {
    const next = this.delayed.shift()
    if (!next) return false
    next.release()
    return true
  }

  flushAllDelayed(): number {
    const queued = this.delayed.splice(0, this.delayed.length)
    for (const entry of queued) {
      entry.release()
    }
    return queued.length
  }

  registerChannel(channelId: string, observer: (raw: unknown) => void): Unsubscribe {
    this.channels.set(channelId, observer)
    return () => {
      if (this.channels.get(channelId) === observer) {
        this.channels.delete(channelId)
      }
    }
  }

  hasChannel(channelId: string): boolean {
    return this.channels.has(channelId)
  }

  emitProgress(channelId: string, progress: Progress): boolean {
    const frame = {
      kind: 'progress' as const,
      version: CONTRACT_VERSION,
      progress:
        progress.percent === undefined
          ? { stage: progress.stage, sequence: progress.sequence }
          : { stage: progress.stage, sequence: progress.sequence, percent: progress.percent },
    }
    return this.emitRawChannelFrame(channelId, frame)
  }

  emitRawChannelFrame(channelId: string, raw: unknown): boolean {
    const observer = this.channels.get(channelId)
    if (!observer) return false
    observer(structuredClone(raw))
    return true
  }

  subscribeRefresh(listener: (raw: unknown) => void): Unsubscribe {
    this.refreshListeners.add(listener)
    return () => {
      this.refreshListeners.delete(listener)
    }
  }

  emitRefresh(topic: Refresh['topic']): void {
    const notice: Refresh = {
      kind: 'refresh',
      version: CONTRACT_VERSION,
      topic,
    }
    this.emitRawRefresh(notice)
  }

  emitRawRefresh(raw: unknown): void {
    for (const listener of [...this.refreshListeners]) {
      listener(structuredClone(raw))
    }
  }

  onReset(callback: () => void): Unsubscribe {
    this.resetHooks.add(callback)
    return () => {
      this.resetHooks.delete(callback)
    }
  }

  reset(): void {
    this.currentMs = this.initialMs
    this.faults = []
    const pending = this.delayed.splice(0, this.delayed.length)
    for (const entry of pending) {
      entry.cancel()
    }
    this.channels.clear()
    for (const hook of [...this.resetHooks]) {
      hook()
    }
  }

  private releaseDueClockDelays(): void {
    const remaining: DelayedEntry[] = []
    const toRelease: DelayedEntry[] = []
    for (const entry of this.delayed) {
      if (entry.releaseAtMs !== null && entry.releaseAtMs <= this.currentMs) {
        toRelease.push(entry)
      } else {
        remaining.push(entry)
      }
    }
    this.delayed = remaining
    for (const entry of toRelease) {
      entry.release()
    }
  }

  private notifyClockHooks(): void {
    for (const hook of [...this.clockHooks]) {
      hook(this.currentMs)
    }
  }
}

export function createMockRuntime(options?: MockRuntimeOptions): MockRuntime {
  return new MockRuntime(options)
}
