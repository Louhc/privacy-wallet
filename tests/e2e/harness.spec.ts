import { expect, test } from './fixtures'

test('blocks requests to other origins even before going offline', async ({ context }) => {
  const tab = await context.newPage()
  await expect(tab.goto('https://blocked.invalid/')).rejects.toThrow(/ERR_BLOCKED_BY_CLIENT/)
})

test('loads the local preview at the configured size and goes offline', async ({ page, viewport }) => {
  expect(page.viewportSize()).toEqual(viewport)
  expect(await page.evaluate(() => navigator.onLine)).toBe(false)
  expect(await page.evaluate(() => new Promise<boolean>(resolve => {
    const socket = new WebSocket('ws://127.0.0.1:4173')
    socket.onopen = () => resolve(false)
    socket.onclose = () => resolve(true)
  }))).toBe(true)
})
