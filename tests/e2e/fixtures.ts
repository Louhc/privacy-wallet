import { test as base, expect, type BrowserContext, type Page } from 'playwright/test'

export interface NativeTestRequest {
  readonly kind: 'request'
  readonly version: '0.3.0'
  readonly command: string
  readonly requestId: string
  readonly args: Record<string, unknown>
  readonly idempotencyKey?: string
}

export type NativeServiceOutcome =
  | { readonly result: unknown }
  | {
      readonly error: {
        readonly code: string
        readonly message: string
        readonly retry: string
      }
    }

export type NativeServiceResponder = (
  request: NativeTestRequest,
) => NativeServiceOutcome | Promise<NativeServiceOutcome>

export async function installNativeService(
  page: Page,
  responder: NativeServiceResponder,
): Promise<{ readonly calls: readonly { command: string; request: NativeTestRequest }[] }> {
  const calls: { command: string; request: NativeTestRequest }[] = []
  await page.exposeFunction('__pwNativeTestRequest', async (command: string, request: NativeTestRequest) => {
    calls.push({ command, request: structuredClone(request) })
    if (command !== request.command) throw new Error('Native command and request command differ.')
    const outcome = await responder(structuredClone(request))
    if ('error' in outcome) {
      return {
        kind: 'failure',
        version: '0.3.0',
        command: request.command,
        requestId: request.requestId,
        error: outcome.error,
      }
    }
    return {
      kind: 'success',
      version: '0.3.0',
      command: request.command,
      requestId: request.requestId,
      result: outcome.result,
    }
  })

  await page.addInitScript(() => {
    const win = window as unknown as Record<string, unknown>
    win['isTauri'] = true
    win['__TAURI_INTERNALS__'] = {
      invoke: async (cmd: string, payload: { request?: NativeTestRequest }) => {
        if (cmd === 'plugin:event|listen') return 1
        if (cmd === 'plugin:event|unlisten') return undefined
        const send = win['__pwNativeTestRequest'] as (
          command: string,
          request: NativeTestRequest,
        ) => Promise<unknown>
        if (!payload.request) throw new Error('Missing native request envelope.')
        return send(cmd, payload.request)
      },
      transformCallback: () => 1,
      unregisterCallback: () => undefined,
    }
    win['__TAURI_EVENT_PLUGIN_INTERNALS__'] = {
      unregisterListener: () => undefined,
    }
  })

  return { calls }
}

export async function openNativeServicePage(
  context: BrowserContext,
  responder: NativeServiceResponder,
): Promise<{ readonly page: Page; readonly calls: readonly { command: string; request: NativeTestRequest }[] }> {
  const page = await context.newPage()
  const { calls } = await installNativeService(page, responder)
  const response = await page.goto('/native/index.native.html')
  if (!response?.ok()) throw new Error('Native preview unavailable.')
  await context.setOffline(true)
  return { page, calls }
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
