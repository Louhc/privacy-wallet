import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import {
  type BackendClient,
  type Command,
  type CommandArgs,
  type ProgressCommand,
  type ProgressWriteCallOptions,
  type ReadCallOptions,
  type ReadCommand,
  type RefreshObserver,
  type Request,
  type Unsubscribe,
  type WriteCallOptions,
  type WriteCommand,
} from '../client'
import {
  buildRequestEnvelope,
  createTypedBackendClient,
  isProgressCommand,
  mapTransportError,
  nextRequestId,
  parseProgressChannel,
  parseRefreshEvent,
  parseReply,
  validateOutgoingRequest,
} from '../validation'

export const REFRESH_EVENT_NAME = 'wallet-refresh'

export interface NativeProgressChannel {
  handle: unknown
  dispose(): void
}

export interface NativeTransport {
  isAvailable(): boolean
  invoke(command: Command, payload: { request: Request; onProgress?: unknown }): Promise<unknown>
  createProgressChannel(onMessage: (raw: unknown) => void): NativeProgressChannel
  listenRefresh(onMessage: (raw: unknown) => void): Promise<Unsubscribe>
}

export function createTauriTransport(): NativeTransport {
  return {
    isAvailable: () => {
      try {
        return isTauri()
      } catch {
        return false
      }
    },
    invoke: (command, payload) => invoke<unknown>(command, payload),
    createProgressChannel: onMessage => {
      let disposed = false
      const channel = new Channel<unknown>(frame => {
        if (!disposed) {
          onMessage(frame)
        }
      })
      return {
        handle: channel,
        dispose: () => {
          disposed = true
          channel.onmessage = () => {}
        },
      }
    },
    listenRefresh: async onMessage => {
      const unlisten = await listen<unknown>(REFRESH_EVENT_NAME, event => {
        onMessage(event.payload)
      })
      return () => {
        unlisten()
      }
    },
  }
}

export interface NativeClientOptions {
  transport?: NativeTransport
}

/**
 * Native Tauri IPC adapter.
 * Performs strictly transport invocation, wire validation, correlation,
 * progress/refresh listener lifetimes, and closed safe-error conversion.
 * Never falls back to mock behavior and never implements wallet logic.
 */
export function createNativeClient(options?: NativeClientOptions): BackendClient {
  const transport = options?.transport ?? createTauriTransport()

  async function send<C extends Command>(
    command: C,
    args: CommandArgs<C>,
    callOptions?: ReadCallOptions | WriteCallOptions | ProgressWriteCallOptions,
  ) {
    const requestId = callOptions?.requestId ?? nextRequestId('native')
    const idempotencyKey =
      callOptions !== undefined && 'idempotencyKey' in callOptions
        ? callOptions.idempotencyKey
        : undefined

    const envelope = buildRequestEnvelope(command, args, requestId, idempotencyKey)
    if (!validateOutgoingRequest(envelope)) {
      return {
        ok: false as const,
        command,
        requestId,
        error: mapTransportError(command, 'invalidRequest'),
      }
    }

    if (!transport.isAvailable()) {
      return {
        ok: false as const,
        command,
        requestId,
        error: mapTransportError(command, 'missingRuntime'),
      }
    }

    const onProgress =
      isProgressCommand(command) && callOptions !== undefined && 'onProgress' in callOptions
        ? callOptions.onProgress
        : undefined
    let progressChannel: NativeProgressChannel | undefined

    if (onProgress) {
      progressChannel = transport.createProgressChannel(rawFrame => {
        const progress = parseProgressChannel(rawFrame)
        if (progress) {
          onProgress(progress)
        }
      })
    }

    try {
      const payload: { request: Request; onProgress?: unknown } =
        progressChannel !== undefined
          ? { request: envelope, onProgress: progressChannel.handle }
          : { request: envelope }
      const rawReply = await transport.invoke(command, payload)
      const listOperationsFilterKind =
        command === 'list_operations'
          ? (args as CommandArgs<'list_operations'>).filters.kind
          : undefined
      return parseReply(
        rawReply,
        listOperationsFilterKind !== undefined
          ? { command, requestId, listOperationsFilterKind }
          : { command, requestId },
      )
    } catch {
      return {
        ok: false as const,
        command,
        requestId,
        error: mapTransportError(command, 'transport'),
      }
    } finally {
      progressChannel?.dispose()
    }
  }

  function onRefresh(observer: RefreshObserver): Unsubscribe {
    if (!transport.isAvailable()) {
      return () => {}
    }

    let disposed = false
    let unlisten: Unsubscribe | undefined

    try {
      void transport
        .listenRefresh(rawNotice => {
          if (disposed) return
          const notice = parseRefreshEvent(rawNotice)
          if (notice) {
            observer(notice)
          }
        })
        .then(stop => {
          if (disposed) {
            stop()
          } else {
            unlisten = stop
          }
        })
        .catch(() => {
          // Listener registration failure leaves no active subscription
          // and never exposes raw transport errors.
        })
    } catch {
      // Synchronous transport failure leaves no active subscription.
    }

    return () => {
      disposed = true
      if (unlisten) {
        const stop = unlisten
        unlisten = undefined
        stop()
      }
    }
  }

  return createTypedBackendClient({
    read: <C extends ReadCommand>(
      command: C,
      args: CommandArgs<C>,
      callOptions?: ReadCallOptions,
    ) => send(command, args, callOptions),

    write: <C extends WriteCommand>(
      command: C,
      args: CommandArgs<C>,
      callOptions: C extends ProgressCommand ? ProgressWriteCallOptions : WriteCallOptions,
    ) => send(command, args, callOptions),

    onRefresh,
  })
}
