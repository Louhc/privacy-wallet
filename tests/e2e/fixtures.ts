import { test as base, expect, type Browser, type BrowserContext, type Locator, type Page } from 'playwright/test'

export interface NativeTestRequest {
  readonly kind: 'request'
  readonly version: '0.3.0'
  readonly command: string
  readonly requestId: string
  readonly args: Record<string, unknown>
  readonly idempotencyKey?: string
}

export type NativeServiceOutcome =
  | { readonly result: unknown; readonly progressFrames?: readonly unknown[] }
  | {
      readonly error: {
        readonly code: string
        readonly message: string
        readonly retry: string
      }
      readonly progressFrames?: readonly unknown[]
    }
  | { readonly rawReply: unknown; readonly progressFrames?: readonly unknown[] }

export type NativeServiceResponder = (
  request: NativeTestRequest,
) => NativeServiceOutcome | Promise<NativeServiceOutcome>

export interface NativeServiceHandle {
  readonly calls: readonly { command: string; request: NativeTestRequest }[]
  readonly emitRefresh: (notice: {
    readonly kind: 'refresh'
    readonly version: string
    readonly topic: string
  }) => Promise<void>
}

export async function installNativeService(
  page: Page,
  responder: NativeServiceResponder,
): Promise<NativeServiceHandle> {
  const calls: { command: string; request: NativeTestRequest }[] = []
  await page.exposeFunction('__pwNativeTestRequest', async (command: string, request: NativeTestRequest) => {
    calls.push({ command, request: structuredClone(request) })
    if (command !== request.command) throw new Error('Native command and request command differ.')
    const outcome = await responder(structuredClone(request))
    const progressFrames = outcome.progressFrames ? structuredClone(outcome.progressFrames) : []
    if ('rawReply' in outcome) {
      return { reply: outcome.rawReply, progressFrames }
    }
    if ('error' in outcome) {
      return {
        reply: {
          kind: 'failure',
          version: '0.3.0',
          command: request.command,
          requestId: request.requestId,
          error: outcome.error,
        },
        progressFrames,
      }
    }
    return {
      reply: {
        kind: 'success',
        version: '0.3.0',
        command: request.command,
        requestId: request.requestId,
        result: outcome.result,
      },
      progressFrames,
    }
  })

  await page.addInitScript(() => {
    const win = window as unknown as Record<string, unknown>
    let nextCallbackId = 1
    let nextEventId = 1
    const callbacks = new Map<number, (payload: unknown) => void>()
    const listeners = new Map<number, { event: string; handler: number }>()

    win['isTauri'] = true
    win['__TAURI_INTERNALS__'] = {
      invoke: async (
        cmd: string,
        payload: {
          request?: NativeTestRequest
          onProgress?: { id?: number }
          event?: string
          handler?: number
          eventId?: number
        },
      ) => {
        if (cmd === 'plugin:event|listen') {
          const eventId = nextEventId++
          if (typeof payload?.event === 'string' && typeof payload?.handler === 'number') {
            listeners.set(eventId, { event: payload.event, handler: payload.handler })
          }
          return eventId
        }
        if (cmd === 'plugin:event|unlisten') {
          if (typeof payload?.eventId === 'number') {
            listeners.delete(payload.eventId)
          }
          return undefined
        }
        const send = win['__pwNativeTestRequest'] as (
          command: string,
          request: NativeTestRequest,
        ) => Promise<{ reply: unknown; progressFrames: unknown[] }>
        if (!payload?.request) throw new Error('Missing native request envelope.')
        const channelId =
          payload.onProgress && typeof payload.onProgress.id === 'number'
            ? payload.onProgress.id
            : null
        const response = await send(cmd, payload.request)
        if (channelId !== null && Array.isArray(response.progressFrames)) {
          const cb = callbacks.get(channelId)
          if (cb) {
            for (let i = 0; i < response.progressFrames.length; i += 1) {
              cb({ index: i, message: response.progressFrames[i] })
            }
          }
        }
        return response.reply
      },
      transformCallback: (callback?: (payload: unknown) => void) => {
        const id = nextCallbackId++
        if (typeof callback === 'function') {
          callbacks.set(id, callback)
        }
        return id
      },
      unregisterCallback: (id: number) => {
        callbacks.delete(id)
      },
    }
    win['__TAURI_EVENT_PLUGIN_INTERNALS__'] = {
      unregisterListener: (_event: string, eventId: number) => {
        listeners.delete(eventId)
      },
      __emitTestEvent: (eventName: string, eventPayload: unknown) => {
        for (const [id, entry] of listeners.entries()) {
          if (entry.event !== eventName) continue
          const cb = callbacks.get(entry.handler)
          if (cb) {
            cb({ event: eventName, id, payload: eventPayload })
          }
        }
      },
    }
  })

  return {
    calls,
    emitRefresh: async notice => {
      await page.evaluate(payload => {
        const internals = (
          window as unknown as {
            __TAURI_EVENT_PLUGIN_INTERNALS__?: {
              __emitTestEvent?: (eventName: string, eventPayload: unknown) => void
            }
          }
        ).__TAURI_EVENT_PLUGIN_INTERNALS__
        internals?.__emitTestEvent?.('wallet-refresh', payload)
      }, notice)
    },
  }
}

export async function createOfflineContext(
  browser: Browser,
  baseURL: string | undefined,
  viewport?: { width: number; height: number } | null,
): Promise<BrowserContext> {
  if (!baseURL || new URL(baseURL).hostname !== '127.0.0.1') {
    throw new Error('Expected the local preview server.')
  }
  const context = await browser.newContext({
    baseURL,
    ...(viewport ? { viewport } : {}),
  })
  const origin = new URL(baseURL).origin
  await context.route('**/*', route => {
    const request = route.request()
    return new URL(request.url()).origin === origin && request.method() === 'GET'
      ? route.continue()
      : route.abort('blockedbyclient')
  })
  await context.routeWebSocket('**/*', socket => socket.close())
  return context
}

export async function openNativeServicePage(
  context: BrowserContext,
  responder: NativeServiceResponder,
): Promise<NativeServiceHandle & { readonly page: Page }> {
  await context.setOffline(false)
  const page = await context.newPage()
  const handle = await installNativeService(page, responder)
  const response = await page.goto('/native/index.native.html')
  if (!response?.ok()) throw new Error('Native preview unavailable.')
  await context.setOffline(true)
  return { page, ...handle }
}

// Install routes on Playwright's fresh per-test context before any pages exist.
export const test = base.extend({
  context: async ({ context, baseURL }, use) => {
    if (!baseURL || new URL(baseURL).hostname !== '127.0.0.1') {
      throw new Error('Expected the local preview server.')
    }
    const origin = new URL(baseURL).origin
    await context.route('**/*', route => {
      const request = route.request()
      return new URL(request.url()).origin === origin && request.method() === 'GET'
        ? route.continue()
        : route.abort('blockedbyclient')
    })
    await context.routeWebSocket('**/*', socket => socket.close())
    await use(context)
  },
  page: async ({ page, context }, use) => {
    const response = await page.goto('/index.demo.html')
    if (!response?.ok()) throw new Error('Demo preview unavailable.')
    await context.setOffline(true)
    await use(page)
  },
})

export { expect }
export type { Locator, Page }
