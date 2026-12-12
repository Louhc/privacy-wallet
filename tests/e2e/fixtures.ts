import { test as base, expect } from 'playwright/test'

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
