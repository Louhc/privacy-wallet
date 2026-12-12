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

  if (rows.length !== 35 || names.length !== 35 || new Set(names).size !== 35) {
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
    if (index[kind].size !== 35) {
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

  if (reads !== 19 || writes !== 16) {
    throw new Error(`Expected 19 reads and 16 writes, got ${reads}/${writes}`)
  }

  return { reads, writes }
}

describe('IPC 0.2.0 schema, inventory, corpus, and generated drift checks', () => {
  it('validates every accepted and rejected corpus message against schema and standalone validators', async () => {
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

    expect(corpus.version).toBe('0.2.0')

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
    expect(seenRequestCommands).toEqual(allCommands)
    expect(seenSuccessCommands).toEqual(allCommands)

    for (const entry of corpus.rejected) {
      expect(validateEnvelope(entry.message), `schema should reject ${entry.id}`).toBe(false)
      for (const [branchName, guard] of Object.entries(branchGuards)) {
        expect(guard(entry.message), `standalone ${branchName} should reject ${entry.id}`).toBe(false)
      }
    }
  })

  it('enforces the 35-command inventory, 19 reads / 16 writes, and detects drift mutations', async () => {
    const schema = JSON.parse(await readFile(schemaPath, 'utf8')) as IpcSchema
    const inventory = await readFile(inventoryPath, 'utf8')

    expect(verifyInventory(inventory, schema)).toEqual({ reads: 19, writes: 16 })

    const mutations = [
      inventory.replace('W `lock_wallet(', '`lock_wallet('),
      inventory.replace('create_wallet(setup)', 'create_wallet(name)'),
      inventory.replace('import_wallet(importChoice, scanOrigin?)', 'import_wallet(importChoice, scanOrigin)'),
      inventory.replace('page/found/unresolved/notAccepted', 'page'),
      inventory.replace('IPC `0.2.0`', 'IPC `0.1.0`'),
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

    // Verify deterministic zero-drift check via the generator in Node
    execFileSync(process.execPath, [join(root, 'scripts/generate-contracts.mjs'), '--check'], {
      cwd: root,
      stdio: 'pipe',
    })

    // Verify history preservation on regeneration without mutating the workspace file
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

    expect(validateSuccess({ ...healthSuccess, result: walletSuccess['result'] })).toBe(false)
    expect(validateSuccess({ ...walletSuccess, result: healthSuccess['result'] })).toBe(false)
  })
})
