import { expect, openNativeServicePage, test } from './fixtures'

const CHAIN_ID = '1'
const UNIVERSAL_ADDRESS = '0zkUniversalFixture'
const RESTRICTED_ADDRESS = '0zkRestrictedFixture'

interface TestWallet {
  kind: 'locked' | 'unlocked'
  walletId: string
  walletType?: 'full' | 'viewOnly'
  allowed?: string[]
  addresses?: {
    kind: 'private'
    applicability: 'universal' | 'restricted'
    value: string
    chainId?: string
  }[]
  accountId?: string
  revision: string
}

type TestAccount =
  | { kind: 'absent' }
  | {
      kind: 'linked'
      accountId: string
      address: { kind: 'public'; chainId: string; value: string }
      signerAvailable: boolean
      shieldPreparation: 'notRequired'
    }

function capabilities(options?: {
  networks?: string[]
  actions?: string[]
  createProtected?: boolean
  restoreProtected?: boolean
}) {
  return {
    contractVersion: '0.3.0',
    profile: 'railgun',
    networks: options?.networks ?? [],
    actions: options?.actions ?? ['view', 'receive'],
    methods: [],
    interactions: 'protected',
    publicSigning: 'protected',
    privateSpending: 'protected',
    userPreparation: false,
    shieldPreparation: false,
    createSample: false,
    importSample: false,
    createProtected: options?.createProtected ?? false,
    restoreProtected: options?.restoreProtected ?? false,
  }
}

function unlockedWallet(
  walletId: string,
  walletType: 'full' | 'viewOnly' = 'full',
  allowed = ['view', 'receive'],
): TestWallet {
  return {
    kind: 'unlocked',
    walletId,
    walletType,
    allowed,
    addresses: [
      { kind: 'private', applicability: 'universal', value: `${UNIVERSAL_ADDRESS}-${walletId}` },
      {
        kind: 'private',
        applicability: 'restricted',
        chainId: CHAIN_ID,
        value: `${RESTRICTED_ADDRESS}-${walletId}`,
      },
    ],
    revision: '1',
  }
}

function walletSummary(wallet: TestWallet) {
  return {
    walletId: wallet.walletId,
    locked: wallet.kind === 'locked',
    revision: wallet.revision,
  }
}

function result(value: unknown) {
  return { result: value } as const
}

function failure(code: 'declined' | 'interrupted') {
  return {
    error: {
      code,
      message: code === 'declined' ? 'unlock' : 'refresh',
      retry: code === 'declined' ? 'never' : 'readAgain',
    },
  } as const
}

test.describe('Native protected lifecycle and receiving (T128)', () => {
  test('creates and restores full/view-only wallets through protected interactions only', async ({
    context,
  }) => {
    const wallets = new Map<string, TestWallet>()
    let createAttempts = 0
    const { page, calls } = await openNativeServicePage(context, async request => {
      switch (request.command) {
        case 'get_app_health':
          return result({ status: 'ready' })
        case 'get_capabilities':
          return result(capabilities({ createProtected: true, restoreProtected: true }))
        case 'list_wallets':
          return result({ items: [...wallets.values()].map(walletSummary) })
        case 'get_wallet': {
          const wallet = wallets.get(request.args['walletId'] as string)
          if (!wallet) throw new Error('Requested wallet is missing from the fixture.')
          return result(wallet)
        }
        case 'list_networks':
          return result({ items: [] })
        case 'list_pending_requests':
          return result({ items: [] })
        case 'create_wallet': {
          createAttempts += 1
          if (createAttempts === 1) {
            return result({
              status: 'interrupted',
              purpose: 'createWallet',
              interactionRef: 'protected-create-resume',
            })
          }
          const wallet = unlockedWallet('native-created-full')
          wallets.set(wallet.walletId, wallet)
          return result({ status: 'completed', walletId: wallet.walletId, next: 'refresh' })
        }
        case 'import_wallet': {
          const choice = request.args['importChoice'] as { walletType: 'full' | 'viewOnly' }
          const wallet = unlockedWallet(
            choice.walletType === 'full' ? 'native-restored-full' : 'native-restored-view',
            choice.walletType,
          )
          wallets.set(wallet.walletId, wallet)
          return result({ status: 'completed', walletId: wallet.walletId, next: 'refresh' })
        }
        default:
          throw new Error(`Unexpected command: ${request.command}`)
      }
    })

    await expect(page.locator('[data-bootstrap-phase="ready"]')).toBeVisible()
    await page.getByRole('button', { name: 'Create wallet with service' }).click()
    await expect(page.getByText(/protected interaction interrupted/i)).toBeVisible()
    await page.getByRole('button', { name: 'Resume protected interaction' }).click()
    await expect(
      page.getByRole('heading', { name: 'Active wallet: native-created-full' }),
    ).toBeVisible()

    await page.getByLabel('Restore wallet type').selectOption('full')
    await page.getByRole('button', { name: 'Restore wallet with service' }).click()
    await expect(
      page.getByRole('heading', { name: 'Active wallet: native-restored-full' }),
    ).toBeVisible()

    await page.getByLabel('Restore wallet type').selectOption('viewOnly')
    await page.getByRole('button', { name: 'Restore wallet with service' }).click()
    await expect(
      page.getByRole('heading', { name: 'Active wallet: native-restored-view' }),
    ).toBeVisible()
    await expect(page.getByText('View-only (informational only)')).toBeVisible()

    const createRequests = calls.filter(call => call.request.command === 'create_wallet')
    expect(createRequests).toHaveLength(2)
    expect(createRequests[1]?.request.args['setup']).toMatchObject({
      kind: 'protected',
      purpose: 'createWallet',
      walletType: 'full',
      interactionRef: 'protected-create-resume',
    })
    const restoreChoices = calls
      .filter(call => call.request.command === 'import_wallet')
      .map(call => call.request.args['importChoice'])
    expect(restoreChoices).toEqual([
      { kind: 'protected', purpose: 'restoreWallet', walletType: 'full' },
      { kind: 'protected', purpose: 'restoreWallet', walletType: 'viewOnly' },
    ])
    for (const call of calls) {
      expect(JSON.stringify(call.request.args)).not.toMatch(
        /recoveryPhrase|mnemonic|privateKey|password|seedPhrase/i,
      )
    }
    await expect(page.getByRole('button', { name: /sample/i })).toHaveCount(0)
    await expect(page.locator('input[type="password"]')).toHaveCount(0)
    await expect(page.getByLabel(/recovery phrase|mnemonic|seed phrase|private key/i)).toHaveCount(0)
  })

  test('selects and removes a public account, copies receive addresses, and separates signer authority', async ({
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    let wallet = unlockedWallet('native-view', 'viewOnly', ['view', 'receive', 'selectAccount'])
    let account: TestAccount = {
      kind: 'linked',
      accountId: 'account-a',
      address: { kind: 'public', chainId: CHAIN_ID, value: '0xPublicFixtureA' },
      signerAvailable: true,
      shieldPreparation: 'notRequired',
    }
    wallet.accountId = 'account-a'
    const { page, calls } = await openNativeServicePage(context, async request => {
      switch (request.command) {
        case 'get_app_health':
          return result({ status: 'ready' })
        case 'get_capabilities':
          return result(
            capabilities({
              networks: [CHAIN_ID],
              actions: ['view', 'receive', 'selectAccount'],
            }),
          )
        case 'list_wallets':
          return result({ items: [walletSummary(wallet)] })
        case 'get_wallet':
          return result(wallet)
        case 'list_networks':
          return result({ items: [{ chainId: CHAIN_ID, label: 'Fixture Network' }] })
        case 'get_network_status':
          return result({
            chainId: CHAIN_ID,
            available: true,
            deploymentId: 'fixture-deployment',
            protocolVersion: 'fixture-v1',
            gasAsset: { chainId: CHAIN_ID, assetId: 'fixture-gas', symbol: 'FGAS', decimals: '18' },
            height: '1',
            proofResources: [],
            methods: [],
            feeAssets: [],
          })
        case 'list_assets':
          return result({ items: [] })
        case 'list_pending_requests':
          return result({ items: [] })
        case 'get_public_account':
          return result(account)
        case 'select_public_account': {
          const interaction = request.args['interaction'] as { kind: string }
          if (interaction.kind === 'disconnect') {
            account = { kind: 'absent' }
          } else {
            account = {
              kind: 'linked',
              accountId: 'account-b',
              address: { kind: 'public', chainId: CHAIN_ID, value: '0xPublicFixtureB' },
              signerAvailable: true,
              shieldPreparation: 'notRequired',
            }
          }
          const nextRevision = (Number(wallet.revision) + 1).toString()
          wallet = { ...wallet, revision: nextRevision }
          if (account.kind === 'linked') wallet.accountId = account.accountId
          else delete wallet.accountId
          return result(account)
        }
        case 'get_public_balances':
          return result({
            scope: { walletId: wallet.walletId, chainId: CHAIN_ID },
            accountId: account.kind === 'linked' ? account.accountId : 'account-a',
            gas: { chainId: CHAIN_ID, assetId: 'fixture-gas', units: '0' },
            tokens: [],
            revision: '1',
          })
        case 'get_private_balances':
          return result({
            scope: { walletId: wallet.walletId, chainId: CHAIN_ID },
            eligibilityStatus: 'ready',
            assets: [],
            revision: '1',
          })
        case 'get_sync_status':
          return result({
            scope: { walletId: wallet.walletId, chainId: CHAIN_ID },
            origin: '0',
            current: '1',
            target: '1',
            stage: 'ready',
            eligibilityStage: 'ready',
            supportedActions: [],
            updatedAt: '2026-12-13T00:00:00Z',
            canRetry: false,
            revision: '1',
          })
        case 'lock_wallet':
          wallet = { kind: 'locked', walletId: wallet.walletId, revision: '2' }
          return result(wallet)
        default:
          throw new Error(`Unexpected command: ${request.command}`)
      }
    })

    await page.getByRole('button', { name: /native-view/ }).click()
    const accountRegion = page.getByRole('region', { name: 'Public funding account' })
    await expect(accountRegion.getByText('account-a', { exact: true })).toBeVisible()
    await expect(accountRegion).toContainText(/signer available/i)
    await expect(page.getByTestId('action-perm-transfer')).toHaveAttribute('data-permitted', 'false')
    await expect(page.getByRole('button', { name: 'Payments' })).toBeDisabled()

    const universalAddress = `${UNIVERSAL_ADDRESS}-native-view`
    await expect(page.getByText(universalAddress, { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Copy universal private address' }).click()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(universalAddress)

    const selectionIndex = calls.length
    await page.getByRole('button', { name: 'Change public account' }).click()
    await expect(accountRegion.getByText('account-b', { exact: true })).toBeVisible()
    const selectionFollowUp = calls.slice(selectionIndex).map(call => call.request.command)
    expect(selectionFollowUp).toContain('get_wallet')
    expect(selectionFollowUp).toContain('get_public_account')

    await page.getByRole('button', { name: 'Disconnect public account' }).click()
    await expect(accountRegion.getByText(/no public account linked/i)).toBeVisible()
    await expect(page.getByText(universalAddress, { exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Lock wallet' }).click()
    await expect(page.getByText(universalAddress, { exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /copy .* private address/i })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /sample/i })).toHaveCount(0)
  })

  test('keeps a wallet locked after declined or interrupted protected unlock', async ({ context }) => {
    let wallet: TestWallet = { kind: 'locked', walletId: 'native-locked', revision: '1' }
    let unlockAttempts = 0
    const { page } = await openNativeServicePage(context, async request => {
      switch (request.command) {
        case 'get_app_health':
          return result({ status: 'ready' })
        case 'get_capabilities':
          return result(capabilities())
        case 'list_wallets':
          return result({ items: [walletSummary(wallet)] })
        case 'get_wallet':
          return result(wallet)
        case 'list_networks':
          return result({ items: [] })
        case 'list_pending_requests':
          return result({ items: [] })
        case 'unlock_wallet':
          unlockAttempts += 1
          if (unlockAttempts === 1) return failure('declined')
          if (unlockAttempts === 2) return failure('interrupted')
          wallet = unlockedWallet('native-locked')
          wallet.revision = '2'
          return result(wallet)
        default:
          throw new Error(`Unexpected command: ${request.command}`)
      }
    })

    await page.getByRole('button', { name: /native-locked/ }).click()
    const unlockButton = page.getByRole('button', { name: 'Unlock wallet with service' })
    await unlockButton.click()
    await expect(page.getByText(/protected unlock was declined/i)).toBeVisible()
    await expect(page.getByText(/wallet locked \(native-locked\)/i)).toBeVisible()
    await expect(page.getByText(new RegExp(UNIVERSAL_ADDRESS))).toHaveCount(0)

    await unlockButton.click()
    await expect(page.getByText(/protected unlock was interrupted/i)).toBeVisible()
    await expect(page.getByText(/wallet locked \(native-locked\)/i)).toBeVisible()
    await expect(page.getByText(new RegExp(UNIVERSAL_ADDRESS))).toHaveCount(0)

    await unlockButton.click()
    await expect(page.getByText(new RegExp(`${UNIVERSAL_ADDRESS}-native-locked`))).toBeVisible()
  })

  test('ignores a protected create callback that finishes after a wallet switch', async ({ context }) => {
    const wallets = new Map<string, TestWallet>([
      ['native-a', unlockedWallet('native-a')],
      ['native-b', unlockedWallet('native-b')],
    ])
    let releaseCreate!: () => void
    const createGate = new Promise<void>(resolve => {
      releaseCreate = resolve
    })
    let markCreateComplete!: () => void
    const createComplete = new Promise<void>(resolve => {
      markCreateComplete = resolve
    })
    const { page, calls } = await openNativeServicePage(context, async request => {
      switch (request.command) {
        case 'get_app_health':
          return result({ status: 'ready' })
        case 'get_capabilities':
          return result(capabilities({ createProtected: true }))
        case 'list_wallets':
          return result({ items: [...wallets.values()].map(walletSummary) })
        case 'get_wallet': {
          const wallet = wallets.get(request.args['walletId'] as string)
          if (!wallet) throw new Error('Requested wallet is missing from the fixture.')
          return result(wallet)
        }
        case 'list_networks':
          return result({ items: [] })
        case 'list_pending_requests':
          return result({ items: [] })
        case 'create_wallet':
          await createGate
          wallets.set('native-late', unlockedWallet('native-late'))
          markCreateComplete()
          return result({ status: 'completed', walletId: 'native-late', next: 'refresh' })
        default:
          throw new Error(`Unexpected command: ${request.command}`)
      }
    })

    await page.getByRole('button', { name: /native-a/ }).click()
    await expect(page.getByRole('heading', { name: 'Active wallet: native-a' })).toBeVisible()
    await page.getByRole('button', { name: 'Create wallet with service' }).click()
    await page.getByRole('button', { name: /native-b/ }).click()
    await expect(page.getByRole('heading', { name: 'Active wallet: native-b' })).toBeVisible()
    releaseCreate()
    await createComplete
    await page.evaluate(
      () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )

    await expect(page.getByRole('heading', { name: 'Active wallet: native-b' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Active wallet: native-late' })).toHaveCount(0)
    expect(calls.some(call => call.request.command === 'get_wallet' && call.request.args['walletId'] === 'native-late')).toBe(false)
  })
})
