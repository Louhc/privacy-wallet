import { createOfflineContext, expect, openNativeServicePage, test, type Page } from './fixtures'

const CHAIN_ID = '10'
const WALLET_ID = 'native-recovery-wallet'
const ASSET_ID = 'asset-nusd'

function capabilities() {
  return {
    contractVersion: '0.3.0',
    profile: 'railgun',
    networks: [CHAIN_ID],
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
    ],
    methods: ['broadcaster'],
    interactions: 'protected',
    publicSigning: 'protected',
    privateSpending: 'protected',
    userPreparation: false,
    shieldPreparation: false,
    createSample: false,
    importSample: false,
    createProtected: false,
    restoreProtected: false,
  }
}

function networkStatus() {
  return {
    chainId: CHAIN_ID,
    available: true,
    deploymentId: 'deploy-recovery-v1',
    protocolVersion: 'railgun-v3',
    gasAsset: { chainId: CHAIN_ID, assetId: 'gas-native', symbol: 'NGAS', decimals: '18' },
    height: '100',
    proofResources: [],
    methods: ['broadcaster'],
    feeAssets: [ASSET_ID],
  }
}

function assetRecord() {
  return {
    chainId: CHAIN_ID,
    assetId: ASSET_ID,
    contract: { kind: 'public', chainId: CHAIN_ID, value: '0xTokenNusd' },
    symbol: 'NUSD',
    decimals: '6',
  }
}

function makeRecoveredOperation() {
  return {
    operationId: 'op-recovered-preid-1',
    quote: {
      quoteId: 'quote-recovered-1',
      deploymentId: 'deploy-recovery-v1',
      intent: {
        kind: 'transfer',
        scope: { walletId: WALLET_ID, chainId: CHAIN_ID },
        assetId: ASSET_ID,
        units: '3000000',
        amountMode: 'recipientNet',
        destination: { kind: 'private', applicability: 'universal', value: '0zkNativeRecipient' },
        method: 'broadcaster',
        feeAssetId: ASSET_ID,
      },
      amountMode: 'recipientNet',
      broadcaster: {
        broadcasterId: 'bc-native-1',
        feeRecipient: { kind: 'private', applicability: 'universal', value: '0zkNativeBcFee' },
        feeAssetId: ASSET_ID,
      },
      expiresAt: '2026-12-14T00:00:00Z',
      fees: [
        {
          category: 'submission',
          value: { chainId: CHAIN_ID, assetId: ASSET_ID, units: '100000' },
          payer: { kind: 'privateBalance' },
          treatment: 'additional',
          recipient: { kind: 'private', applicability: 'universal', value: '0zkNativeBcFee' },
        },
      ],
      debits: [
        {
          source: { kind: 'privateBalance' },
          value: { chainId: CHAIN_ID, assetId: ASSET_ID, units: '3100000' },
        },
      ],
      net: { chainId: CHAIN_ID, assetId: ASSET_ID, units: '3000000' },
      resources: [],
    },
    state: 'pending',
    allowedNext: ['refresh'],
    authorization: { privateSpend: 'granted', publicSign: 'notRequired' },
    reserved: [{ chainId: CHAIN_ID, assetId: ASSET_ID, units: '5000000' }],
    expectedChange: [{ chainId: CHAIN_ID, assetId: ASSET_ID, units: '1900000' }],
    transactionIds: ['tx-recovered-transfer-1'],
    updatedAt: '2026-12-13T12:00:00Z',
    revision: '2',
  }
}

test.describe('Native cold-restart recovery and scanned receipt reversals (T091)', () => {
  test('rediscovers pre-ID holds in a fresh native UI with no saved key, blocks conflicting writes, and reflects scanned receipt reversal', async ({
    browser,
    baseURL,
  }) => {
    // Independent in-Node service state surviving across completely separate browser contexts
    let walletLocked = true
    let preIdResolved = false
    let receiptReversed = false
    let balanceRevision = 1

    const recoveredOp = makeRecoveredOperation()
    const recoveredOpTx = {
      transactionId: 'tx-recovered-transfer-1',
      operationId: recoveredOp.operationId,
      scope: { walletId: WALLET_ID, chainId: CHAIN_ID },
      role: 'transfer',
      source: 'local',
      value: { chainId: CHAIN_ID, assetId: ASSET_ID, units: '3000000' },
      fee: { chainId: CHAIN_ID, assetId: ASSET_ID, units: '100000' },
      change: { chainId: CHAIN_ID, assetId: ASSET_ID, units: '1900000' },
      state: 'pending',
      hash: '0xHashRecoveredTransfer',
      revision: '1',
    }

    const createResponder = () => async (request: { command: string; args: Record<string, unknown> }) => {
      switch (request.command) {
        case 'get_app_health':
          return { result: { status: 'ready' } }
        case 'get_capabilities':
          return { result: capabilities() }
        case 'list_wallets':
          return {
            result: {
              items: [{ walletId: WALLET_ID, locked: walletLocked, revision: walletLocked ? '1' : '2' }],
            },
          }
        case 'get_wallet':
          return {
            result: walletLocked
              ? { kind: 'locked', walletId: WALLET_ID, revision: '1' }
              : {
                  kind: 'unlocked',
                  walletId: WALLET_ID,
                  walletType: 'full',
                  allowed: [
                    'view',
                    'receive',
                    'transfer',
                    'unshield',
                    'prove',
                    'authorize',
                    'submit',
                    'cancel',
                  ],
                  addresses: [{ kind: 'private', applicability: 'universal', value: '0zkNativeSelf' }],
                  revision: '2',
                },
          }
        case 'unlock_wallet':
          walletLocked = false
          return {
            result: {
              kind: 'unlocked',
              walletId: WALLET_ID,
              walletType: 'full',
              allowed: [
                'view',
                'receive',
                'transfer',
                'unshield',
                'prove',
                'authorize',
                'submit',
                'cancel',
              ],
              addresses: [{ kind: 'private', applicability: 'universal', value: '0zkNativeSelf' }],
              revision: '2',
            },
          }
        case 'list_networks':
          return { result: { items: [{ chainId: CHAIN_ID, label: 'Native Recovery Chain' }] } }
        case 'get_network_status':
          return { result: networkStatus() }
        case 'list_assets':
          return { result: { items: [assetRecord()] } }
        case 'get_public_account':
          return { result: { kind: 'absent' } }
        case 'get_sync_status':
          return {
            result: {
              scope: { walletId: WALLET_ID, chainId: CHAIN_ID },
              origin: '0',
              current: '100',
              target: '100',
              stage: 'ready',
              eligibilityStage: 'ready',
              supportedActions: [],
              updatedAt: '2026-12-13T12:00:00Z',
              canRetry: false,
              revision: '1',
            },
          }
        case 'get_private_balances': {
          const spendable = receiptReversed ? '5000000' : '9000000'
          const reserved = '5000000'
          return {
            result: {
              scope: { walletId: WALLET_ID, chainId: CHAIN_ID },
              eligibilityStatus: 'ready',
              assets: [
                {
                  assetId: ASSET_ID,
                  spendable,
                  incoming: '0',
                  pendingDeposit: '0',
                  reserved,
                  ineligible: '0',
                  eligibility: [],
                },
              ],
              revision: String(balanceRevision),
            },
          }
        }
        case 'list_pending_requests':
          return {
            result: {
              items: preIdResolved
                ? []
                : [
                    {
                      recoveryRef: 'rec-native-cold-1',
                      category: 'write',
                      command: 'create_operation',
                      state: 'unresolved',
                      blockedScope: {
                        kind: 'network',
                        scope: { walletId: WALLET_ID, chainId: CHAIN_ID },
                        reserved: [{ chainId: CHAIN_ID, assetId: ASSET_ID, units: '5000000' }],
                      },
                      nextAction: 'reconcile',
                      updatedAt: '2026-12-13T11:59:00Z',
                      revision: '1',
                    },
                  ],
            },
          }
        case 'list_operations': {
          const filters = request.args['filters'] as { kind: string; recoveryRef?: string }
          if (filters.kind === 'recoveryRef') {
            if (filters.recoveryRef === 'rec-native-cold-1') {
              preIdResolved = true
              return { result: { kind: 'found', operation: recoveredOp } }
            }
            return { result: { kind: 'unresolved' } }
          }
          return {
            result: {
              kind: 'page',
              page: { items: preIdResolved ? [recoveredOp] : [] },
            },
          }
        }
        case 'get_operation':
          return { result: recoveredOp }
        case 'list_transactions': {
          const scannedReceipt = {
            transactionId: 'tx-native-scanned-recv',
            attributionId: 'attr-native-scanned-recv',
            scope: { walletId: WALLET_ID, chainId: CHAIN_ID },
            role: 'receive',
            source: 'scanned',
            value: { chainId: CHAIN_ID, assetId: ASSET_ID, units: '4000000' },
            state: receiptReversed ? 'reversed' : 'confirmed',
            hash: '0xHashNativeScannedRecv',
            confirmations: receiptReversed ? '0' : '8',
            updatedAt: receiptReversed ? '2026-12-13T12:05:00Z' : '2026-12-13T11:50:00Z',
            revision: receiptReversed ? '2' : '1',
          }
          const scannedChange = {
            transactionId: 'tx-native-scanned-chg',
            scope: { walletId: WALLET_ID, chainId: CHAIN_ID },
            role: 'change',
            source: 'scanned',
            value: { chainId: CHAIN_ID, assetId: ASSET_ID, units: '1900000' },
            change: { chainId: CHAIN_ID, assetId: ASSET_ID, units: '1900000' },
            state: 'confirmed',
            updatedAt: '2026-12-13T11:55:00Z',
            revision: '1',
          }
          const operationId = request.args['operationId']
          if (operationId === recoveredOp.operationId) {
            return { result: { items: [recoveredOpTx] } }
          }
          return {
            result: {
              items: preIdResolved
                ? [recoveredOpTx, scannedReceipt, scannedChange]
                : [scannedReceipt, scannedChange],
            },
          }
        }
        case 'get_transaction': {
          const txId = request.args['transactionId'] as string
          if (txId === recoveredOpTx.transactionId) return { result: recoveredOpTx }
          if (txId === 'tx-native-scanned-recv') {
            return {
              result: {
                transactionId: 'tx-native-scanned-recv',
                attributionId: 'attr-native-scanned-recv',
                scope: { walletId: WALLET_ID, chainId: CHAIN_ID },
                role: 'receive',
                source: 'scanned',
                value: { chainId: CHAIN_ID, assetId: ASSET_ID, units: '4000000' },
                state: receiptReversed ? 'reversed' : 'confirmed',
                hash: '0xHashNativeScannedRecv',
                confirmations: receiptReversed ? '0' : '8',
                updatedAt: receiptReversed ? '2026-12-13T12:05:00Z' : '2026-12-13T11:50:00Z',
                revision: receiptReversed ? '2' : '1',
              },
            }
          }
          return {
            result: {
              transactionId: 'tx-native-scanned-chg',
              scope: { walletId: WALLET_ID, chainId: CHAIN_ID },
              role: 'change',
              source: 'scanned',
              value: { chainId: CHAIN_ID, assetId: ASSET_ID, units: '1900000' },
              change: { chainId: CHAIN_ID, assetId: ASSET_ID, units: '1900000' },
              state: 'confirmed',
              updatedAt: '2026-12-13T11:55:00Z',
              revision: '1',
            },
          }
        }
        default:
          throw new Error(`Unexpected native command: ${request.command}`)
      }
    }

    const fillTransferDraft = async (page: Page) => {
      await page.getByRole('button', { name: 'Payments', exact: true }).click()
      await page.getByRole('button', { name: 'Private transfer', exact: true }).click()
      const form = page.getByRole('region', { name: /private transfer details/i })
      await form.getByLabel('Asset', { exact: true }).selectOption(ASSET_ID)
      await form.getByLabel('Amount', { exact: true }).fill('3')
      await form.getByLabel(/private destination address/i).fill('0zkNativeRecipient')
      return form
    }

    // Context 1: the original interface holds a filled draft, then is discarded entirely
    const firstContext = await createOfflineContext(browser, baseURL)
    try {
      const first = await openNativeServicePage(firstContext, createResponder())
      await first.page.getByRole('button', { name: new RegExp(WALLET_ID) }).click()
      await first.page.getByRole('button', { name: 'Unlock wallet with service' }).click()
      await expect(
        first.page.getByRole('heading', { name: `Active wallet: ${WALLET_ID}` }),
      ).toBeVisible()
      await fillTransferDraft(first.page)
    } finally {
      await firstContext.close()
    }
    // The service restarts locked; no key or draft survives in the client
    walletLocked = true

    // Context 2: completely fresh BrowserContext simulating a cold restart (zero client keys/state)
    const coldContext = await createOfflineContext(browser, baseURL)
    try {
      const { page, calls } = await openNativeServicePage(coldContext, createResponder())
      await expect(page.locator('[data-bootstrap-phase="ready"]')).toBeVisible()
      await expect(page.getByRole('button', { name: /sample/i })).toHaveCount(0)

      // Authenticate via protected unlock
      await page.getByRole('button', { name: new RegExp(WALLET_ID) }).click()
      await page.getByRole('button', { name: 'Unlock wallet with service' }).click()
      await expect(page.getByRole('heading', { name: `Active wallet: ${WALLET_ID}` })).toBeVisible()

      // Service rediscovery via list_pending_requests must have run after unlock
      await expect
        .poll(() => calls.some(call => call.request.command === 'list_pending_requests'))
        .toBe(true)

      // Conflicting payment writes must be blocked while pre-ID hold is unresolved
      const form = await fillTransferDraft(page)
      const flow = page.getByRole('region', { name: /send private transfer/i })
      await expect(form.getByRole('button', { name: /continue to review/i })).toBeEnabled()
      await form.getByRole('button', { name: /continue to review/i }).click()
      await expect(flow.getByRole('button', { name: /request estimate/i })).toBeDisabled()

      // Open Activity: see pre-ID pending request + independent scanned receipt & change (no fabricated op)
      await page.getByRole('button', { name: 'Activity' }).click()
      const activity = page.getByTestId('wallet-activity')
      await expect(activity.getByText(/rec-native-cold-1/i)).toBeVisible()
      await expect(activity.getByText(/5 NUSD/i)).toBeVisible()
      await expect(activity.getByRole('button', { name: /tx-native-scanned-recv/i })).toBeVisible()
      await expect(activity.getByRole('button', { name: /tx-native-scanned-chg/i })).toContainText(/not income/i)

      // Reconcile the pre-ID pending request by recoveryRef -> resolves to recovered operation
      await activity.getByRole('button', { name: /reconcile pending request/i }).click()
      const details = activity.getByRole('region', { name: /operation details/i })
      await expect(details.getByTestId('operation-state')).toHaveText('pending')
      await expect(details.getByText(/op-recovered-preid-1/i)).toBeVisible()
      expect(calls.some(call => call.request.command === 'create_operation')).toBe(false)

      // Reverse the independent scanned receipt and verify Activity + Overview balances update
      receiptReversed = true
      balanceRevision = 2
      await activity.getByRole('button', { name: /refresh activity/i }).click()
      await activity.getByRole('button', { name: /tx-native-scanned-recv/i }).click()
      const txDetails = activity.getByRole('region', { name: /transaction details|operation details/i })
      await expect(txDetails.getByTestId('transaction-state')).toHaveText('reversed')
      await expect(txDetails.getByText(/no local operation/i)).toBeVisible()

      await page.getByRole('button', { name: 'Overview' }).click()
      await expect(page.getByTestId('spendable-balance')).toHaveText('5 NUSD')
      await expect(page.getByText(/9 NUSD/)).toHaveCount(0)
    } finally {
      await coldContext.close()
    }
  })
})
