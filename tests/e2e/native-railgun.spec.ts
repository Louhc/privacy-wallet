import {
  createOfflineContext,
  expect,
  openNativeServicePage,
  test,
  type NativeServiceOutcome,
  type NativeTestRequest,
  type Page,
} from './fixtures'

const VERSION = '0.3.0' as const

function ok(result: unknown, progressFrames?: readonly unknown[]): NativeServiceOutcome {
  return progressFrames ? { result, progressFrames } : { result }
}

function fail(
  code: string,
  message: 'refresh' | 'unlock' | 'checkInput' | 'review' | 'wait' | 'contactSupport' | 'unavailable',
  retry: 'never' | 'readAgain' | 'reconcile' | 'newReview',
): NativeServiceOutcome {
  return { error: { code, message, retry } }
}

interface FixtureWallet {
  kind: 'locked' | 'unlocked'
  walletId: string
  walletType: 'full' | 'viewOnly'
  allowed: string[]
  addresses: (
    | { kind: 'private'; applicability: 'universal'; value: string }
    | { kind: 'private'; applicability: 'restricted'; chainId: string; value: string }
  )[]
  accountId?: string
  revision: string
}

function walletPayload(wallet: FixtureWallet) {
  if (wallet.kind === 'locked') {
    return { kind: 'locked', walletId: wallet.walletId, revision: wallet.revision }
  }
  return {
    kind: 'unlocked',
    walletId: wallet.walletId,
    walletType: wallet.walletType,
    allowed: wallet.allowed,
    addresses: wallet.addresses,
    ...(wallet.accountId ? { accountId: wallet.accountId } : {}),
    revision: wallet.revision,
  }
}

function walletSummary(wallet: FixtureWallet) {
  return {
    walletId: wallet.walletId,
    locked: wallet.kind === 'locked',
    revision: wallet.revision,
  }
}

async function assertZeroDemoOrSecretControls(page: Parameters<typeof expect>[0] extends never ? never : Page) {
  await expect(page.locator('[data-demo-banner="true"]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /sample/i })).toHaveCount(0)
  await expect(page.locator('input[type="password"]')).toHaveCount(0)
  await expect(page.getByLabel(/recovery phrase|mnemonic|seed phrase|private key/i)).toHaveCount(0)
}

test.describe('Unchanged native production bundle –Profile A full access [profile-a]', () => {
  const CHAIN_A = '11155111'
  const DEPLOY_A = 'railgun-profile-a-v1'
  const SPENDER_A = { kind: 'public' as const, chainId: CHAIN_A, value: '0xSpenderProfileA' }
  const ASSET_USD_A = 'asset-a-usd'
  const ASSET_ETH_A = 'asset-a-eth'
  const GAS_A = { chainId: CHAIN_A, assetId: 'gas-a-eth', symbol: 'AETH', decimals: '18' }
  const FULL_ACTIONS = [
    'view',
    'receive',
    'shield',
    'transfer',
    'unshield',
    'approve',
    'prove',
    'authorize',
    'submit',
    'cancel',
    'sync',
    'prepare',
    'selectAccount',
    'prepareShield',
    'contacts',
    'settings',
  ]

  function profileACapabilities() {
    return {
      contractVersion: VERSION,
      profile: 'railgun',
      networks: [CHAIN_A],
      actions: FULL_ACTIONS,
      methods: ['broadcaster', 'selfRelay'],
      interactions: 'protected',
      publicSigning: 'protected',
      privateSpending: 'protected',
      userPreparation: true,
      shieldPreparation: true,
      createSample: false,
      importSample: false,
      createProtected: true,
      restoreProtected: true,
    }
  }

  function profileANetworkStatus(deploymentId = DEPLOY_A) {
    return {
      chainId: CHAIN_A,
      available: true,
      deploymentId,
      protocolVersion: 'railgun-v3',
      gasAsset: GAS_A,
      height: '5000',
      shieldSpender: SPENDER_A,
      proofResources: [{ resourceId: 'circuit-a', version: '1.0.0' }],
      methods: ['broadcaster', 'selfRelay'],
      feeAssets: [ASSET_USD_A, ASSET_ETH_A],
      senderVisibility: ['hidden', 'disclosed'],
    }
  }

  function profileAAssets() {
    return [
      {
        chainId: CHAIN_A,
        assetId: ASSET_USD_A,
        contract: { kind: 'public', chainId: CHAIN_A, value: '0xContractProfileAUsd' },
        symbol: 'AUSD',
        decimals: '6',
      },
      {
        chainId: CHAIN_A,
        assetId: ASSET_ETH_A,
        contract: { kind: 'public', chainId: CHAIN_A, value: '0xContractProfileAEth' },
        symbol: 'AWETH',
        decimals: '18',
      },
    ]
  }

  test('[profile-a][lifecycle-receive-contacts-prefs] protected create/restore, account choice, receive copy, lock/unlock, keyboard contacts & preferences', async ({
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const wallets = new Map<string, FixtureWallet>()
    let createAttempts = 0
    let account:
      | { kind: 'absent' }
      | {
          kind: 'linked'
          accountId: string
          address: { kind: 'public'; chainId: string; value: string }
          signerAvailable: boolean
          shieldPreparation: 'notRequired' | 'required' | 'ready'
        } = {
      kind: 'linked',
      accountId: 'acct-a-1',
      address: { kind: 'public', chainId: CHAIN_A, value: '0xPublicAcctA1' },
      signerAvailable: true,
      shieldPreparation: 'notRequired',
    }
    const contacts = new Map<
      string,
      { contactId: string; label: string; destinations: unknown[]; revision: string }
    >()
    let nextContactNum = 1
    let settings = {
      network: CHAIN_A,
      autoLockSeconds: '300',
      preferredMethod: 'broadcaster' as 'broadcaster' | 'selfRelay' | undefined,
      revision: '1',
    }
    let rejectSelfRelayPref = false

    const { page, calls } = await openNativeServicePage(context, async (req: NativeTestRequest) => {
      switch (req.command) {
        case 'get_app_health':
          return ok({ status: 'ready' })
        case 'get_capabilities':
          return ok(profileACapabilities())
        case 'list_wallets':
          return ok({ items: [...wallets.values()].map(walletSummary) })
        case 'get_wallet': {
          const w = wallets.get(req.args['walletId'] as string)
          return w ? ok(walletPayload(w)) : fail('notFound', 'refresh', 'readAgain')
        }
        case 'create_wallet': {
          createAttempts += 1
          if (createAttempts === 1) {
            return ok({
              status: 'interrupted',
              purpose: 'createWallet',
              interactionRef: 'iref-create-a',
            })
          }
          const created: FixtureWallet = {
            kind: 'unlocked',
            walletId: 'wallet-a-created',
            walletType: 'full',
            allowed: FULL_ACTIONS,
            addresses: [
              { kind: 'private', applicability: 'universal', value: '0zk1ProfileACreatedUniv' },
              {
                kind: 'private',
                applicability: 'restricted',
                chainId: CHAIN_A,
                value: '0zk1ProfileACreatedRestr',
              },
            ],
            ...(account.kind === 'linked' ? { accountId: account.accountId } : {}),
            revision: '1',
          }
          wallets.set(created.walletId, created)
          return ok({ status: 'completed', walletId: created.walletId, next: 'refresh' })
        }
        case 'import_wallet': {
          const restored: FixtureWallet = {
            kind: 'unlocked',
            walletId: 'wallet-a-restored',
            walletType: 'full',
            allowed: FULL_ACTIONS,
            addresses: [
              { kind: 'private', applicability: 'universal', value: '0zk1ProfileARestoredUniv' },
            ],
            ...(account.kind === 'linked' ? { accountId: account.accountId } : {}),
            revision: '1',
          }
          wallets.set(restored.walletId, restored)
          return ok({ status: 'completed', walletId: restored.walletId, next: 'refresh' })
        }
        case 'lock_wallet': {
          const w = wallets.get(req.args['walletId'] as string)!
          w.kind = 'locked'
          w.revision = String(Number(w.revision) + 1)
          return ok(walletPayload(w))
        }
        case 'unlock_wallet': {
          const w = wallets.get(req.args['walletId'] as string)!
          w.kind = 'unlocked'
          w.revision = String(Number(w.revision) + 1)
          return ok(walletPayload(w))
        }
        case 'list_networks':
          return ok({ items: [{ chainId: CHAIN_A, label: 'Profile A Network' }] })
        case 'get_network_status':
          return ok(profileANetworkStatus())
        case 'list_assets':
          return ok({ items: profileAAssets() })
        case 'list_pending_requests':
          return ok({ items: [] })
        case 'list_operations':
          return ok({ kind: 'page', page: { items: [] } })
        case 'list_transactions':
          return ok({ items: [] })
        case 'get_public_account':
          return ok(account)
        case 'select_public_account': {
          const interaction = req.args['interaction'] as { kind: string }
          const scope = req.args['scope'] as { walletId: string }
          const w = wallets.get(scope.walletId)!
          if (interaction.kind === 'disconnect') {
            account = { kind: 'absent' }
            delete w.accountId
          } else {
            account = {
              kind: 'linked',
              accountId: 'acct-a-2',
              address: { kind: 'public', chainId: CHAIN_A, value: '0xPublicAcctA2' },
              signerAvailable: true,
              shieldPreparation: 'notRequired',
            }
            w.accountId = account.accountId
          }
          w.revision = String(Number(w.revision) + 1)
          return ok(account)
        }
        case 'get_public_balances':
          return ok({
            scope: req.args['scope'],
            accountId: req.args['accountId'],
            spender: SPENDER_A,
            gas: { chainId: CHAIN_A, assetId: GAS_A.assetId, units: '2000000000000000000' },
            tokens: [
              { balance: { chainId: CHAIN_A, assetId: ASSET_USD_A, units: '50000000' }, allowance: '10000000' },
            ],
            revision: '1',
          })
        case 'get_private_balances':
          return ok({
            scope: req.args['scope'],
            eligibilityStatus: 'ready',
            assets: [
              {
                assetId: ASSET_USD_A,
                spendable: '10000000',
                incoming: '0',
                pendingDeposit: '0',
                reserved: '0',
                ineligible: '0',
                eligibility: [],
              },
            ],
            revision: '1',
          })
        case 'get_sync_status':
          return ok({
            scope: req.args['scope'],
            origin: '0',
            current: '5000',
            target: '5000',
            stage: 'ready',
            eligibilityStage: 'ready',
            supportedActions: [],
            updatedAt: '2026-12-13T10:00:00Z',
            canRetry: false,
            revision: '1',
          })
        case 'get_artifact_status':
          return ok({
            resourceRef: req.args['resourceRef'],
            stage: 'verified',
            canRetry: false,
            revision: '1',
          })
        case 'list_contacts':
          return ok({ items: [...contacts.values()] })
        case 'create_contact': {
          const input = req.args['contact'] as {
            label: string
            destinations: { kind: string; applicability?: string; value: string }[]
          }
          if (
            input.destinations.some(
              d =>
                d.value.includes('malformed') ||
                d.value.includes('wrong-chain') ||
                (d.kind === 'public' && !d.value.startsWith('0x')),
            )
          ) {
            return fail('invalid', 'checkInput', 'never')
          }
          const contactId = `contact-a-${nextContactNum++}`
          const record = {
            contactId,
            label: input.label,
            destinations: input.destinations,
            revision: '1',
          }
          contacts.set(contactId, record)
          return ok(record)
        }
        case 'update_contact': {
          const contactId = req.args['contactId'] as string
          const existing = contacts.get(contactId)!
          const changes = req.args['changes'] as { label: string; destinations: unknown[] }
          const updated = {
            contactId,
            label: changes.label,
            destinations: changes.destinations,
            revision: String(Number(existing.revision) + 1),
          }
          contacts.set(contactId, updated)
          return ok(updated)
        }
        case 'delete_contact': {
          const contactId = req.args['contactId'] as string
          contacts.delete(contactId)
          return ok({ contactId, deleted: true })
        }
        case 'get_settings':
          return ok({
            network: settings.network,
            autoLockSeconds: settings.autoLockSeconds,
            ...(settings.preferredMethod ? { preferredMethod: settings.preferredMethod } : {}),
            revision: settings.revision,
          })
        case 'update_settings': {
          const desired = req.args['changes'] as {
            network: string
            autoLockSeconds: string
            preferredMethod?: 'broadcaster' | 'selfRelay'
          }
          if (rejectSelfRelayPref && desired.preferredMethod === 'selfRelay') {
            return fail('unsupported', 'checkInput', 'never')
          }
          settings = {
            network: desired.network,
            autoLockSeconds: desired.autoLockSeconds,
            preferredMethod: desired.preferredMethod,
            revision: String(Number(settings.revision) + 1),
          }
          return ok({
            network: settings.network,
            autoLockSeconds: settings.autoLockSeconds,
            ...(settings.preferredMethod ? { preferredMethod: settings.preferredMethod } : {}),
            revision: settings.revision,
          })
        }
        default:
          throw new Error(`Unexpected Profile A lifecycle command: ${req.command}`)
      }
    })

    await expect(page.locator('[data-bootstrap-phase="ready"]')).toBeVisible()
    await assertZeroDemoOrSecretControls(page)

    // Protected create (interrupted -> resume via interactionRef)
    await page.getByRole('button', { name: 'Create wallet with service' }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByText(/protected interaction interrupted/i)).toBeVisible()
    await page.getByRole('button', { name: 'Resume protected interaction' }).click()
    await expect(page.getByRole('heading', { name: 'Active wallet: wallet-a-created' })).toBeVisible()

    // Receive universal + restricted addresses & copy
    await expect(page.getByText('0zk1ProfileACreatedUniv', { exact: true })).toBeVisible()
    await expect(page.getByText('0zk1ProfileACreatedRestr', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Copy universal private address' }).click()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('0zk1ProfileACreatedUniv')

    // Public account selection
    const accountRegion = page.getByRole('region', { name: 'Public funding account' })
    await expect(accountRegion.getByText('acct-a-1', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Change public account' }).click()
    await expect(accountRegion.getByText('acct-a-2', { exact: true })).toBeVisible()

    // Lock and protected unlock
    await page.getByRole('button', { name: 'Lock wallet' }).click()
    await expect(page.getByText('0zk1ProfileACreatedUniv', { exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Unlock wallet with service' }).click()
    await expect(page.getByText('0zk1ProfileACreatedUniv', { exact: true })).toBeVisible()

    // Keyboard Contacts CRUD
    await page.getByRole('button', { name: 'Contacts', exact: true }).focus()
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: /create contact/i }).focus()
    await page.keyboard.press('Enter')
    const createDialog = page.getByRole('dialog', { name: /create contact/i })
    await createDialog.getByLabel(/contact label/i).fill('Alice Profile A')
    // Malformed public address and wrong-chain restricted address are rejected by the service
    await createDialog.getByLabel(/^public address/i).fill('0xmalformed-public')
    await createDialog.getByRole('button', { name: /save contact/i }).click()
    await expect(createDialog.getByRole('alert')).toBeVisible()
    await expect(page.getByText('Alice Profile A', { exact: true })).toHaveCount(0)
    await createDialog.getByLabel(/^public address/i).fill('0xAlicePublicA')
    await createDialog.getByLabel(/private restricted address/i).fill('0zk1wrong-chain-restricted')
    await createDialog.getByRole('button', { name: /save contact/i }).click()
    await expect(createDialog.getByRole('alert')).toBeVisible()
    await expect(page.getByText('Alice Profile A', { exact: true })).toHaveCount(0)
    expect(calls.filter(c => c.command === 'create_contact').length).toBeGreaterThanOrEqual(2)
    await createDialog.getByLabel(/private universal address/i).fill('0zk1AliceUniversalA')
    await createDialog.getByLabel(/private restricted address/i).fill('0zk1AliceRestrictedA')
    await createDialog.getByRole('button', { name: /save contact/i }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByText('Alice Profile A', { exact: true })).toBeVisible()

    await page.getByRole('button', { name: /edit alice profile a/i }).focus()
    await page.keyboard.press('Enter')
    const editDialog = page.getByRole('dialog', { name: /edit contact/i })
    await editDialog.getByLabel(/contact label/i).fill('Alice Updated A')
    await editDialog.getByRole('button', { name: /save contact/i }).click()
    await expect(page.getByText('Alice Updated A', { exact: true })).toBeVisible()

    // Keyboard delete confirmation completes contact CRUD
    await page.getByRole('button', { name: /delete alice updated a/i }).focus()
    await page.keyboard.press('Enter')
    const deleteDialog = page.getByRole('dialog', { name: /delete contact/i })
    await deleteDialog.getByRole('button', { name: /confirm delete/i }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByText('Alice Updated A', { exact: true })).toHaveCount(0)

    // Activity opens for the Profile A wallet
    await page.getByRole('button', { name: 'Activity', exact: true }).click()
    await expect(page.getByTestId('wallet-activity')).toBeVisible()
    await expect.poll(() => calls.some(c => c.command === 'list_operations')).toBe(true)

    // Preferences save + explicit rejection preserving confirmed settings
    await page.getByRole('button', { name: 'Preferences', exact: true }).click()
    const prefs = page.getByRole('region', { name: /wallet preferences/i })
    await prefs.getByLabel(/automatic lock/i).fill('45')
    await prefs.getByLabel(/preferred submission/i).selectOption('selfRelay')
    await prefs.getByRole('button', { name: /save preferences/i }).click()
    await expect(prefs).toContainText(/preferences saved/i)

    rejectSelfRelayPref = true
    await prefs.getByRole('button', { name: /save preferences/i }).click()
    await expect(prefs).toContainText(/rejected|unsupported|unavailable/i)

    // Protected restore full wallet
    await page.getByRole('button', { name: 'Overview', exact: true }).click()
    await page.getByLabel('Restore wallet type').selectOption('full')
    await page.getByRole('button', { name: 'Restore wallet with service' }).click()
    await expect(page.getByRole('heading', { name: 'Active wallet: wallet-a-restored' })).toBeVisible()

    expect(calls.some(c => c.command === 'create_wallet')).toBe(true)
    expect(calls.some(c => c.command === 'import_wallet')).toBe(true)
    expect(calls.some(c => c.command === 'select_public_account')).toBe(true)
    expect(calls.some(c => c.command === 'create_contact')).toBe(true)
    expect(calls.some(c => c.command === 'update_contact')).toBe(true)
    expect(calls.some(c => c.command === 'delete_contact')).toBe(true)
    expect(calls.some(c => c.command === 'update_settings')).toBe(true)
    await assertZeroDemoOrSecretControls(page)
  })

  test('[profile-a][shield-self-and-third-party] Shield preparation, sufficient & insufficient allowance, self vs third-party attribution', async ({
    context,
  }) => {
    const walletId = 'wallet-a-shield'
    const accountId = 'acct-a-shield'
    const selfPriv = '0zk1ProfileASelfRecipient'
    const thirdPartyPriv = '0zk1ProfileAThirdParty'
    let prepState: 'required' | 'ready' = 'required'
    let prepAttempts = 0
    let allowance = '10000000'
    let publicRev = 1
    let selfPendingDeposit = '0'
    let privateRev = 1
    let opCounter = 1
    let currentOp: Record<string, unknown> | null = null
    const txs = new Map<string, Record<string, unknown>>()
    const contactList = [
      {
        contactId: 'c-ext-1',
        label: 'External Recipient',
        destinations: [{ kind: 'private', applicability: 'universal', value: thirdPartyPriv }],
        revision: '1',
      },
    ]

    const { page, calls } = await openNativeServicePage(context, async (req: NativeTestRequest) => {
      switch (req.command) {
        case 'get_app_health':
          return ok({ status: 'ready' })
        case 'get_capabilities':
          return ok(profileACapabilities())
        case 'list_wallets':
          return ok({ items: [{ walletId, locked: false, revision: '1' }] })
        case 'get_wallet':
          return ok({
            kind: 'unlocked',
            walletId,
            walletType: 'full',
            allowed: FULL_ACTIONS,
            addresses: [{ kind: 'private', applicability: 'universal', value: selfPriv }],
            accountId,
            revision: '1',
          })
        case 'list_networks':
          return ok({ items: [{ chainId: CHAIN_A, label: 'Profile A Network' }] })
        case 'get_network_status':
          return ok(profileANetworkStatus())
        case 'list_assets':
          return ok({ items: profileAAssets() })
        case 'list_pending_requests':
          return ok({ items: [] })
        case 'get_public_account':
          return ok({
            kind: 'linked',
            accountId,
            address: { kind: 'public', chainId: CHAIN_A, value: '0xPublicShieldA' },
            signerAvailable: true,
            shieldPreparation: prepState,
          })
        case 'get_public_balances':
          return ok({
            scope: { walletId, chainId: CHAIN_A },
            accountId,
            spender: SPENDER_A,
            gas: { chainId: CHAIN_A, assetId: GAS_A.assetId, units: '1000000000000000000' },
            tokens: [
              { balance: { chainId: CHAIN_A, assetId: ASSET_USD_A, units: '50000000' }, allowance },
            ],
            revision: String(publicRev),
          })
        case 'get_private_balances':
          return ok({
            scope: { walletId, chainId: CHAIN_A },
            eligibilityStatus: 'ready',
            assets: [
              {
                assetId: ASSET_USD_A,
                spendable: '6000000',
                incoming: '0',
                pendingDeposit: selfPendingDeposit,
                reserved: '0',
                ineligible: '0',
                eligibility: [],
              },
            ],
            revision: String(privateRev),
          })
        case 'get_sync_status':
          return ok({
            scope: { walletId, chainId: CHAIN_A },
            origin: '0',
            current: '5000',
            target: '5000',
            stage: 'ready',
            eligibilityStage: 'ready',
            supportedActions: [],
            updatedAt: '2026-12-13T10:00:00Z',
            canRetry: false,
            revision: '1',
          })
        case 'get_artifact_status':
          return ok({ resourceRef: req.args['resourceRef'], stage: 'verified', canRetry: false, revision: '1' })
        case 'list_contacts':
          return ok({ items: contactList })
        case 'prepare_shield': {
          prepAttempts += 1
          if (prepAttempts === 1) {
            return ok({
              scope: { walletId, chainId: CHAIN_A },
              accountId,
              purpose: 'shieldPreparation',
              status: 'interrupted',
              interactionRef: 'iref-prep-a',
              revision: '1',
            })
          }
          prepState = 'ready'
          return ok({
            scope: { walletId, chainId: CHAIN_A },
            accountId,
            purpose: 'shieldPreparation',
            status: 'ready',
            interactionRef: 'iref-prep-a',
            revision: '2',
          })
        }
        case 'estimate_operation': {
          const intent = req.args['intent'] as {
            units: string
            destination: { value: string }
          }
          const unitsBig = BigInt(intent.units)
          const needsApproval = unitsBig > BigInt(allowance)
          const protocolFee = 12500n
          const netUnits = (unitsBig - protocolFee).toString()
          const beneficiary = intent.destination.value === selfPriv ? 'self' : 'external'
          return ok({
            quoteId: `q-shield-${opCounter}`,
            deploymentId: DEPLOY_A,
            intent,
            amountMode: 'fundingTotal',
            beneficiary,
            gasTerms: {
              accountId,
              estimatedGas: { chainId: CHAIN_A, assetId: GAS_A.assetId, units: '200000000000000' },
              maxGasCeiling: { chainId: CHAIN_A, assetId: GAS_A.assetId, units: '320000000000000' },
              ...(needsApproval
                ? {
                    approvalEstimatedGas: {
                      chainId: CHAIN_A,
                      assetId: GAS_A.assetId,
                      units: '50000000000000',
                    },
                    approvalMaxGasCeiling: {
                      chainId: CHAIN_A,
                      assetId: GAS_A.assetId,
                      units: '80000000000000',
                    },
                  }
                : {}),
            },
            expiresAt: '2099-01-01T00:00:00Z',
            fees: [
              {
                category: 'protocol',
                value: { chainId: CHAIN_A, assetId: ASSET_USD_A, units: protocolFee.toString() },
                payer: { kind: 'publicAccount', accountId },
                treatment: 'included',
              },
              {
                category: 'gas',
                value: { chainId: CHAIN_A, assetId: GAS_A.assetId, units: '200000000000000' },
                maxValue: { chainId: CHAIN_A, assetId: GAS_A.assetId, units: '320000000000000' },
                payer: { kind: 'publicAccount', accountId },
                treatment: 'additional',
              },
              ...(needsApproval
                ? [
                    {
                      category: 'approval',
                      value: { chainId: CHAIN_A, assetId: GAS_A.assetId, units: '50000000000000' },
                      maxValue: { chainId: CHAIN_A, assetId: GAS_A.assetId, units: '80000000000000' },
                      payer: { kind: 'publicAccount', accountId },
                      treatment: 'additional',
                    },
                  ]
                : []),
            ],
            debits: [
              {
                source: { kind: 'publicAccount', accountId },
                value: { chainId: CHAIN_A, assetId: ASSET_USD_A, units: intent.units },
              },
              {
                source: { kind: 'publicAccount', accountId },
                value: { chainId: CHAIN_A, assetId: GAS_A.assetId, units: '200000000000000' },
                maxValue: { chainId: CHAIN_A, assetId: GAS_A.assetId, units: '320000000000000' },
              },
            ],
            net: { chainId: CHAIN_A, assetId: ASSET_USD_A, units: netUnits },
            ...(needsApproval
              ? {
                  approval: {
                    accountId,
                    spender: SPENDER_A,
                    assetId: ASSET_USD_A,
                    units: intent.units,
                  },
                }
              : {}),
            resources: [],
          })
        }
        case 'create_operation': {
          const quote = req.args['confirmedQuote'] as Record<string, unknown>
          const needsApproval = 'approval' in quote && quote['approval'] !== undefined
          const operationId = `op-shield-${opCounter++}`
          currentOp = {
            operationId,
            quote,
            state: needsApproval ? 'approvalRequired' : 'created',
            allowedNext: needsApproval
              ? ['approve', 'cancel', 'refresh']
              : ['authorize', 'cancel', 'refresh'],
            authorization: {
              privateSpend: 'notRequired',
              publicSign: 'none',
              ...(!needsApproval ? { nextPurpose: 'publicSign' } : {}),
            },
            reserved: [],
            transactionIds: [],
            updatedAt: '2026-12-13T10:01:00Z',
            revision: '1',
          }
          return ok(currentOp)
        }
        case 'approve_operation_token': {
          const txId = `tx-appr-${opCounter}`
          const opId = currentOp!['operationId'] as string
          const quote = currentOp!['quote'] as { approval: { units: string } }
          txs.set(txId, {
            transactionId: txId,
            operationId: opId,
            scope: { walletId, chainId: CHAIN_A },
            role: 'approval',
            source: 'local',
            value: { chainId: CHAIN_A, assetId: ASSET_USD_A, units: quote.approval.units },
            state: 'confirmed',
            revision: '1',
          })
          allowance = quote.approval.units
          publicRev += 1
          currentOp = {
            ...currentOp!,
            state: 'awaitingAuthorization',
            allowedNext: ['authorize', 'cancel', 'refresh'],
            authorization: {
              privateSpend: 'notRequired',
              publicSign: 'none',
              nextPurpose: 'publicSign',
            },
            transactionIds: [txId],
            revision: '2',
          }
          return ok(currentOp)
        }
        case 'authorize_operation': {
          currentOp = {
            ...currentOp!,
            state: 'ready',
            allowedNext: ['submit', 'cancel', 'refresh'],
            authorization: { privateSpend: 'notRequired', publicSign: 'granted' },
            revision: String(Number(currentOp!['revision'] as string) + 1),
          }
          return ok(currentOp)
        }
        case 'submit_operation': {
          const opId = currentOp!['operationId'] as string
          const quote = currentOp!['quote'] as { beneficiary: 'self' | 'external'; net: { units: string } }
          const txId = `tx-dep-${opCounter}`
          txs.set(txId, {
            transactionId: txId,
            operationId: opId,
            attributionId: `attr-${opId}`,
            scope: { walletId, chainId: CHAIN_A },
            role: 'deposit',
            source: 'local',
            value: { chainId: CHAIN_A, assetId: ASSET_USD_A, units: quote.net.units },
            state: 'pending',
            revision: '1',
          })
          if (quote.beneficiary === 'self') {
            selfPendingDeposit = (BigInt(selfPendingDeposit) + BigInt(quote.net.units)).toString()
            privateRev += 1
          }
          const existingIds = (currentOp!['transactionIds'] as string[]) ?? []
          currentOp = {
            ...currentOp!,
            state: 'pending',
            allowedNext: ['refresh'],
            transactionIds: [...existingIds, txId],
            revision: String(Number(currentOp!['revision'] as string) + 1),
          }
          return ok(currentOp)
        }
        case 'get_operation':
          return ok(currentOp)
        case 'get_transaction':
          return ok(txs.get(req.args['transactionId'] as string))
        default:
          throw new Error(`Unexpected Profile A shield command: ${req.command}`)
      }
    })

    await expect(page.locator('[data-bootstrap-phase="ready"]')).toBeVisible()
    await page.getByRole('button', { name: new RegExp(walletId) }).click()
    await page.getByRole('button', { name: 'Payments', exact: true }).click()

    const flow = page.getByRole('region', { name: /shield public tokens/i })
    const prepPanel = flow.getByTestId('shield-preparation-panel')
    await expect(prepPanel).toBeVisible()
    await prepPanel.getByRole('button', { name: /refuse preparation/i }).click()
    expect(calls.some(c => c.command === 'estimate_operation')).toBe(false)

    await prepPanel.getByRole('button', { name: /prepare account for shield/i }).click()
    await expect(prepPanel).toContainText(/interrupted/i)
    await prepPanel.getByRole('button', { name: /resume shield preparation/i }).click()
    await expect(prepPanel).toHaveCount(0)

    // 1) Self Shield with sufficient allowance (5 AUSD <= 10 AUSD)
    await flow.getByLabel('Amount', { exact: true }).fill('5')
    await flow.getByRole('button', { name: /continue to review/i }).click()
    await flow.getByRole('button', { name: /request estimate/i }).click()
    const review = flow.getByRole('region', { name: /payment review/i })
    await expect(review.getByTestId('payment-beneficiary')).toContainText(/self/i)
    await expect(review.getByTestId('payment-debits')).toContainText('5 AUSD')
    await expect(review.getByTestId('payment-fee-0')).toContainText('0.0125 AUSD')
    await expect(review.getByTestId('payment-net')).toContainText('4.9875 AUSD')
    await expect(review.getByTestId('payment-gas-terms')).toContainText('0.0002 AETH')
    await expect(review.getByTestId('payment-gas-terms')).toContainText('0.00032 AETH')
    await expect(review.getByTestId('payment-approval')).toContainText(/no separate token approval/i)
    await review.getByLabel(/i consent to this exact quote/i).check()
    await flow.getByRole('button', { name: /confirm and create operation/i }).click()
    const execution = flow.getByRole('region', { name: /operation execution/i })
    await execution.getByRole('button', { name: /authorize public signing with service/i }).click()
    await execution.getByRole('button', { name: /submit operation/i }).click()
    await expect(flow.getByTestId('operation-state')).toHaveText('pending')
    await expect(flow.getByTestId('approval-transaction-count')).toHaveText('0')
    await expect(flow.getByTestId('deposit-transaction-count')).toHaveText('1')

    // 2) Self Shield with insufficient allowance (15 AUSD > 10 AUSD) -> separate approval + deposit
    await page.getByRole('button', { name: 'Overview', exact: true }).click()
    await page.getByRole('button', { name: 'Payments', exact: true }).click()
    await flow.getByLabel('Amount', { exact: true }).fill('15')
    await flow.getByRole('button', { name: /continue to review/i }).click()
    await flow.getByRole('button', { name: /request estimate/i }).click()
    await expect(review.getByTestId('payment-approval')).toContainText('0xSpenderProfileA')
    await expect(review.getByTestId('payment-gas-terms')).toContainText('0.00005 AETH')
    await expect(review.getByTestId('payment-gas-terms')).toContainText('0.00008 AETH')
    await expect(review.getByTestId('payment-net')).toContainText('14.9875 AUSD')
    await review.getByLabel(/i consent to this exact quote/i).check()
    await flow.getByRole('button', { name: /confirm and create operation/i }).click()
    await expect(flow.getByTestId('operation-state')).toHaveText('approvalRequired')
    const approval = flow.getByRole('region', { name: /token approval consent/i })
    await approval.getByLabel(/i consent to this exact token approval/i).check()
    await approval.getByRole('button', { name: /approve exact amount/i }).click()
    await expect(flow.getByTestId('operation-state')).toHaveText('awaitingAuthorization')
    await execution.getByRole('button', { name: /authorize public signing with service/i }).click()
    await execution.getByRole('button', { name: /submit operation/i }).click()
    await expect(flow.getByTestId('approval-transaction-count')).toHaveText('1')
    await expect(flow.getByTestId('deposit-transaction-count')).toHaveText('1')

    // 3) Third-party Shield via ContactPicker -> never credits payer private balance
    const pendingBeforeThirdParty = selfPendingDeposit
    await page.getByRole('button', { name: 'Overview', exact: true }).click()
    await page.getByRole('button', { name: 'Payments', exact: true }).click()
    await flow.getByLabel(/saved contact/i).selectOption({ label: 'External Recipient' })
    await flow.getByLabel(/contact destination/i).selectOption({ index: 1 })
    await flow.getByLabel('Amount', { exact: true }).fill('4')
    await flow.getByRole('button', { name: /continue to review/i }).click()
    await flow.getByRole('button', { name: /request estimate/i }).click()
    await expect(review.getByTestId('payment-beneficiary')).toContainText(/external/i)
    await review.getByLabel(/i consent to this exact quote/i).check()
    await flow.getByRole('button', { name: /confirm and create operation/i }).click()
    await execution.getByRole('button', { name: /authorize public signing with service/i }).click()
    await execution.getByRole('button', { name: /submit operation/i }).click()
    await expect(flow.getByTestId('external-shield-status')).toContainText(/external private recipient/i)
    await expect(flow.getByTestId('pending-deposit-availability')).toHaveCount(0)
    expect(selfPendingDeposit).toBe(pendingBeforeThirdParty)

    await assertZeroDemoOrSecretControls(page)
  })

  test('[profile-a][private-spend-both-methods-full-input] transfer & unshield, both methods, 10-unit input hold paying 3, real Channel progress & Escape dismissal', async ({
    context,
  }) => {
    const walletId = 'wallet-a-spend'
    const accountId = 'acct-a-spend'
    let spendableUsd = '10000000'
    let reservedUsd = '0'
    let privateRev = 1
    let proofCompleted = false
    let denyFirstPrivateSpendAuth = true
    let sameAssetFeeUnits = '0'
    let opSeq = 1
    const operations = new Map<string, Record<string, unknown>>()
    const txs = new Map<string, Record<string, unknown>>()

    const { page, calls } = await openNativeServicePage(context, async (req: NativeTestRequest) => {
      switch (req.command) {
        case 'get_app_health':
          return ok({ status: 'ready' })
        case 'get_capabilities':
          return ok(profileACapabilities())
        case 'list_wallets':
          return ok({ items: [{ walletId, locked: false, revision: '1' }] })
        case 'get_wallet':
          return ok({
            kind: 'unlocked',
            walletId,
            walletType: 'full',
            allowed: FULL_ACTIONS,
            addresses: [{ kind: 'private', applicability: 'universal', value: '0zk1SpendSelfA' }],
            accountId,
            revision: '1',
          })
        case 'list_networks':
          return ok({ items: [{ chainId: CHAIN_A, label: 'Profile A Network' }] })
        case 'get_network_status':
          return ok(profileANetworkStatus())
        case 'list_assets':
          return ok({ items: profileAAssets() })
        case 'list_pending_requests':
          return ok({ items: [] })
        case 'list_contacts':
          return ok({ items: [] })
        case 'get_settings':
          return ok({ network: CHAIN_A, autoLockSeconds: '300', preferredMethod: 'broadcaster', revision: '1' })
        case 'get_public_account':
          return ok({
            kind: 'linked',
            accountId,
            address: { kind: 'public', chainId: CHAIN_A, value: '0xPublicSpendA' },
            signerAvailable: true,
            shieldPreparation: 'notRequired',
          })
        case 'get_public_balances': {
          const requestedSpender = req.args['spender']
          return ok(
            requestedSpender
              ? {
                  scope: { walletId, chainId: CHAIN_A },
                  accountId,
                  spender: requestedSpender,
                  gas: { chainId: CHAIN_A, assetId: GAS_A.assetId, units: '1000000000000000000' },
                  tokens: [
                    { balance: { chainId: CHAIN_A, assetId: ASSET_USD_A, units: '0' }, allowance: '0' },
                  ],
                  revision: '1',
                }
              : {
                  scope: { walletId, chainId: CHAIN_A },
                  accountId,
                  gas: { chainId: CHAIN_A, assetId: GAS_A.assetId, units: '1000000000000000000' },
                  tokens: [
                    { balance: { chainId: CHAIN_A, assetId: ASSET_USD_A, units: '0' } },
                  ],
                  revision: '1',
                },
          )
        }
        case 'get_private_balances':
          return ok({
            scope: { walletId, chainId: CHAIN_A },
            eligibilityStatus: 'ready',
            assets: [
              {
                assetId: ASSET_USD_A,
                spendable: spendableUsd,
                incoming: '0',
                pendingDeposit: '0',
                reserved: reservedUsd,
                ineligible: '0',
                eligibility: [],
              },
            ],
            revision: String(privateRev),
          })
        case 'get_sync_status':
          return ok({
            scope: { walletId, chainId: CHAIN_A },
            origin: '0',
            current: '5000',
            target: '5000',
            stage: 'ready',
            eligibilityStage: 'ready',
            supportedActions: [],
            updatedAt: '2026-12-13T10:00:00Z',
            canRetry: false,
            revision: '1',
          })
        case 'get_artifact_status':
          return ok({ resourceRef: req.args['resourceRef'], stage: 'verified', canRetry: false, revision: '1' })
        case 'estimate_operation': {
          const intent = req.args['intent'] as {
            kind: 'transfer' | 'unshield'
            units: string
            method: 'broadcaster' | 'selfRelay'
            senderVisibility?: 'hidden' | 'disclosed'
          }
          if (reservedUsd !== '0') {
            return fail('insufficient', 'checkInput', 'readAgain')
          }
          const isSelfRelay = intent.method === 'selfRelay'
          const broadcasterFeeBig = !isSelfRelay ? BigInt(sameAssetFeeUnits) : 0n
          const totalPrivateDebit = (BigInt(intent.units) + broadcasterFeeBig).toString()
          return ok({
            quoteId: `q-spend-${opSeq}`,
            deploymentId: DEPLOY_A,
            intent,
            amountMode: 'recipientNet',
            ...(intent.senderVisibility ? { senderVisibility: intent.senderVisibility } : {}),
            ...(isSelfRelay
              ? {
                  gasTerms: {
                    accountId,
                    estimatedGas: { chainId: CHAIN_A, assetId: GAS_A.assetId, units: '250000000000000' },
                    maxGasCeiling: { chainId: CHAIN_A, assetId: GAS_A.assetId, units: '400000000000000' },
                  },
                }
              : {
                  broadcaster: {
                    broadcasterId: 'bc-profile-a-1',
                    feeRecipient: { kind: 'private', applicability: 'universal', value: '0zk1BcFeeA' },
                    feeAssetId: ASSET_USD_A,
                  },
                }),
            expiresAt: '2099-01-01T00:00:00Z',
            fees: isSelfRelay
              ? [
                  {
                    category: 'gas',
                    value: { chainId: CHAIN_A, assetId: GAS_A.assetId, units: '250000000000000' },
                    maxValue: { chainId: CHAIN_A, assetId: GAS_A.assetId, units: '400000000000000' },
                    payer: { kind: 'publicAccount', accountId },
                    treatment: 'additional',
                  },
                ]
              : broadcasterFeeBig > 0n
                ? [
                    {
                      category: 'submission',
                      value: { chainId: CHAIN_A, assetId: ASSET_USD_A, units: broadcasterFeeBig.toString() },
                      payer: { kind: 'privateBalance' },
                      treatment: 'additional',
                      recipient: { kind: 'private', applicability: 'universal', value: '0zk1BcFeeA' },
                    },
                  ]
                : [],
            debits: [
              {
                source: { kind: 'privateBalance' },
                value: { chainId: CHAIN_A, assetId: ASSET_USD_A, units: totalPrivateDebit },
              },
              ...(isSelfRelay
                ? [
                    {
                      source: { kind: 'publicAccount', accountId },
                      value: { chainId: CHAIN_A, assetId: GAS_A.assetId, units: '250000000000000' },
                      maxValue: { chainId: CHAIN_A, assetId: GAS_A.assetId, units: '400000000000000' },
                    },
                  ]
                : []),
            ],
            estimatedHolds: [{ chainId: CHAIN_A, assetId: ASSET_USD_A, units: '10000000' }],
            expectedChange: [
              {
                chainId: CHAIN_A,
                assetId: ASSET_USD_A,
                units: (10000000n - BigInt(totalPrivateDebit)).toString(),
              },
            ],
            net: { chainId: CHAIN_A, assetId: ASSET_USD_A, units: intent.units },
            resources: [
              { scope: { walletId, chainId: CHAIN_A }, resourceId: 'circuit-a', version: '1.0.0' },
            ],
          })
        }
        case 'create_operation': {
          const quote = req.args['confirmedQuote'] as Record<string, unknown>
          const opId = `op-spend-${opSeq++}`
          const op = {
            operationId: opId,
            quote,
            state: 'created',
            allowedNext: ['authorize', 'cancel', 'refresh'],
            authorization: {
              privateSpend: 'none',
              publicSign: (quote['intent'] as { method: string }).method === 'selfRelay' ? 'none' : 'notRequired',
              nextPurpose: 'privateSpend',
            },
            reserved: [],
            transactionIds: [],
            updatedAt: '2026-12-13T10:02:00Z',
            revision: '1',
          }
          operations.set(opId, op)
          return ok(op)
        }
        case 'authorize_operation': {
          const opId = req.args['operationId'] as string
          const interaction = req.args['authorizationInteraction'] as { purpose: 'privateSpend' | 'publicSign' }
          const op = operations.get(opId)!
          if (interaction.purpose === 'privateSpend') {
            if (denyFirstPrivateSpendAuth) {
              denyFirstPrivateSpendAuth = false
              return fail('declined', 'review', 'never')
            }
            const updated = {
              ...op,
              state: 'created',
              allowedNext: ['prove', 'cancel', 'refresh'],
              authorization: {
                ...(op['authorization'] as Record<string, unknown>),
                privateSpend: 'granted',
              },
              revision: String(Number(op['revision'] as string) + 1),
            }
            delete (updated.authorization as Record<string, unknown>)['nextPurpose']
            operations.set(opId, updated)
            return ok(updated)
          }
          const updated = {
            ...op,
            state: 'ready',
            allowedNext: ['submit', 'cancel', 'refresh'],
            authorization: { privateSpend: 'granted', publicSign: 'granted' },
            revision: String(Number(op['revision'] as string) + 1),
          }
          operations.set(opId, updated)
          return ok(updated)
        }
        case 'start_proving': {
          const opId = req.args['operationId'] as string
          const op = operations.get(opId)!
          spendableUsd = '0'
          reservedUsd = '10000000'
          privateRev += 1
          proofCompleted = false
          const provingOp = {
            ...op,
            state: 'proving',
            allowedNext: ['cancel', 'refresh'],
            reserved: [{ chainId: CHAIN_A, assetId: ASSET_USD_A, units: '10000000' }],
            expectedChange: [{ chainId: CHAIN_A, assetId: ASSET_USD_A, units: '7000000' }],
            progress: { stage: 'proving', sequence: '1', percent: 35 },
            revision: String(Number(op['revision'] as string) + 1),
          }
          operations.set(opId, provingOp)
          return ok(provingOp, [
            { kind: 'progress', version: VERSION, progress: { stage: 'proving', sequence: '1', percent: 35 } },
            { kind: 'progress', version: VERSION, progress: { stage: 'verifying', sequence: '2' } },
          ])
        }
        case 'get_operation': {
          const opId = req.args['operationId'] as string
          const op = operations.get(opId)!
          if (op['state'] === 'proving' && proofCompleted) {
            const method = ((op['quote'] as { intent: { method: string } }).intent).method
            const nextOp =
              method === 'selfRelay'
                ? {
                    ...op,
                    state: 'awaitingAuthorization',
                    allowedNext: ['authorize', 'cancel', 'refresh'],
                    authorization: {
                      privateSpend: 'granted',
                      publicSign: 'none',
                      nextPurpose: 'publicSign',
                    },
                    revision: String(Number(op['revision'] as string) + 1),
                  }
                : {
                    ...op,
                    state: 'ready',
                    allowedNext: ['submit', 'cancel', 'refresh'],
                    revision: String(Number(op['revision'] as string) + 1),
                  }
            delete (nextOp as Record<string, unknown>)['progress']
            operations.set(opId, nextOp)
            return ok(nextOp)
          }
          return ok(op)
        }
        case 'submit_operation': {
          const opId = req.args['operationId'] as string
          const op = operations.get(opId)!
          const intent = (op['quote'] as { intent: { kind: 'transfer' | 'unshield'; units: string } }).intent
          const txId = `tx-${opId}`
          txs.set(txId, {
            transactionId: txId,
            operationId: opId,
            scope: { walletId, chainId: CHAIN_A },
            role: intent.kind,
            source: 'local',
            value: { chainId: CHAIN_A, assetId: ASSET_USD_A, units: intent.units },
            change: { chainId: CHAIN_A, assetId: ASSET_USD_A, units: '7000000' },
            state: 'pending',
            revision: '1',
          })
          const submitted = {
            ...op,
            state: 'pending',
            allowedNext: ['refresh'],
            transactionIds: [txId],
            revision: String(Number(op['revision'] as string) + 1),
          }
          operations.set(opId, submitted)
          return ok(submitted)
        }
        case 'get_transaction':
          return ok(txs.get(req.args['transactionId'] as string))
        case 'list_operations':
          return ok({ kind: 'page', page: { items: [...operations.values()] } })
        case 'list_transactions':
          return ok({ items: [...txs.values()] })
        default:
          throw new Error(`Unexpected Profile A spend command: ${req.command}`)
      }
    })

    await expect(page.locator('[data-bootstrap-phase="ready"]')).toBeVisible()
    await page.getByRole('button', { name: new RegExp(walletId) }).click()

    // 1) Private transfer via Broadcaster: 10-unit single input paying 3 with 0 fee -> holds 10, expected change 7 unavailable
    await page.getByRole('button', { name: 'Payments', exact: true }).click()
    await page.getByRole('button', { name: 'Private transfer', exact: true }).click()
    const transferFlow = page.getByRole('region', { name: /send private transfer/i })
    const transferForm = transferFlow.getByRole('region', { name: /private transfer details/i })
    await transferForm.getByLabel('Asset', { exact: true }).selectOption(ASSET_USD_A)
    await transferForm.getByLabel('Amount', { exact: true }).fill('3')
    await transferForm.getByLabel(/private destination address/i).fill('0zk1UniversalProfileARecipient')
    await transferForm.getByLabel('Submission method', { exact: true }).selectOption('broadcaster')
    await transferForm.getByRole('button', { name: /continue to review/i }).click()
    await transferFlow.getByRole('button', { name: /request estimate/i }).click()

    const review = transferFlow.getByRole('region', { name: /payment review/i })
    await expect(review.getByTestId('payment-net')).toContainText('3 AUSD')
    await expect(review.getByTestId('payment-privacy-risk')).toContainText(/does not guarantee anonymity/i)
    await review.getByLabel(/i consent to this exact quote/i).check()
    await transferFlow.getByRole('button', { name: /confirm and create operation/i }).click()

    const execution = transferFlow.getByRole('region', { name: /operation execution/i })
    await expect(transferFlow.getByRole('button', { name: /start proof generation/i })).toBeDisabled()
    // First privateSpend authorization is declined -> sends ZERO start_proving requests
    await execution.getByRole('button', { name: /authorize private spending with service/i }).click()
    await expect(transferFlow.getByTestId('payment-flow-error')).toBeVisible()
    await expect(transferFlow.getByRole('button', { name: /start proof generation/i })).toBeDisabled()
    expect(calls.some(c => c.command === 'start_proving')).toBe(false)

    // Second privateSpend authorization succeeds -> enables proof generation
    await execution.getByRole('button', { name: /authorize private spending with service/i }).click()
    await transferFlow.getByRole('button', { name: /start proof generation/i }).click()

    // Real Tauri Channel progress delivered + keyboard Escape dismissal without cancelling
    const proof = transferFlow.getByRole('region', { name: /proof progress/i })
    await expect(proof).toContainText(/verifying|proving/i)
    await expect(transferFlow.getByTestId('operation-reserved')).toContainText('10 AUSD')
    await expect(transferFlow.getByTestId('operation-expected-change')).toContainText('7 AUSD')
    await proof.focus()
    await page.keyboard.press('Escape')
    await expect(proof).toHaveCount(0)
    await expect(transferFlow.getByRole('button', { name: /show proof progress/i })).toBeVisible()

    // Reconcile -> ready (Broadcaster requires ZERO publicSign) -> submit
    proofCompleted = true
    await transferFlow.getByRole('button', { name: /reconcile operation/i }).click()
    await expect(transferFlow.getByTestId('operation-state')).toHaveText('ready')
    await execution.getByRole('button', { name: /submit operation/i }).click()
    await expect(transferFlow.getByTestId('operation-state')).toHaveText('pending')
    await expect(transferFlow.getByTestId('transfer-transaction-count')).toHaveText('1')

    // Zero publicSign calls for Broadcaster
    expect(
      calls.filter(
        c =>
          c.command === 'authorize_operation' &&
          (c.request.args['authorizationInteraction'] as { purpose: string }).purpose === 'publicSign',
      ),
    ).toHaveLength(0)

    // Competing payment of 1 AUSD must be blocked because the 10-unit input is held and 7 change is unavailable
    await page.getByRole('button', { name: 'Overview', exact: true }).click()
    await expect(page.getByTestId('spendable-balance')).toHaveText('0 AUSD')
    await expect(page.getByTestId('reserved-balance')).toHaveText('10 AUSD')
    await page.getByRole('button', { name: 'Payments', exact: true }).click()
    await page.getByRole('button', { name: 'Private transfer', exact: true }).click()
    await transferForm.getByLabel('Amount', { exact: true }).fill('1')
    await transferForm.getByLabel(/private destination address/i).fill('0zk1CompetingRecipient')
    await expect(transferForm.getByRole('button', { name: /continue to review/i })).toBeDisabled()

    // 2) Same-asset broadcaster fee review check (2 AUSD net + 0.1 AUSD submission fee = 2.1 AUSD private debit, 7.9 change)
    spendableUsd = '10000000'
    reservedUsd = '0'
    sameAssetFeeUnits = '100000'
    privateRev += 1
    await transferFlow.getByRole('button', { name: /refresh payment prerequisites/i }).click()
    await transferForm.getByLabel('Amount', { exact: true }).fill('2')
    await transferForm.getByLabel(/private destination address/i).fill('0zk1SameAssetFeeRecipient')
    await transferForm.getByLabel('Submission method', { exact: true }).selectOption('broadcaster')
    await transferForm.getByRole('button', { name: /continue to review/i }).click()
    await transferFlow.getByRole('button', { name: /request estimate/i }).click()
    await expect(review.getByTestId('payment-net')).toContainText('2 AUSD')
    await expect(review.getByTestId('payment-fee-0')).toContainText('0.1 AUSD')
    await expect(review.getByTestId('payment-debits')).toContainText('2.1 AUSD')
    await expect(review.getByTestId('payment-holds')).toContainText('7.9 AUSD')
    sameAssetFeeUnits = '0'

    // 3) Public withdrawal via Self-Relay (verify gas estimate, gas ceiling, and post-proof publicSign)
    await page.getByRole('button', { name: 'Public withdrawal', exact: true }).click()
    const unshieldFlow = page.getByRole('region', { name: /withdraw to public address/i })
    const unshieldForm = unshieldFlow.getByRole('region', { name: /public withdrawal details/i })
    await unshieldForm.getByLabel('Asset', { exact: true }).selectOption(ASSET_USD_A)
    await unshieldForm.getByLabel('Amount', { exact: true }).fill('3')
    await unshieldForm.getByLabel(/public destination address/i).fill('0xPublicWithdrawalDestA')
    await unshieldForm.getByLabel('Submission method', { exact: true }).selectOption('selfRelay')
    await unshieldForm.getByRole('button', { name: /continue to review/i }).click()
    await unshieldFlow.getByRole('button', { name: /request estimate/i }).click()
    const unshieldReview = unshieldFlow.getByRole('region', { name: /payment review/i })
    await expect(unshieldReview.getByTestId('payment-privacy-risk')).toContainText(accountId)
    await expect(unshieldReview.getByTestId('payment-gas-terms')).toContainText('0.00025 AETH')
    await expect(unshieldReview.getByTestId('payment-gas-terms')).toContainText('0.0004 AETH')
    await unshieldReview.getByLabel(/i consent to this exact quote/i).check()
    await unshieldFlow.getByRole('button', { name: /confirm and create operation/i }).click()

    const unshieldExec = unshieldFlow.getByRole('region', { name: /operation execution/i })
    await unshieldExec.getByRole('button', { name: /authorize private spending with service/i }).click()
    await unshieldFlow.getByRole('button', { name: /start proof generation/i }).click()
    proofCompleted = true
    await unshieldFlow.getByRole('button', { name: /reconcile operation/i }).click()
    await expect(unshieldFlow.getByTestId('operation-state')).toHaveText('awaitingAuthorization')
    await expect(unshieldExec.getByRole('button', { name: /submit operation/i })).toBeDisabled()
    await unshieldExec.getByRole('button', { name: /authorize public signing with service/i }).click()
    await expect(unshieldFlow.getByTestId('operation-state')).toHaveText('ready')
    await unshieldExec.getByRole('button', { name: /submit operation/i }).click()
    await expect(unshieldFlow.getByTestId('operation-state')).toHaveText('pending')
    await expect(unshieldFlow.getByTestId('unshield-transaction-count')).toHaveText('1')

    await assertZeroDemoOrSecretControls(page)
  })
})

test.describe('Unchanged native production bundle –Profile B, eligibility, cold restart & negative controls [profile-b]', () => {
  const CHAIN_B = '42161'
  const DEPLOY_B = 'railgun-profile-b-v2'
  const GAS_B = { chainId: CHAIN_B, assetId: 'gas-b-arb', symbol: 'ARBG', decimals: '18' }
  const ASSET_USDC_1 = 'asset-b-usdc-native'
  const ASSET_USDC_2 = 'asset-b-usdc-bridged'
  const ASSET_FEE_B = 'asset-b-feeb'

  function profileBCapabilities() {
    return {
      contractVersion: VERSION,
      profile: 'railgun',
      networks: [CHAIN_B],
      actions: [
        'view',
        'receive',
        'transfer',
        'unshield',
        'prove',
        'authorize',
        'submit',
        'cancel',
        'sync',
        'prepare',
        'contacts',
        'settings',
      ],
      methods: ['broadcaster', 'selfRelay'],
      interactions: 'protected',
      publicSigning: 'protected',
      privateSpending: 'protected',
      userPreparation: true,
      shieldPreparation: false,
      createSample: false,
      importSample: false,
      createProtected: false,
      restoreProtected: true,
    }
  }

  function profileBAssets() {
    return [
      {
        chainId: CHAIN_B,
        assetId: ASSET_USDC_1,
        contract: { kind: 'public', chainId: CHAIN_B, value: '0xContractUsdcNativeB1' },
        symbol: 'USDC',
        decimals: '6',
      },
      {
        chainId: CHAIN_B,
        assetId: ASSET_USDC_2,
        contract: { kind: 'public', chainId: CHAIN_B, value: '0xContractUsdcBridgedB2' },
        symbol: 'USDC',
        decimals: '6',
      },
      {
        chainId: CHAIN_B,
        assetId: ASSET_FEE_B,
        contract: { kind: 'public', chainId: CHAIN_B, value: '0xContractFeeTokenB' },
        symbol: 'FEEB',
        decimals: '18',
      },
    ]
  }

  test('[profile-b][changed-config-view-only-broadcaster-fee] equal symbols, view-only signer denial, no-signer broadcaster different-token fee, insufficient fee, changed visibility/broadcaster/expiry', async ({
    context,
  }) => {
    const wallets = new Map<string, FixtureWallet>([
      [
        'wallet-b-full',
        {
          kind: 'unlocked',
          walletId: 'wallet-b-full',
          walletType: 'full',
          allowed: ['view', 'receive', 'transfer', 'unshield', 'prove', 'authorize', 'submit', 'cancel', 'sync', 'prepare'],
          addresses: [{ kind: 'private', applicability: 'universal', value: '0zk1ProfileBFullUniv' }],
          revision: '1',
        },
      ],
    ])
    let feeTokenSpendable = '0'
    let broadcasterRecipient = '0zk1BroadcasterFeeB1'
    let expireNextQuote = false
    let opCounter = 1
    const operations = new Map<string, Record<string, unknown>>()
    const txs = new Map<string, Record<string, unknown>>()

    const { page, calls } = await openNativeServicePage(context, async (req: NativeTestRequest) => {
      switch (req.command) {
        case 'get_app_health':
          return ok({ status: 'ready' })
        case 'get_capabilities':
          return ok(profileBCapabilities())
        case 'list_wallets':
          return ok({ items: [...wallets.values()].map(walletSummary) })
        case 'import_wallet': {
          const viewWallet: FixtureWallet = {
            kind: 'unlocked',
            walletId: 'wallet-b-view',
            walletType: 'viewOnly',
            allowed: ['view', 'receive'],
            addresses: [{ kind: 'private', applicability: 'universal', value: '0zk1ProfileBViewUniv' }],
            accountId: 'acct-b-view-signer',
            revision: '1',
          }
          wallets.set(viewWallet.walletId, viewWallet)
          return ok({ status: 'completed', walletId: viewWallet.walletId, next: 'refresh' })
        }
        case 'get_wallet':
          return ok(walletPayload(wallets.get(req.args['walletId'] as string)!))
        case 'list_networks':
          return ok({ items: [{ chainId: CHAIN_B, label: 'Profile B Rollup' }] })
        case 'get_network_status':
          return ok({
            chainId: CHAIN_B,
            available: true,
            deploymentId: DEPLOY_B,
            protocolVersion: 'railgun-v3-b',
            gasAsset: GAS_B,
            height: '92000',
            proofResources: [{ resourceId: 'circuit-b', version: '2.1.0' }],
            methods: ['broadcaster', 'selfRelay'],
            feeAssets: [ASSET_FEE_B],
            senderVisibility: ['hidden', 'disclosed'],
          })
        case 'list_assets':
          return ok({ items: profileBAssets() })
        case 'list_pending_requests':
          return ok({ items: [] })
        case 'get_public_account': {
          const scope = req.args['scope'] as { walletId: string }
          if (scope.walletId === 'wallet-b-view') {
            return ok({
              kind: 'linked',
              accountId: 'acct-b-view-signer',
              address: { kind: 'public', chainId: CHAIN_B, value: '0xPublicViewSignerB' },
              signerAvailable: true,
              shieldPreparation: 'notRequired',
            })
          }
          return ok({ kind: 'absent' })
        }
        case 'get_public_balances':
          return ok({
            scope: req.args['scope'],
            accountId: req.args['accountId'],
            gas: { chainId: CHAIN_B, assetId: GAS_B.assetId, units: '1500000000000000000' },
            tokens: [
              { balance: { chainId: CHAIN_B, assetId: ASSET_USDC_1, units: '1000000' } },
              { balance: { chainId: CHAIN_B, assetId: ASSET_USDC_2, units: '2000000' } },
            ],
            revision: '1',
          })
        case 'get_private_balances':
          return ok({
            scope: req.args['scope'],
            eligibilityStatus: 'ready',
            assets: [
              {
                assetId: ASSET_USDC_1,
                spendable: '10000000',
                incoming: '0',
                pendingDeposit: '0',
                reserved: '0',
                ineligible: '0',
                eligibility: [],
              },
              {
                assetId: ASSET_USDC_2,
                spendable: '4000000',
                incoming: '0',
                pendingDeposit: '0',
                reserved: '0',
                ineligible: '0',
                eligibility: [],
              },
              {
                assetId: ASSET_FEE_B,
                spendable: feeTokenSpendable,
                incoming: '0',
                pendingDeposit: '0',
                reserved: '0',
                ineligible: '0',
                eligibility: [],
              },
            ],
            revision: feeTokenSpendable === '0' ? '1' : '2',
          })
        case 'get_sync_status':
          return ok({
            scope: req.args['scope'],
            origin: '0',
            current: '92000',
            target: '92000',
            stage: 'ready',
            eligibilityStage: 'ready',
            supportedActions: [],
            updatedAt: '2026-12-13T11:00:00Z',
            canRetry: false,
            revision: '1',
          })
        case 'get_artifact_status':
          return ok({ resourceRef: req.args['resourceRef'], stage: 'verified', canRetry: false, revision: '1' })
        case 'estimate_operation': {
          const intent = req.args['intent'] as {
            assetId: string
            units: string
            feeAssetId?: string
            senderVisibility?: 'hidden' | 'disclosed'
          }
          return ok({
            quoteId: `q-b-${opCounter++}`,
            deploymentId: DEPLOY_B,
            intent,
            amountMode: 'recipientNet',
            ...(intent.senderVisibility ? { senderVisibility: intent.senderVisibility } : {}),
            broadcaster: {
              broadcasterId: 'bc-profile-b-1',
              feeRecipient: { kind: 'private', applicability: 'universal', value: broadcasterRecipient },
              feeAssetId: ASSET_FEE_B,
            },
            expiresAt: expireNextQuote ? '2020-01-01T00:00:00Z' : '2099-01-01T00:00:00Z',
            fees: [
              {
                category: 'submission',
                value: { chainId: CHAIN_B, assetId: ASSET_FEE_B, units: '200000000000000000' },
                payer: { kind: 'privateBalance' },
                treatment: 'additional',
                recipient: { kind: 'private', applicability: 'universal', value: broadcasterRecipient },
              },
            ],
            debits: [
              {
                source: { kind: 'privateBalance' },
                value: { chainId: CHAIN_B, assetId: intent.assetId, units: intent.units },
              },
              {
                source: { kind: 'privateBalance' },
                value: { chainId: CHAIN_B, assetId: ASSET_FEE_B, units: '200000000000000000' },
              },
            ],
            estimatedHolds: [
              { chainId: CHAIN_B, assetId: intent.assetId, units: '10000000' },
              { chainId: CHAIN_B, assetId: ASSET_FEE_B, units: '1000000000000000000' },
            ],
            expectedChange: [
              { chainId: CHAIN_B, assetId: intent.assetId, units: '7000000' },
              { chainId: CHAIN_B, assetId: ASSET_FEE_B, units: '800000000000000000' },
            ],
            net: { chainId: CHAIN_B, assetId: intent.assetId, units: intent.units },
            resources: [
              {
                scope: { walletId: 'wallet-b-full', chainId: CHAIN_B },
                resourceId: 'circuit-b',
                version: '2.1.0',
              },
            ],
          })
        }
        case 'create_operation': {
          const quote = req.args['confirmedQuote'] as {
            expiresAt: string
            broadcaster: { feeRecipient: { value: string } }
          }
          if (quote.expiresAt === '2020-01-01T00:00:00Z') {
            return fail('expired', 'review', 'newReview')
          }
          if (quote.broadcaster.feeRecipient.value !== broadcasterRecipient) {
            return fail('changed', 'review', 'newReview')
          }
          const opId = `op-b-${opCounter++}`
          const op = {
            operationId: opId,
            quote,
            state: 'created',
            allowedNext: ['authorize', 'cancel', 'refresh'],
            authorization: {
              privateSpend: 'none',
              publicSign: 'notRequired',
              nextPurpose: 'privateSpend',
            },
            reserved: [],
            transactionIds: [],
            updatedAt: '2026-12-13T11:01:00Z',
            revision: '1',
          }
          operations.set(opId, op)
          return ok(op)
        }
        case 'authorize_operation': {
          const opId = req.args['operationId'] as string
          const op = operations.get(opId)!
          const updated = {
            ...op,
            state: 'created',
            allowedNext: ['prove', 'cancel', 'refresh'],
            authorization: { privateSpend: 'granted', publicSign: 'notRequired' },
            revision: '2',
          }
          operations.set(opId, updated)
          return ok(updated)
        }
        case 'start_proving': {
          const opId = req.args['operationId'] as string
          const op = operations.get(opId)!
          const readyOp = {
            ...op,
            state: 'ready',
            allowedNext: ['submit', 'cancel', 'refresh'],
            reserved: [
              { chainId: CHAIN_B, assetId: ASSET_USDC_1, units: '10000000' },
              { chainId: CHAIN_B, assetId: ASSET_FEE_B, units: '1000000000000000000' },
            ],
            revision: '3',
          }
          operations.set(opId, readyOp)
          return ok(readyOp)
        }
        case 'submit_operation': {
          const opId = req.args['operationId'] as string
          const op = operations.get(opId)!
          const txId = `tx-b-${opId}`
          txs.set(txId, {
            transactionId: txId,
            operationId: opId,
            scope: { walletId: 'wallet-b-full', chainId: CHAIN_B },
            role: 'transfer',
            source: 'local',
            value: { chainId: CHAIN_B, assetId: ASSET_USDC_1, units: '3000000' },
            fee: { chainId: CHAIN_B, assetId: ASSET_FEE_B, units: '200000000000000000' },
            state: 'pending',
            revision: '1',
          })
          const submitted = {
            ...op,
            state: 'pending',
            allowedNext: ['refresh'],
            transactionIds: [txId],
            revision: '4',
          }
          operations.set(opId, submitted)
          return ok(submitted)
        }
        case 'get_operation':
          return ok(operations.get(req.args['operationId'] as string))
        case 'get_transaction':
          return ok(txs.get(req.args['transactionId'] as string))
        default:
          throw new Error(`Unexpected Profile B command: ${req.command}`)
      }
    })

    await expect(page.locator('[data-bootstrap-phase="ready"]')).toBeVisible()
    await assertZeroDemoOrSecretControls(page)

    // 1) Start with view-only restore having a linked public signer: verify equal symbols + gas + private spend denial
    await page.getByLabel('Restore wallet type').selectOption('viewOnly')
    await page.getByRole('button', { name: 'Restore wallet with service' }).click()
    await expect(page.getByRole('heading', { name: 'Active wallet: wallet-b-view' })).toBeVisible()
    await expect(page.getByTestId('gas-balance')).toContainText('1.5 ARBG')
    await expect(page.getByTestId(`private-asset-${ASSET_USDC_1}`)).toContainText('0xContractUsdcNativeB1')
    await expect(page.getByTestId(`private-asset-${ASSET_USDC_2}`)).toContainText('0xContractUsdcBridgedB2')
    await expect(page.getByRole('button', { name: 'Payments', exact: true })).toBeDisabled()

    // 2) Switch to authorized full wallet WITHOUT a public signer
    await page.getByRole('button', { name: /wallet-b-full/ }).click()
    await expect(page.getByRole('heading', { name: 'Active wallet: wallet-b-full' })).toBeVisible()
    await page.getByRole('button', { name: 'Payments', exact: true }).click()
    await page.getByRole('button', { name: 'Private transfer', exact: true }).click()

    const flow = page.getByRole('region', { name: /send private transfer/i })
    const form = flow.getByRole('region', { name: /private transfer details/i })
    await form.getByLabel('Asset', { exact: true }).selectOption(ASSET_USDC_1)
    await form.getByLabel('Amount', { exact: true }).fill('3')
    await form.getByLabel(/private destination address/i).fill('0zk1ProfileBRecipient')

    // Self-Relay must be blocked without a public signer
    await form.getByLabel('Submission method', { exact: true }).selectOption('selfRelay')
    await expect(form.getByRole('button', { name: /continue to review/i })).toBeDisabled()

    // Broadcaster with insufficient FEEB balance blocks review with zero start_proving calls
    await form.getByLabel('Submission method', { exact: true }).selectOption('broadcaster')
    await expect(form.getByTestId('payment-form-status')).toContainText(/fee token/i)
    await expect(form.getByRole('button', { name: /continue to review/i })).toBeDisabled()
    expect(calls.some(c => c.command === 'start_proving')).toBe(false)

    // Fund separate FEEB input and refresh
    feeTokenSpendable = '1000000000000000000'
    await flow.getByRole('button', { name: /refresh payment prerequisites/i }).click()
    await expect(form.getByRole('button', { name: /continue to review/i })).toBeEnabled()

    // Review -> changing sender visibility invalidates quote/consent
    await form.getByRole('button', { name: /continue to review/i }).click()
    await flow.getByRole('button', { name: /request estimate/i }).click()
    const review = flow.getByRole('region', { name: /payment review/i })
    await expect(review.getByTestId('payment-sender-visibility')).toContainText(/hidden/i)
    await review.getByLabel(/i consent to this exact quote/i).check()
    await form.getByLabel(/sender address visibility/i).selectOption('disclosed')
    await expect(review).toHaveCount(0)

    // Re-estimate with expired quote -> immediately invalidated so confirm/create is never offered
    expireNextQuote = true
    await form.getByRole('button', { name: /continue to review/i }).click()
    await flow.getByRole('button', { name: /request estimate/i }).click()
    await expect(review).toHaveCount(0)
    await expect(flow.getByRole('button', { name: /confirm and create operation/i })).toHaveCount(0)
    expireNextQuote = false

    // Re-estimate -> change broadcaster fee recipient before create -> rejected with changed error
    await flow.getByRole('button', { name: /request estimate/i }).click()
    await expect(review.getByTestId('payment-sender-visibility')).toContainText(/disclosed/i)
    await expect(review.getByTestId('payment-broadcaster')).toContainText('0zk1BroadcasterFeeB1')
    await expect(review.getByTestId('payment-debits')).toContainText('3 USDC')
    await expect(review.getByTestId('payment-debits')).toContainText('0.2 FEEB')
    await review.getByLabel(/i consent to this exact quote/i).check()
    broadcasterRecipient = '0zk1BroadcasterFeeB2'
    await flow.getByRole('button', { name: /confirm and create operation/i }).click()
    await expect(flow.getByTestId('payment-flow-error')).toBeVisible()
    expect(calls.some(c => c.command === 'start_proving')).toBe(false)

    // Fresh estimate with current broadcaster recipient -> authorize privateSpend -> prove -> submit (zero publicSign)
    await flow.getByRole('button', { name: /request estimate/i }).click()
    await expect(review.getByTestId('payment-broadcaster')).toContainText('0zk1BroadcasterFeeB2')
    await review.getByLabel(/i consent to this exact quote/i).check()
    await flow.getByRole('button', { name: /confirm and create operation/i }).click()
    const execution = flow.getByRole('region', { name: /operation execution/i })
    await execution.getByRole('button', { name: /authorize private spending with service/i }).click()
    await flow.getByRole('button', { name: /start proof generation/i }).click()
    await expect(flow.getByTestId('operation-state')).toHaveText('ready')
    await execution.getByRole('button', { name: /submit operation/i }).click()
    await expect(flow.getByTestId('operation-state')).toHaveText('pending')

    expect(
      calls.filter(
        c =>
          c.command === 'authorize_operation' &&
          (c.request.args['authorizationInteraction'] as { purpose: string }).purpose === 'publicSign',
      ),
    ).toHaveLength(0)
    await assertZeroDemoOrSecretControls(page)
  })

  test('[profile-b][eligibility-and-addressing] all 6 FR-019 reasons, unavailable eligibility, missing spender with gas, malformed/wrong-kind addresses, deployment change refresh', async ({
    context,
  }) => {
    const walletId = 'wallet-b-elig'
    let deploymentId = DEPLOY_B
    let eligibilityStatus: 'degraded' | 'unavailable' | 'ready' = 'degraded'
    let syncEligibilityStage: 'degraded' | 'unavailable' | 'ready' = 'degraded'

    const { page, calls, emitRefresh } = await openNativeServicePage(context, async (req: NativeTestRequest) => {
      switch (req.command) {
        case 'get_app_health':
          return ok({ status: 'ready' })
        case 'get_capabilities':
          return ok(profileBCapabilities())
        case 'list_wallets':
          return ok({ items: [{ walletId, locked: false, revision: '1' }] })
        case 'get_wallet':
          return ok({
            kind: 'unlocked',
            walletId,
            walletType: 'full',
            allowed: ['view', 'receive', 'transfer', 'prove', 'authorize', 'submit', 'cancel', 'sync', 'contacts'],
            addresses: [{ kind: 'private', applicability: 'universal', value: '0zk1EligSelfB' }],
            accountId: 'acct-b-no-spender',
            revision: '1',
          })
        case 'list_networks':
          return ok({ items: [{ chainId: CHAIN_B, label: 'Profile B Rollup' }] })
        case 'get_network_status':
          return ok({
            chainId: CHAIN_B,
            available: true,
            deploymentId,
            protocolVersion: 'railgun-v3-b',
            gasAsset: GAS_B,
            height: '92000',
            // Intentionally omit shieldSpender to verify gas remains available without a spender
            proofResources: [],
            methods: ['broadcaster'],
            feeAssets: [ASSET_USDC_1],
          })
        case 'list_assets':
          return ok({ items: profileBAssets() })
        case 'list_pending_requests':
          return ok({ items: [] })
        case 'list_contacts':
          return ok({ items: [] })
        case 'get_public_account':
          return ok({
            kind: 'linked',
            accountId: 'acct-b-no-spender',
            address: { kind: 'public', chainId: CHAIN_B, value: '0xPublicNoSpenderB' },
            signerAvailable: true,
            shieldPreparation: 'notRequired',
          })
        case 'get_public_balances':
          return ok({
            scope: { walletId, chainId: CHAIN_B },
            accountId: 'acct-b-no-spender',
            gas: { chainId: CHAIN_B, assetId: GAS_B.assetId, units: '750000000000000000' },
            tokens: [{ balance: { chainId: CHAIN_B, assetId: ASSET_USDC_1, units: '5000000' } }],
            revision: '1',
          })
        case 'get_private_balances':
          return ok({
            scope: { walletId, chainId: CHAIN_B },
            eligibilityStatus,
            assets: [
              {
                assetId: ASSET_USDC_1,
                spendable: eligibilityStatus === 'ready' ? '6000000' : '0',
                incoming: '1000000',
                pendingDeposit: '1000000',
                reserved: '0',
                ineligible: '4000000',
                eligibility: [
                  { reason: 'shieldPending', units: '1000000', bucket: 'pendingDeposit', unavailableReason: 'awaitingExternal' },
                  { reason: 'shieldBlocked', units: '1000000', bucket: 'ineligible', unavailableReason: 'policyBlocked' },
                  { reason: 'proofSubmitted', units: '1000000', bucket: 'incoming', unavailableReason: 'inProgress' },
                  { reason: 'missingInternalProof', units: '1000000', bucket: 'ineligible', recoveryAction: 'retryProofs' },
                  { reason: 'missingExternalProof', units: '1000000', bucket: 'ineligible', recoveryAction: 'refreshEligibility' },
                  { reason: 'unknown', units: '1000000', bucket: 'ineligible', unavailableReason: 'serviceUnavailable' },
                ],
              },
            ],
            revision: eligibilityStatus === 'degraded' ? '1' : eligibilityStatus === 'unavailable' ? '2' : '3',
          })
        case 'get_sync_status':
          return ok({
            scope: { walletId, chainId: CHAIN_B },
            origin: '0',
            current: '92000',
            target: '92000',
            stage: 'ready',
            eligibilityStage: syncEligibilityStage,
            supportedActions: syncEligibilityStage === 'ready' ? [] : ['refreshEligibility', 'retryProofs'],
            updatedAt: '2026-12-13T11:10:00Z',
            canRetry: syncEligibilityStage !== 'ready',
            ...(syncEligibilityStage === 'unavailable' ? { unavailableReason: 'serviceUnavailable' } : {}),
            revision: syncEligibilityStage === 'degraded' ? '1' : syncEligibilityStage === 'unavailable' ? '2' : '3',
          })
        case 'start_sync': {
          const action = req.args['action'] as string
          if (action === 'refreshEligibility') {
            eligibilityStatus = 'unavailable'
            syncEligibilityStage = 'unavailable'
          } else if (action === 'retryProofs') {
            eligibilityStatus = 'ready'
            syncEligibilityStage = 'ready'
          }
          return ok({
            scope: { walletId, chainId: CHAIN_B },
            origin: '0',
            current: '92000',
            target: '92000',
            stage: 'ready',
            eligibilityStage: syncEligibilityStage,
            supportedActions: syncEligibilityStage === 'ready' ? [] : ['retryProofs'],
            updatedAt: '2026-12-13T11:11:00Z',
            canRetry: syncEligibilityStage !== 'ready',
            revision: '4',
          })
        }
        case 'estimate_operation': {
          const intent = req.args['intent'] as {
            destination: { kind: string; applicability?: string; chainId?: string; value: string }
          }
          if (
            intent.destination.value.startsWith('0x') ||
            intent.destination.value.includes('bad-format') ||
            (intent.destination.applicability === 'restricted' && intent.destination.value.includes('wrong-chain'))
          ) {
            return fail('invalid', 'checkInput', 'never')
          }
          return ok({
            quoteId: `q-elig-${deploymentId}`,
            deploymentId,
            intent,
            amountMode: 'recipientNet',
            broadcaster: {
              broadcasterId: 'bc-b-elig',
              feeRecipient: { kind: 'private', applicability: 'universal', value: '0zk1BcElig' },
              feeAssetId: ASSET_USDC_1,
            },
            expiresAt: '2099-01-01T00:00:00Z',
            fees: [],
            debits: [
              { source: { kind: 'privateBalance' }, value: { chainId: CHAIN_B, assetId: ASSET_USDC_1, units: '1000000' } },
            ],
            net: { chainId: CHAIN_B, assetId: ASSET_USDC_1, units: '1000000' },
            resources: [],
          })
        }
        case 'create_contact':
          return fail('invalid', 'checkInput', 'never')
        default:
          throw new Error(`Unexpected eligibility command: ${req.command}`)
      }
    })

    await expect(page.locator('[data-bootstrap-phase="ready"]')).toBeVisible()
    await page.getByRole('button', { name: new RegExp(walletId) }).click()

    // Gas is visible & formatted even with shieldSpender omitted
    await expect(page.getByTestId('gas-balance')).toContainText('0.75 ARBG')
    await expect(page.getByTestId(`public-allowance-${ASSET_USDC_1}`)).toContainText(/not requested/i)

    // All 6 FR-019 eligibility reasons rendered separately without double-counting totals (0+1+1+0+4 = 6 tracked)
    const row = page.getByTestId(`private-asset-${ASSET_USDC_1}`)
    await expect(row.getByTestId('tracked-balance')).toHaveText('6 USDC')
    await expect(row.getByTestId('spendable-balance')).toHaveText('0 USDC')
    for (const reason of [
      'shieldPending',
      'shieldBlocked',
      'proofSubmitted',
      'missingInternalProof',
      'missingExternalProof',
      'unknown',
    ]) {
      await expect(row.getByTestId(`eligibility-${reason}`)).toBeVisible()
    }

    // Supported recovery action -> transitions to unavailable eligibility, then retryProofs -> ready
    await page.getByRole('button', { name: 'Refresh eligibility' }).click()
    await expect(page.getByTestId('private-eligibility-status')).toContainText('unavailable')
    await page.getByRole('button', { name: 'Retry proofs' }).click()
    await expect(page.getByTestId('private-eligibility-status')).toContainText('ready')

    // Malformed & wrong-kind addresses rejected in Payments + Contacts; valid universal accepted; deployment refresh invalidates quote
    await page.getByRole('button', { name: 'Contacts', exact: true }).click()
    await page.getByRole('button', { name: /create contact/i }).click()
    const contactDialog = page.getByRole('dialog', { name: /create contact/i })
    await contactDialog.getByLabel(/contact label/i).fill('Bad Contact')
    await contactDialog.getByLabel(/private universal address/i).fill('0xWrongKindInPrivateField')
    await contactDialog.getByRole('button', { name: /save contact/i }).click()
    await expect(contactDialog).toContainText(/check|invalid/i)
    await page.keyboard.press('Escape')

    await page.getByRole('button', { name: 'Payments', exact: true }).click()
    const flow = page.getByRole('region', { name: /send private transfer/i })
    const form = flow.getByRole('region', { name: /private transfer details/i })
    await form.getByLabel('Asset', { exact: true }).selectOption(ASSET_USDC_1)
    await form.getByLabel('Amount', { exact: true }).fill('1')

    await form.getByLabel(/private destination address/i).fill('0xWrongKindForTransfer')
    await form.getByRole('button', { name: /continue to review/i }).click()
    await flow.getByRole('button', { name: /request estimate/i }).click()
    await expect(flow.getByTestId('payment-flow-error')).toBeVisible()

    await form.getByLabel(/private destination address/i).fill('0zk1bad-format-address')
    await form.getByRole('button', { name: /continue to review/i }).click()
    await flow.getByRole('button', { name: /request estimate/i }).click()
    await expect(flow.getByTestId('payment-flow-error')).toBeVisible()

    await form.getByLabel(/address network scope/i).selectOption('restricted')
    await form.getByLabel(/private destination address/i).fill('0zk1wrong-chain-dest')
    await form.getByRole('button', { name: /continue to review/i }).click()
    await flow.getByRole('button', { name: /request estimate/i }).click()
    await expect(flow.getByTestId('payment-flow-error')).toBeVisible()

    // Valid restricted private address is accepted by the service and reaches review
    await form.getByLabel(/private destination address/i).fill('0zk1ValidRestrictedB')
    await form.getByRole('button', { name: /continue to review/i }).click()
    await flow.getByRole('button', { name: /request estimate/i }).click()
    await expect(flow.getByRole('region', { name: /payment review/i })).toContainText('0zk1ValidRestrictedB')

    // Valid universal private address succeeds -> then emit network refresh with changed deploymentId -> invalidates quote
    await form.getByLabel(/address network scope/i).selectOption('universal')
    await form.getByLabel(/private destination address/i).fill('0zk1ValidUniversalB')
    await form.getByRole('button', { name: /continue to review/i }).click()
    await flow.getByRole('button', { name: /request estimate/i }).click()
    const review = flow.getByRole('region', { name: /payment review/i })
    await expect(review.getByTestId('payment-deployment')).toContainText(DEPLOY_B)

    deploymentId = 'railgun-profile-b-v3-rotated'
    await emitRefresh({ kind: 'refresh', version: VERSION, topic: 'network' })
    await expect(review).toHaveCount(0)
    expect(calls.filter(c => c.command === 'get_network_status').length).toBeGreaterThanOrEqual(2)
  })

  test('[profile-b][fresh-interface-cold-restart] discard context, rediscover pre-ID hold without key, reconcile, scan receipt & reverse via live refresh', async ({
    browser,
    baseURL,
    viewport,
  }) => {
    const walletId = 'wallet-b-cold'
    let locked = true
    let preIdResolved = false
    let receiptReversed = false
    let balanceRevision = 1

    const recoveredOp = {
      operationId: 'op-b-recovered-1',
      quote: {
        quoteId: 'q-b-recovered-1',
        deploymentId: DEPLOY_B,
        intent: {
          kind: 'transfer',
          scope: { walletId, chainId: CHAIN_B },
          assetId: ASSET_USDC_1,
          units: '3000000',
          amountMode: 'recipientNet',
          destination: { kind: 'private', applicability: 'universal', value: '0zk1ColdDestB' },
          method: 'broadcaster',
          feeAssetId: ASSET_USDC_1,
        },
        amountMode: 'recipientNet',
        broadcaster: {
          broadcasterId: 'bc-b-cold',
          feeRecipient: { kind: 'private', applicability: 'universal', value: '0zk1ColdBcFee' },
          feeAssetId: ASSET_USDC_1,
        },
        expiresAt: '2099-01-01T00:00:00Z',
        fees: [],
        debits: [
          { source: { kind: 'privateBalance' }, value: { chainId: CHAIN_B, assetId: ASSET_USDC_1, units: '3000000' } },
        ],
        net: { chainId: CHAIN_B, assetId: ASSET_USDC_1, units: '3000000' },
        resources: [],
      },
      state: 'pending',
      allowedNext: ['refresh'],
      authorization: { privateSpend: 'granted', publicSign: 'notRequired' },
      reserved: [{ chainId: CHAIN_B, assetId: ASSET_USDC_1, units: '5000000' }],
      expectedChange: [{ chainId: CHAIN_B, assetId: ASSET_USDC_1, units: '2000000' }],
      transactionIds: ['tx-b-local-1'],
      updatedAt: '2026-12-13T12:00:00Z',
      revision: '2',
    }
    const localTx = {
      transactionId: 'tx-b-local-1',
      operationId: recoveredOp.operationId,
      scope: { walletId, chainId: CHAIN_B },
      role: 'transfer',
      source: 'local',
      value: { chainId: CHAIN_B, assetId: ASSET_USDC_1, units: '3000000' },
      change: { chainId: CHAIN_B, assetId: ASSET_USDC_1, units: '2000000' },
      state: 'pending',
      revision: '1',
    }

    const fillColdDraft = async (page: Page) => {
      await page.getByRole('button', { name: 'Payments', exact: true }).click()
      await page.getByRole('button', { name: 'Private transfer', exact: true }).click()
      const form = page.getByRole('region', { name: /private transfer details/i })
      await form.getByLabel('Asset', { exact: true }).selectOption(ASSET_USDC_1)
      await form.getByLabel('Amount', { exact: true }).fill('3')
      await form.getByLabel(/private destination address/i).fill('0zk1ColdDestB')
      return form
    }

    const respond = async (req: NativeTestRequest): Promise<NativeServiceOutcome> => {
        switch (req.command) {
          case 'get_app_health':
            return ok({ status: 'ready' })
          case 'get_capabilities':
            return ok(profileBCapabilities())
          case 'list_wallets':
            return ok({ items: [{ walletId, locked, revision: locked ? '1' : '2' }] })
          case 'get_wallet':
            return ok(
              locked
                ? { kind: 'locked', walletId, revision: '1' }
                : {
                    kind: 'unlocked',
                    walletId,
                    walletType: 'full',
                    allowed: ['view', 'receive', 'transfer', 'prove', 'authorize', 'submit', 'cancel'],
                    addresses: [{ kind: 'private', applicability: 'universal', value: '0zk1ColdSelfB' }],
                    revision: '2',
                  },
            )
          case 'unlock_wallet':
            locked = false
            return ok({
              kind: 'unlocked',
              walletId,
              walletType: 'full',
              allowed: ['view', 'receive', 'transfer', 'prove', 'authorize', 'submit', 'cancel'],
              addresses: [{ kind: 'private', applicability: 'universal', value: '0zk1ColdSelfB' }],
              revision: '2',
            })
          case 'list_networks':
            return ok({ items: [{ chainId: CHAIN_B, label: 'Profile B Rollup' }] })
          case 'get_network_status':
            return ok({
              chainId: CHAIN_B,
              available: true,
              deploymentId: DEPLOY_B,
              protocolVersion: 'railgun-v3-b',
              gasAsset: GAS_B,
              height: '92000',
              proofResources: [],
              methods: ['broadcaster'],
              feeAssets: [ASSET_USDC_1],
            })
          case 'list_assets':
            return ok({ items: profileBAssets() })
          case 'get_public_account':
            return ok({ kind: 'absent' })
          case 'get_sync_status':
            return ok({
              scope: { walletId, chainId: CHAIN_B },
              origin: '0',
              current: '92000',
              target: '92000',
              stage: 'ready',
              eligibilityStage: 'ready',
              supportedActions: [],
              updatedAt: '2026-12-13T12:00:00Z',
              canRetry: false,
              revision: '1',
            })
          case 'get_private_balances':
            return ok({
              scope: { walletId, chainId: CHAIN_B },
              eligibilityStatus: 'ready',
              assets: [
                {
                  assetId: ASSET_USDC_1,
                  spendable: receiptReversed ? '5000000' : '9000000',
                  incoming: '0',
                  pendingDeposit: '0',
                  reserved: '5000000',
                  ineligible: '0',
                  eligibility: [],
                },
              ],
              revision: String(balanceRevision),
            })
          case 'list_pending_requests':
            return ok({
              items: preIdResolved
                ? []
                : [
                    {
                      recoveryRef: 'rec-profile-b-cold',
                      category: 'write',
                      command: 'create_operation',
                      state: 'unresolved',
                      blockedScope: {
                        kind: 'network',
                        scope: { walletId, chainId: CHAIN_B },
                        reserved: [{ chainId: CHAIN_B, assetId: ASSET_USDC_1, units: '5000000' }],
                      },
                      nextAction: 'reconcile',
                      updatedAt: '2026-12-13T11:59:00Z',
                      revision: '1',
                    },
                  ],
            })
          case 'list_operations': {
            const filters = req.args['filters'] as { kind: string; recoveryRef?: string }
            if (filters.kind === 'recoveryRef' && filters.recoveryRef === 'rec-profile-b-cold') {
              preIdResolved = true
              return ok({ kind: 'found', operation: recoveredOp })
            }
            return ok({ kind: 'page', page: { items: preIdResolved ? [recoveredOp] : [] } })
          }
          case 'get_operation':
            return ok(recoveredOp)
          case 'list_transactions': {
            const scannedRecv = {
              transactionId: 'tx-b-scanned-recv',
              attributionId: 'attr-b-scanned-recv',
              scope: { walletId, chainId: CHAIN_B },
              role: 'receive',
              source: 'scanned',
              value: { chainId: CHAIN_B, assetId: ASSET_USDC_1, units: '4000000' },
              state: receiptReversed ? 'reversed' : 'confirmed',
              confirmations: receiptReversed ? '0' : '12',
              updatedAt: receiptReversed ? '2026-12-13T12:10:00Z' : '2026-12-13T11:50:00Z',
              revision: receiptReversed ? '2' : '1',
            }
            const scannedChange = {
              transactionId: 'tx-b-scanned-change',
              scope: { walletId, chainId: CHAIN_B },
              role: 'change',
              source: 'scanned',
              value: { chainId: CHAIN_B, assetId: ASSET_USDC_1, units: '2000000' },
              change: { chainId: CHAIN_B, assetId: ASSET_USDC_1, units: '2000000' },
              state: 'confirmed',
              updatedAt: '2026-12-13T11:55:00Z',
              revision: '1',
            }
            if (req.args['operationId'] === recoveredOp.operationId) {
              return ok({ items: [localTx] })
            }
            return ok({ items: preIdResolved ? [localTx, scannedRecv, scannedChange] : [scannedRecv, scannedChange] })
          }
          case 'get_transaction': {
            const id = req.args['transactionId'] as string
            if (id === localTx.transactionId) return ok(localTx)
            if (id === 'tx-b-scanned-recv') {
              return ok({
                transactionId: 'tx-b-scanned-recv',
                attributionId: 'attr-b-scanned-recv',
                scope: { walletId, chainId: CHAIN_B },
                role: 'receive',
                source: 'scanned',
                value: { chainId: CHAIN_B, assetId: ASSET_USDC_1, units: '4000000' },
                state: receiptReversed ? 'reversed' : 'confirmed',
                confirmations: receiptReversed ? '0' : '12',
                revision: receiptReversed ? '2' : '1',
              })
            }
            return ok({
              transactionId: 'tx-b-scanned-change',
              scope: { walletId, chainId: CHAIN_B },
              role: 'change',
              source: 'scanned',
              value: { chainId: CHAIN_B, assetId: ASSET_USDC_1, units: '2000000' },
              change: { chainId: CHAIN_B, assetId: ASSET_USDC_1, units: '2000000' },
              state: 'confirmed',
              revision: '1',
            })
          }
          default:
            throw new Error(`Unexpected cold-restart command: ${req.command}`)
        }
    }

    // Context 1: the original interface holds a filled draft, then is discarded entirely
    const firstContext = await createOfflineContext(browser, baseURL, viewport)
    try {
      const first = await openNativeServicePage(firstContext, respond)
      await first.page.getByRole('button', { name: new RegExp(walletId) }).click()
      await first.page.getByRole('button', { name: 'Unlock wallet with service' }).click()
      await expect(first.page.getByRole('heading', { name: `Active wallet: ${walletId}` })).toBeVisible()
      await fillColdDraft(first.page)
    } finally {
      await firstContext.close()
    }
    // The service restarts locked; no key or draft survives in the client
    locked = true

    // Context 2: completely fresh interface
    const coldContext = await createOfflineContext(browser, baseURL, viewport)
    try {
      const { page, calls, emitRefresh } = await openNativeServicePage(coldContext, respond)

      await page.getByRole('button', { name: new RegExp(walletId) }).click()
      await page.getByRole('button', { name: 'Unlock wallet with service' }).click()
      await expect(page.getByRole('heading', { name: `Active wallet: ${walletId}` })).toBeVisible()

      await expect.poll(() => calls.some(c => c.command === 'list_pending_requests')).toBe(true)

      const coldForm = await fillColdDraft(page)
      await expect(coldForm.getByRole('button', { name: /continue to review/i })).toBeEnabled()
      await coldForm.getByRole('button', { name: /continue to review/i }).click()
      await expect(page.getByRole('button', { name: /request estimate/i })).toBeDisabled()

      await page.getByRole('button', { name: 'Activity', exact: true }).click()
      const activity = page.getByTestId('wallet-activity')
      await expect(activity.getByText(/rec-profile-b-cold/i)).toBeVisible()
      await expect(activity.getByRole('button', { name: /tx-b-scanned-change/i })).toContainText(/not income/i)

      await activity.getByRole('button', { name: /reconcile pending request/i }).click()
      await expect(
        activity.getByRole('heading', { name: /operation details: op-b-recovered-1/i }),
      ).toBeVisible()
      expect(calls.some(c => c.command === 'create_operation')).toBe(false)

      // Deliver live reversal via wallet-refresh event -> both Activity and Overview balances update
      receiptReversed = true
      balanceRevision = 2
      await emitRefresh({ kind: 'refresh', version: VERSION, topic: 'operations' })
      await emitRefresh({ kind: 'refresh', version: VERSION, topic: 'balances' })

      await activity.getByRole('button', { name: /tx-b-scanned-recv/i }).click()
      await expect(activity.getByTestId('transaction-state')).toHaveText('reversed')
      await expect(activity.getByText(/no local operation/i)).toBeVisible()

      await page.getByRole('button', { name: 'Overview', exact: true }).click()
      await expect(page.getByTestId('spendable-balance')).toHaveText('5 USDC')
    } finally {
      await coldContext.close()
    }
  })

  test('[profile-b][negative-controls] missing, wrong-version, malformed, simulated-only, cancelled prompt, stale cross-wallet, revoked capability & unavailable resource', async ({
    context,
  }) => {
    // 1) Missing service (no Tauri runtime)
    const missingPage = await context.newPage()
    const missingRes = await missingPage.goto('/native/index.native.html')
    expect(missingRes?.ok()).toBe(true)
    await expect(missingPage.locator('[data-bootstrap-phase="unavailable"]')).toBeVisible()
    await assertZeroDemoOrSecretControls(missingPage)
    await missingPage.close()

    // 2) Wrong IPC version (0.2.0)
    const wrongVer = await openNativeServicePage(context, async req => ({
      rawReply: {
        kind: 'success',
        version: '0.2.0',
        command: req.command,
        requestId: req.requestId,
        result: { status: 'ready' },
      },
    }))
    await expect(wrongVer.page.locator('[data-bootstrap-phase="incompatible"]')).toBeVisible()
    await assertZeroDemoOrSecretControls(wrongVer.page)
    await wrongVer.page.close()

    // 3) Malformed reply with sentinel must never leak sentinel
    const sentinel = 'SENTINEL_NATIVE_NEG_CONTROL_4491'
    const malformed = await openNativeServicePage(context, async req => ({
      rawReply: {
        kind: 'success',
        version: VERSION,
        command: req.command,
        requestId: req.requestId,
        result: { status: 'ready', leaked: sentinel },
      },
    }))
    await expect(malformed.page.locator('[data-bootstrap-phase="malformed"]')).toBeVisible()
    expect(await malformed.page.locator('body').innerText()).not.toContain(sentinel)
    await assertZeroDemoOrSecretControls(malformed.page)
    await malformed.page.close()

    // 4) Simulated-only desktop service rejected as incompatible
    const simulated = await openNativeServicePage(context, async req => {
      if (req.command === 'get_app_health') return ok({ status: 'ready' })
      return ok({
        contractVersion: VERSION,
        profile: 'sample',
        networks: [CHAIN_B],
        actions: ['view'],
        methods: ['broadcaster'],
        interactions: 'simulated',
        publicSigning: 'simulated',
        privateSpending: 'simulated',
        userPreparation: false,
        shieldPreparation: false,
        createSample: true,
        importSample: true,
        createProtected: false,
        restoreProtected: false,
      })
    })
    await expect(simulated.page.locator('[data-bootstrap-phase="incompatible"]')).toBeVisible()
    await assertZeroDemoOrSecretControls(simulated.page)
    await simulated.page.close()

    // 4b) Unknown action in capabilities rejected as malformed with all nav disabled
    const unknownAction = await openNativeServicePage(context, async req => {
      if (req.command === 'get_app_health') return ok({ status: 'ready' })
      return ok({
        ...profileBCapabilities(),
        actions: ['view', 'unknownFutureAction'],
      })
    })
    await expect(unknownAction.page.locator('[data-bootstrap-phase="malformed"]')).toBeVisible()
    await assertZeroDemoOrSecretControls(unknownAction.page)
    await expect(unknownAction.page.getByRole('button', { name: 'Payments', exact: true })).toBeDisabled()
    await unknownAction.page.close()

    // 5) Cancelled native unlock, unavailable proof resource, stale cross-wallet reply, and revoked capability refresh
    let releaseSlowWalletA!: () => void
    const slowWalletAGate = new Promise<void>(resolve => {
      releaseSlowWalletA = resolve
    })
    let capabilitiesRevoked = false
    const interactive = await openNativeServicePage(context, async req => {
      switch (req.command) {
        case 'get_app_health':
          return ok({ status: 'ready' })
        case 'get_capabilities':
          return ok(
            capabilitiesRevoked
              ? { ...profileBCapabilities(), actions: ['view'] }
              : profileBCapabilities(),
          )
        case 'list_wallets':
          return ok({
            items: [
              { walletId: 'neg-locked', locked: true, revision: '1' },
              { walletId: 'neg-wallet-a', locked: false, revision: '1' },
              { walletId: 'neg-wallet-b', locked: false, revision: '1' },
            ],
          })
        case 'get_wallet': {
          const id = req.args['walletId'] as string
          if (id === 'neg-locked') return ok({ kind: 'locked', walletId: id, revision: '1' })
          if (id === 'neg-wallet-a') {
            await slowWalletAGate
            return ok({
              kind: 'unlocked',
              walletId: 'neg-wallet-a',
              walletType: 'full',
              allowed: ['view', 'receive', 'transfer'],
              addresses: [{ kind: 'private', applicability: 'universal', value: '0zk1StaleWalletALeak' }],
              revision: '1',
            })
          }
          return ok({
            kind: 'unlocked',
            walletId: 'neg-wallet-b',
            walletType: 'full',
            allowed: ['view', 'receive', 'transfer'],
            addresses: [{ kind: 'private', applicability: 'universal', value: '0zk1ActiveWalletB' }],
            revision: '1',
          })
        }
        case 'unlock_wallet':
          return fail('declined', 'unlock', 'never')
        case 'list_networks':
          return ok({ items: [{ chainId: CHAIN_B, label: 'Profile B Rollup' }] })
        case 'get_network_status':
          return ok({
            chainId: CHAIN_B,
            available: true,
            deploymentId: DEPLOY_B,
            protocolVersion: 'railgun-v3-b',
            gasAsset: GAS_B,
            height: '92000',
            proofResources: [{ resourceId: 'circuit-missing', version: '9.0.0' }],
            methods: ['broadcaster'],
            feeAssets: [ASSET_USDC_1],
          })
        case 'list_assets':
          return ok({ items: profileBAssets() })
        case 'list_pending_requests':
          return ok({ items: [] })
        case 'get_public_account':
          return ok({ kind: 'absent' })
        case 'get_private_balances':
          return ok({
            scope: req.args['scope'],
            eligibilityStatus: 'ready',
            assets: [
              {
                assetId: ASSET_USDC_1,
                spendable: '5000000',
                incoming: '0',
                pendingDeposit: '0',
                reserved: '0',
                ineligible: '0',
                eligibility: [],
              },
            ],
            revision: '1',
          })
        case 'get_sync_status':
          return ok({
            scope: req.args['scope'],
            origin: '0',
            current: '92000',
            target: '92000',
            stage: 'ready',
            eligibilityStage: 'ready',
            supportedActions: [],
            updatedAt: '2026-12-13T12:00:00Z',
            canRetry: false,
            revision: '1',
          })
        case 'get_artifact_status':
          return fail('unavailable', 'wait', 'readAgain')
        default:
          throw new Error(`Unexpected negative control command: ${req.command}`)
      }
    })

    // Cancelled unlock prompt keeps wallet locked
    await interactive.page.getByRole('button', { name: /neg-locked/ }).click()
    await interactive.page.getByRole('button', { name: 'Unlock wallet with service' }).click()
    await expect(interactive.page.getByText(/declined/i)).toBeVisible()
    await expect(interactive.page.getByText(/wallet locked \(neg-locked\)/i)).toBeVisible()

    // Stale cross-wallet reply ignored after switching to neg-wallet-b
    await interactive.page.getByRole('button', { name: /neg-wallet-a/ }).click()
    await interactive.page.getByRole('button', { name: /neg-wallet-b/ }).click()
    await expect(interactive.page.getByRole('heading', { name: 'Active wallet: neg-wallet-b' })).toBeVisible()
    releaseSlowWalletA()
    await interactive.page.evaluate(
      () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
    await expect(interactive.page.getByText('0zk1StaleWalletALeak')).toHaveCount(0)
    await expect(interactive.page.getByText('0zk1ActiveWalletB')).toBeVisible()

    // Unavailable proof resource blocks private spending
    await expect(
      interactive.page.getByRole('heading', { name: 'Proof resource status incomplete' }),
    ).toBeVisible()

    // Revoked capability via wallet-refresh disables Payments immediately
    await expect(interactive.page.getByRole('button', { name: 'Payments', exact: true })).toBeEnabled()
    capabilitiesRevoked = true
    await interactive.emitRefresh({ kind: 'refresh', version: VERSION, topic: 'capabilities' })
    await expect(interactive.page.getByRole('button', { name: 'Payments', exact: true })).toBeDisabled()
    await interactive.page.close()
  })

  test('[profile-b][incompatible-fixture-detection] detects deliberately incompatible command/result correlation and malformed schema fixture', async ({
    context,
  }) => {
    // Deliberately incompatible fixture: replies to get_capabilities with mismatched command name & missing required fields
    const mismatched = await openNativeServicePage(context, async req => {
      if (req.command === 'get_app_health') {
        return ok({ status: 'ready' })
      }
      return {
        rawReply: {
          kind: 'success',
          version: VERSION,
          command: 'get_app_health', // Mismatched command for get_capabilities!
          requestId: req.requestId,
          result: { status: 'ready' },
        },
      }
    })

    await expect(mismatched.page.locator('[data-bootstrap-phase="malformed"]')).toBeVisible()
    await expect(mismatched.page.locator('[data-status-kind="error"]')).toBeVisible()
    await assertZeroDemoOrSecretControls(mismatched.page)
    const navButtons = mismatched.page.getByRole('navigation', { name: /wallet sections/i }).getByRole('button')
    const count = await navButtons.count()
    for (let i = 0; i < count; i += 1) {
      await expect(navButtons.nth(i)).toBeDisabled()
    }
    await mismatched.page.close()
  })
})
