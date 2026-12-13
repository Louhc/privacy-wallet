import { expect, test } from './fixtures'

const walletId = 'sample-wallet-a'

async function run<T>(page: Parameters<Parameters<typeof test>[2]>[0]['page'], body: string): Promise<T> {
  return page.evaluate(source => {
    const runtime = (window as unknown as { __PW_DEMO_RUNTIME__?: unknown }).__PW_DEMO_RUNTIME__
    if (!runtime) throw new Error('Demo runtime hook missing')
    return new Function('runtime', `return (${source})(runtime)`)(runtime) as T
  }, body) as Promise<T>
}

async function createWallet(page: Parameters<Parameters<typeof test>[2]>[0]['page']) {
  const create = page.getByRole('region', { name: /create sample wallet/i })
  await create.getByLabel(/sample profile/i).selectOption('sampleA')
  await create.getByLabel(/wallet type/i).selectOption('full')
  await create.getByRole('button', { name: /create sample wallet/i }).click()
  await expect(page.getByText('sample-priv-addr-a', { exact: true })).toBeVisible()
}

async function createContact(page: Parameters<Parameters<typeof test>[2]>[0]['page']) {
  await page.getByRole('button', { name: 'Contacts', exact: true }).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: /create contact/i }).focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: /create contact/i })
  await dialog.getByLabel(/contact label/i).fill('Keyboard contact')
  await dialog.getByLabel(/^public address/i).fill('sample-pub-addr-keyboard')
  await dialog.getByLabel(/private universal address/i).fill('0zk1sample-keyboard-universal')
  await dialog.getByLabel(/private restricted address/i).fill('0zk1sample-keyboard-restricted')
  await dialog.getByRole('button', { name: /save contact/i }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Keyboard contact', { exact: true })).toBeVisible()
}

test.describe('User Story 6 - Reuse contacts and preferences (T098)', () => {
  test('supports keyboard CRUD, compatible payment selection, stale deletion and rejected preferences offline', async ({ page }) => {
    expect(await page.evaluate(() => navigator.onLine)).toBe(false)
    await expect(page.locator('[data-bootstrap-phase="ready"]')).toBeVisible()
    await createWallet(page)
    await createContact(page)
    await page.getByRole('button', { name: /edit keyboard contact/i }).focus()
    await page.keyboard.press('Enter')
    const edit = page.getByRole('dialog', { name: /edit contact/i })
    const editLabel = edit.getByLabel(/contact label/i)
    await editLabel.press('End')
    await editLabel.press('Backspace')
    await expect(editLabel).toBeFocused()
    await expect(editLabel).toHaveValue('Keyboard contac')
    const existingLabel = await editLabel.inputValue()
    for (let index = 0; index < existingLabel.length; index += 1) {
      await editLabel.press('Backspace')
    }
    await expect(editLabel).toHaveValue('')
    await editLabel.pressSequentially('Edited keyboard contact')
    await expect(editLabel).toHaveValue('Edited keyboard contact')
    await edit.getByRole('button', { name: /save contact/i }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByText('Edited keyboard contact', { exact: true })).toBeVisible()

    await run(page, `(runtime) => runtime.preparePrivateSpend('${walletId}', '1001')`)
    await page.getByRole('button', { name: 'Payments', exact: true }).click()
    await page.getByRole('button', { name: 'Private transfer', exact: true }).click()
    await page.getByLabel(/saved contact/i).selectOption({ label: 'Edited keyboard contact' })
    const destination = page.getByLabel(/contact destination/i)
    await expect(destination.getByRole('option', { name: /0zk/ })).toHaveCount(2)
    await destination.selectOption({ label: 'Private restricted (chain 1001) — 0zk1sample-keyboard-restricted' })
    await expect(page.getByLabel(/private destination address/i)).toHaveValue('0zk1sample-keyboard-restricted')
    await page.getByLabel('Asset', { exact: true }).selectOption('asset-susd')
    await page.getByLabel('Amount', { exact: true }).fill('1')
    await page.getByRole('button', { name: /continue to review/i }).click()
    await page.getByRole('button', { name: /request estimate/i }).click()
    const review = page.getByRole('region', { name: /payment review/i })
    await expect(review).toContainText('0zk1sample-keyboard-restricted')

    await run(page, `(runtime) => {
      const client = runtime.createClient()
      return client.listContacts({ context: { walletId: '${walletId}' }, page: { limit: 1 } }).then(reply => {
        const contact = reply.result.items[0]
        return client.deleteContact({
          context: { walletId: '${walletId}', expectedRevision: contact.revision },
          contactId: contact.contactId,
        }, { idempotencyKey: 'e2e-delete-reviewed-contact' })
      })
    }`)
    await expect(review).toContainText('0zk1sample-keyboard-restricted')
    await expect(review.getByLabel(/i consent to this exact quote/i)).toBeEnabled()

    await page.getByRole('button', { name: 'Contacts', exact: true }).click()
    await expect(page.getByText('Edited keyboard contact', { exact: true })).toHaveCount(0)

    await createContact(page)
    await page.getByRole('button', { name: /delete keyboard contact/i }).focus()
    await page.keyboard.press('Enter')
    const confirmation = page.getByRole('dialog', { name: /delete contact/i })
    await confirmation.getByRole('button', { name: /confirm delete/i }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByText('Keyboard contact', { exact: true })).toHaveCount(0)

    await page.getByRole('button', { name: 'Preferences', exact: true }).click()
    const preferences = page.getByRole('region', { name: /wallet preferences/i })
    await preferences.getByLabel(/automatic lock/i).fill('30')
    await preferences.getByLabel(/preferred submission/i).selectOption('selfRelay')
    await preferences.getByRole('button', { name: /save preferences/i }).click()
    await expect(preferences).toContainText(/preferences saved/i)

    await run(page, '(runtime) => runtime.rejectPreferredMethod("selfRelay")')
    await preferences.getByRole('button', { name: /save preferences/i }).click()
    await expect(preferences).toContainText(/rejected|unavailable|not supported/i)
    await expect(preferences.getByLabel(/preferred submission/i)).toHaveValue('selfRelay')
    await expect(page.getByRole('button', { name: 'Private transfer', exact: true })).toHaveCount(0)
  })
})
