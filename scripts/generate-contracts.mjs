import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import Ajv from 'ajv'
import addFormats from 'ajv-formats'
import standaloneCode from 'ajv/dist/standalone/index.js'
import { build } from 'esbuild'

const root = join(import.meta.dirname, '..')
const schemaPath = join(root, 'specs/001-privacy-wallet-frontend/contracts/ipc-schema.json')
const handoffPath = join(root, 'docs/rust-handoff.md')
const generated = join(root, 'src/backend/generated')
const banner = '// Generated from ipc-schema.json. Do not edit.'
const begin = '<!-- BEGIN GENERATED IPC REFERENCE -->'
const end = '<!-- END GENERATED IPC REFERENCE -->'

function refName({ $ref }) {
  const match = /^#\/definitions\/(\w+)$/.exec($ref)
  if (!match) throw new Error('Expected a local definition reference.')
  return match[1]
}

function fields(shape) {
  return Object.keys(shape.properties)
    .map(key => key + (shape.required.includes(key) ? '' : '?')).join(', ')
}

export function commandReference({ definitions: defs }) {
  const names = defs.Command.enum
  function byCommand(kind) {
    const index = new Map()
    for (const ref of defs[kind].oneOf) {
      const shape = defs[refName(ref)]
      const name = shape.properties.command.const
      if (!names.includes(name) || index.has(name)) throw new Error(`Invalid ${kind} branch.`)
      index.set(name, shape)
    }
    if (index.size !== names.length) throw new Error(`Incomplete ${kind} union.`)
    return index
  }

  function resultLabel(shape) {
    if (shape.$ref) return refName(shape)
    if (shape.oneOf) {
      return shape.oneOf.map(branch => {
        const variant = branch.$ref ? defs[refName(branch)] : branch
        return variant.oneOf ? resultLabel(variant) : variant.properties.kind.const
      }).join('/')
    }
    if (shape.properties.items) return `Page<${refName(shape.properties.items.items)}>`
    return fields(shape)
  }

  const requests = byCommand('Request')
  const results = byCommand('Success')
  const rows = names.map(name => {
    const request = requests.get(name)
    const keyed = request.required.includes('idempotencyKey')
    if (keyed !== Object.hasOwn(request.properties, 'idempotencyKey')) {
      throw new Error('A write key must be required.')
    }
    const args = fields(request.properties.args)
    const result = resultLabel(results.get(name).properties.result)
    return `| ${keyed ? 'Write' : 'Read'} | \`${name}(${args})\` | \`${result}\` |`
  })

  return [
    `IPC \`${defs.Version.const}\` covers ${names.length} commands. A trailing \`?\` marks an optional field.`,
    'Writes require an envelope `idempotencyKey`. Any command can return `Failure`.',
    '',
    '| Access | Command and arguments | Success result |',
    '| --- | --- | --- |',
    ...rows,
  ].join('\n')
}

export function replaceReference(text, reference) {
  const start = text.indexOf(begin)
  const stop = text.indexOf(end)
  if (start < 0 || stop < start + begin.length ||
      start !== text.lastIndexOf(begin) || stop !== text.lastIndexOf(end)) {
    throw new Error('Expected exactly one ordered pair of IPC reference markers.')
  }
  const eol = text.startsWith('\r\n', start + begin.length) ? '\r\n' : '\n'
  return text.slice(0, start + begin.length) + eol + reference.replaceAll('\n', eol)
    + eol + text.slice(stop)
}

export async function validators(schema) {
  const ajv = new Ajv({
    strict: true, inlineRefs: false, code: { source: true, esm: true },
    coerceTypes: false, useDefaults: false, removeAdditional: false,
  })
  addFormats(ajv, { mode: 'full' })
  ajv.addSchema(schema, 'wallet')
  const branches = schema.oneOf.map(refName)
  const exports = Object.fromEntries(schema.oneOf.map(ref => [
    'validate' + refName(ref), 'wallet' + ref.$ref,
  ]))
  // Standalone code still requires CommonJS helpers for dates, length and
  // equality. Bundle these at generation time for a CSP-safe browser module.
  const bundle = await build({
    stdin: { contents: standaloneCode(ajv, exports), resolveDir: root },
    absWorkingDir: root, platform: 'browser', target: 'es2022', bundle: true,
    format: 'iife', globalName: 'compiled', minify: true, write: false,
  })
  const guards = branches.map(name =>
    `export const validate${name} = (value: unknown): value is ${name} => compiled.validate${name}(value)`)
  return [
    '// @ts-nocheck - machine-generated Ajv JavaScript',
    banner,
    `import type { ${branches.join(', ')} } from './messages'`,
    bundle.outputFiles[0].text.trim(),
    ...guards, '',
  ].join('\n')
}

async function generate(check) {
  const schema = JSON.parse(await readFile(schemaPath, 'utf8'))
  const original = await readFile(handoffPath, 'utf8')
  const handoff = replaceReference(original, commandReference(schema))
  const { compile } = await import('json-schema-to-typescript')
  const messages = await compile(JSON.parse(JSON.stringify(schema)), schema.title, {
    bannerComment: banner, additionalProperties: false, unreachableDefinitions: true,
    ignoreMinAndMaxItems: true, style: { endOfLine: 'lf' },
  })
  const files = new Map([
    [join(generated, 'messages.ts'), messages],
    [join(generated, 'validators.ts'), await validators(schema)],
    [handoffPath, handoff],
  ])

  if (check) {
    for (const [file, expected] of files) {
      const current = await readFile(file, 'utf8')
      if (current.replaceAll('\r\n', '\n') !== expected.replaceAll('\r\n', '\n')) {
        throw new Error(`Generated file is stale: ${file}`)
      }
    }
    return
  }

  await mkdir(generated, { recursive: true })
  for (const [file, text] of files) await writeFile(file, text)
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  if (args.length > 1 || (args.length && args[0] !== '--check')) {
    throw new Error('Usage: node scripts/generate-contracts.mjs [--check]')
  }
  await generate(args[0] === '--check')
}
