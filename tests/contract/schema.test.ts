import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import Ajv from 'ajv'
import addFormats from 'ajv-formats'
import { describe, expect, it } from 'vitest'
import {
  validateChannel,
  validateFailure,
  validateRefresh,
  validateRequest,
  validateSuccess,
} from '../../src/backend/generated/validators'

interface CorpusEntry {
  id: string
  branch: 'Request' | 'Success' | 'Failure' | 'Channel' | 'Refresh'
  category?: string
  serdeReject?: boolean
  message: unknown
}

interface Corpus {
  version: string
  accepted: CorpusEntry[]
  rejected: CorpusEntry[]
}

interface SchemaDef {
  const?: unknown
  enum?: string[]
  oneOf?: SchemaDef[]
  $ref?: string
  properties?: Record<string, SchemaDef>
  required?: string[]
  items?: SchemaDef
}

interface IpcSchema {
  title: string
  oneOf: Array<{ $ref: string }>
  definitions: Record<string, SchemaDef>
}

const root = process.cwd()
const schemaPath = join(root, 'specs/001-privacy-wallet-frontend/contracts/ipc-schema.json')
const inventoryPath = join(root, 'specs/001-privacy-wallet-frontend/backend-functions.md')
const corpusPath = join(root, 'tests/contract/fixtures/messages.json')
const handoffPath = join(root, 'docs/rust-handoff.md')
const generatedMessagesPath = join(root, 'src/backend/generated/messages.ts')
const generatedValidatorsPath = join(root, 'src/backend/generated/validators.ts')

const branchGuards = {
  Request: validateRequest,
  Success: validateSuccess,
  Failure: validateFailure,
  Channel: validateChannel,
  Refresh: validateRefresh,
} as const

function refName(ref: { $ref?: string }): string {
  const match = /^#\/definitions\/(\w+)$/.exec(ref.$ref ?? '')
  if (!match?.[1]) throw new Error('Expected local definition reference')
  return match[1]
}

function formatArgs(shape: SchemaDef): string {
  const props = shape.properties ?? {}
  const req = new Set(shape.required ?? [])
  return Object.keys(props)
    .map(key => (req.has(key) ? key : `${key}?`))
    .join(', ')
}

function formatResult(defs: Record<string, SchemaDef>, shape: SchemaDef): string {
  if (shape.$ref) return refName(shape)
  if (shape.oneOf) {
    return shape.oneOf
      .map(branch => {
        const target = branch.$ref ? defs[refName(branch)] : branch
        if (!target) throw new Error('Missing union branch definition')
        if (target.oneOf) return formatResult(defs, target)
        return String(target.properties?.['kind']?.const ?? '')
      })
      .join('/')
  }
  if (shape.properties?.['items']?.items) {
    return `Page<${refName(shape.properties['items'].items)}>`
  }
  return formatArgs(shape)
}

function verifyInventory(document: string, schema: IpcSchema): { reads: number; writes: number } {
  const defs = schema.definitions
  const version = String(defs['Version']?.const ?? '')
  if (!document.includes(`IPC \`${version}\``)) {
    throw new Error('Inventory version drift')
  }

  const names = defs['Command']?.enum ?? []
  const rowRegex = /^\| (W )?`(\w+)\(([^)]*)\)` \| `([^`]+)`/gm
  const rows = [...document.matchAll(rowRegex)]

  if (rows.length !== 38 || names.length !== 38 || new Set(names).size !== 38) {
    throw new Error('Command count drift')
  }

  const index = {
    Request: new Map<string, SchemaDef>(),
    Success: new Map<string, SchemaDef>(),
  }

  for (const kind of ['Request', 'Success'] as const) {
    for (const ref of defs[kind]?.oneOf ?? []) {
      const shape = defs[refName(ref)]
      const cmd = String(shape?.properties?.['command']?.const ?? '')
      if (!shape || !names.includes(cmd) || index[kind].has(cmd)) {
        throw new Error(`Invalid or duplicate ${kind} command ${cmd}`)
      }
      index[kind].set(cmd, shape)
    }
    if (index[kind].size !== 38) {
      throw new Error(`Incomplete ${kind} command coverage`)
    }
  }

  let writes = 0
  let reads = 0

  for (const name of names) {
    const matching = rows.filter(row => row[2] === name)
    if (matching.length !== 1) {
      throw new Error(`Missing or duplicate inventory row for ${name}`)
    }
    const row = matching[0]!
    const reqShape = index.Request.get(name)!
    const resShape = index.Success.get(name)!
    const isWrite = (reqShape.required ?? []).includes('idempotencyKey')
    const hasKeyProp = Object.hasOwn(reqShape.properties ?? {}, 'idempotencyKey')

    if (isWrite !== hasKeyProp) {
      throw new Error(`Write key optionality mismatch for ${name}`)
    }
    if (isWrite !== Boolean(row[1])) {
      throw new Error(`Read/write classification drift for ${name}`)
    }

    const argsShape = reqShape.properties?.['args']
    const resultShape = resShape.properties?.['result']
    if (!argsShape || !resultShape) {
      throw new Error(`Missing args or result shape for ${name}`)
    }
    if (formatArgs(argsShape) !== row[3]) {
      throw new Error(`Argument signature drift for ${name}`)
    }
    if (formatResult(defs, resultShape) !== row[4]) {
      throw new Error(`Result signature drift for ${name}`)
    }

    if (isWrite) writes += 1
    else reads += 1
  }

  if (reads !== 20 || writes !== 18) {
    throw new Error(`Expected 20 reads and 18 writes, got ${reads}/${writes}`)
  }

  return { reads, writes }
}

describe('IPC 0.3.0 schema, inventory, corpus, and generated drift checks', () => {
  it('validates every accepted and rejected 0.3.0 corpus message against schema and standalone validators', async () => {
    const schema = JSON.parse(await readFile(schemaPath, 'utf8')) as IpcSchema
    const corpus = JSON.parse(await readFile(corpusPath, 'utf8')) as Corpus

    const ajv = new Ajv({
      strict: true,
      coerceTypes: false,
      useDefaults: false,
      removeAdditional: false,
    })
    addFormats(ajv, { mode: 'full' })
    const validateEnvelope = ajv.compile(schema)

    expect(schema.definitions['Version']?.const).toBe('0.3.0')
    expect(corpus.version).toBe('0.3.0')

    const seenRequestCommands = new Set<string>()
    const seenSuccessCommands = new Set<string>()
    const seenBranches = new Set<string>()

    for (const entry of corpus.accepted) {
      seenBranches.add(entry.branch)
      expect(validateEnvelope(entry.message), `schema should accept ${entry.id}`).toBe(true)
      expect(branchGuards[entry.branch](entry.message), `standalone ${entry.branch} should accept ${entry.id}`).toBe(true)

      for (const [otherBranch, guard] of Object.entries(branchGuards)) {
        if (otherBranch !== entry.branch) {
          expect(guard(entry.message), `${otherBranch} must reject ${entry.id}`).toBe(false)
        }
      }

      const msg = entry.message as { command?: string }
      if (entry.branch === 'Request' && msg.command) seenRequestCommands.add(msg.command)
      if (entry.branch === 'Success' && msg.command) seenSuccessCommands.add(msg.command)
    }

    expect(seenBranches).toEqual(new Set(['Request', 'Success', 'Failure', 'Channel', 'Refresh']))
    const allCommands = new Set(schema.definitions['Command']?.enum ?? [])
    expect(allCommands.size).toBe(38)
    expect(allCommands.has('select_public_account')).toBe(true)
    expect(allCommands.has('prepare_shield')).toBe(true)
    expect(allCommands.has('list_pending_requests')).toBe(true)
    expect(seenRequestCommands).toEqual(allCommands)
    expect(seenSuccessCommands).toEqual(allCommands)

    let rejected020 = 0
    let rejectedSecrets = 0

    for (const entry of corpus.rejected) {
      if (entry.category === 'version_0_2_0') rejected020 += 1
      if (entry.category === 'secret_field') rejectedSecrets += 1

      expect(validateEnvelope(entry.message), `schema should reject ${entry.id}`).toBe(false)
      for (const [branchName, guard] of Object.entries(branchGuards)) {
        expect(guard(entry.message), `standalone ${branchName} should reject ${entry.id}`).toBe(false)
      }
    }

    expect(rejected020).toBeGreaterThanOrEqual(5)
    expect(rejectedSecrets).toBeGreaterThanOrEqual(6)
  })

  it('covers RAILGUN 0.3.0 compatibility cases across protected/sample modes, signer scopes, universal/restricted addresses, eligibility, holds, fees, scanned receipts, and pre-ID recovery', async () => {
    const corpus = JSON.parse(await readFile(corpusPath, 'utf8')) as Corpus
    const acceptedIds = new Set(corpus.accepted.map(entry => entry.id))
    const rejectedIds = new Set(corpus.rejected.map(entry => entry.id))

    for (const requiredAccepted of [
      'req_create_wallet_sample',
      'req_create_wallet_protected',
      'req_import_wallet_protected_view_only_origin',
      'req_unlock_wallet_protected',
      'req_select_public_account_protected',
      'req_select_public_account_disconnect',
      'req_get_public_balances_without_spender',
      'req_prepare_shield_protected',
      'req_start_sync_eligibility_refresh',
      'req_authorize_operation_protected_public_sign',
      'req_list_operations_recovery_ref',
      'req_list_pending_requests_onboarding',
      'req_list_pending_requests_wallet_by_ref',
      'res_get_capabilities_protected_public_only',
      'res_get_capabilities_protected_private_only',
      'res_get_wallet_unlocked_universal_and_restricted',
      'res_get_public_balances_without_spender',
      'res_get_private_balances_with_eligibility',
      'res_prepare_shield_ready',
      'res_estimate_operation_broadcaster',
      'res_start_proving_full_input_hold',
      'res_list_transactions_local_and_scanned_receipts',
      'res_list_pending_requests_pre_id_and_resolved',
    ]) {
      expect(acceptedIds.has(requiredAccepted), `missing accepted fixture ${requiredAccepted}`).toBe(true)
      const entry = corpus.accepted.find(item => item.id === requiredAccepted)!
      expect(branchGuards[entry.branch](entry.message), `validator must accept ${requiredAccepted}`).toBe(true)
    }

    for (const requiredRejected of [
      'rej_v020_version_request',
      'rej_v020_version_success',
      'rej_secret_create_wallet_mnemonic',
      'rej_secret_import_wallet_private_key',
      'rej_secret_unlock_wallet_passphrase',
      'rej_secret_prepare_shield_private_key',
      'rej_secret_authorize_signature_payload',
      'rej_secret_operation_nullifiers_or_notes',
      'rej_secret_pending_request_idempotency_echo',
      'rej_legacy_untagged_unlock_interaction',
      'rej_legacy_untagged_authorize_interaction',
      'rej_private_address_universal_with_chain_id',
      'rej_private_address_restricted_missing_chain_id',
      'rej_private_address_legacy_missing_applicability',
      'rej_public_balances_without_spender_assumed_allowance',
      'rej_public_balances_with_spender_missing_allowance',
      'rej_asset_missing_contract',
      'rej_quote_missing_debits_and_deployment',
      'rej_transaction_missing_value',
    ]) {
      expect(rejectedIds.has(requiredRejected), `missing rejected fixture ${requiredRejected}`).toBe(true)
      const entry = corpus.rejected.find(item => item.id === requiredRejected)!
      expect(branchGuards[entry.branch](entry.message), `validator must reject ${requiredRejected}`).toBe(false)
    }
  })

  it('enforces the 38-command inventory, 20 reads / 18 writes, and detects drift mutations', async () => {
    const schema = JSON.parse(await readFile(schemaPath, 'utf8')) as IpcSchema
    const inventory = await readFile(inventoryPath, 'utf8')

    expect(verifyInventory(inventory, schema)).toEqual({ reads: 20, writes: 18 })

    const mutations = [
      inventory.replace('W `lock_wallet(', '`lock_wallet('),
      inventory.replace('W `select_public_account(', '`select_public_account('),
      inventory.replace('W `prepare_shield(', '`prepare_shield('),
      inventory.replace('`list_pending_requests(', 'W `list_pending_requests('),
      inventory.replace('create_wallet(setup)', 'create_wallet(name)'),
      inventory.replace('get_public_balances(scope, accountId, spender?)', 'get_public_balances(scope, accountId, spender)'),
      inventory.replace('start_sync(scope, action?)', 'start_sync(scope)'),
      inventory.replace('page/found/unresolved/notAccepted', 'page'),
      inventory.replaceAll('IPC `0.3.0`', 'IPC `0.2.0`'),
    ]

    for (const mutated of mutations) {
      expect(() => verifyInventory(mutated, schema)).toThrow()
    }
  })

  it('verifies generated types, validators, and handoff reference have zero drift and preserve history', async () => {
    const currentHandoff = await readFile(handoffPath, 'utf8')
    const currentMessages = await readFile(generatedMessagesPath, 'utf8')
    const currentValidators = await readFile(generatedValidatorsPath, 'utf8')

    expect(currentMessages).toContain('// Generated from ipc-schema.json. Do not edit.')
    expect(currentValidators).toContain('// Generated from ipc-schema.json. Do not edit.')
    expect(currentHandoff).toContain('<!-- BEGIN GENERATED IPC REFERENCE -->')
    expect(currentHandoff).toContain('<!-- END GENERATED IPC REFERENCE -->')
    expect(currentHandoff).toContain('IPC `0.3.0` covers 38 commands.')

    execFileSync(process.execPath, [join(root, 'scripts/generate-contracts.mjs'), '--check'], {
      cwd: root,
      stdio: 'pipe',
    })

    const probeScript = [
      "import { readFile } from 'node:fs/promises';",
      "import { commandReference, replaceReference } from './scripts/generate-contracts.mjs';",
      "const schema = JSON.parse(await readFile('./specs/001-privacy-wallet-frontend/contracts/ipc-schema.json', 'utf8'));",
      "const handoff = await readFile('./docs/rust-handoff.md', 'utf8');",
      "const begin = '<!-- BEGIN GENERATED IPC REFERENCE -->';",
      "const end = '<!-- END GENERATED IPC REFERENCE -->';",
      'const before = handoff.slice(0, handoff.indexOf(begin));',
      'const after = handoff.slice(handoff.indexOf(end) + end.length);',
      'const synthetic = before + begin + "\\nstale\\n" + end + after;',
      'const updated = replaceReference(synthetic, commandReference(schema));',
      'if (!updated.startsWith(before) || !updated.endsWith(after)) process.exit(2);',
      "if (!after.includes('## 2026-12-12')) process.exit(3);",
    ].join('\n')

    execFileSync(process.execPath, ['--input-type=module', '-e', probeScript], {
      cwd: root,
      stdio: 'pipe',
    })
  })

  it('rejects cross-command request and success pairings', async () => {
    const corpus = JSON.parse(await readFile(corpusPath, 'utf8')) as Corpus
    const healthSuccess = corpus.accepted.find(entry => entry.id === 'res_get_app_health_ready')?.message as Record<
      string,
      unknown
    >
    const walletSuccess = corpus.accepted.find(entry => entry.id === 'res_get_wallet_locked')?.message as Record<
      string,
      unknown
    >
    const pendingSuccess = corpus.accepted.find(
      entry => entry.id === 'res_list_pending_requests_pre_id_and_resolved',
    )?.message as Record<string, unknown>

    expect(validateSuccess({ ...healthSuccess, result: walletSuccess['result'] })).toBe(false)
    expect(validateSuccess({ ...walletSuccess, result: healthSuccess['result'] })).toBe(false)
    expect(validateSuccess({ ...pendingSuccess, command: 'list_transactions' })).toBe(false)
  })
})
