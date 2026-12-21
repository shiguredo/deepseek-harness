/**
 * Generate the Fireworks Nexus catalog from a recorded `nexus model list
 * --refresh --json` snapshot, omitting unused Nexus models and spot/flex-spot
 * routers. npm scripts and runtime never invoke the Nexus CLI; refresh the
 * recorded JSON by hand and rerun this generator.
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { getBuiltinModels } from '@earendil-works/pi-ai/providers/all'
import type { BuiltinProvider } from '@earendil-works/pi-ai/providers/all'

/** One model row in a recorded `nexus model list --json` snapshot. */
export interface NexusModel {
  /** Full Fireworks resource id, used to find the installed pi-ai model metadata. */
  readonly id: string
  /** Short id the Nexus gateway accepts and this build sends as the model id. */
  readonly shortId: string
  /** Base model whose installed catalog entry supplies protocol metadata, for a router the catalog does not list. */
  readonly baseModelId?: string
  /** Display name reported by Nexus. */
  readonly displayName: string
  /** Input token limit reported by Nexus. */
  readonly maxInputTokens: number
  /** Output token limit reported by Nexus. */
  readonly maxOutputTokens: number
  /** Whether Nexus reports image input support. */
  readonly vision: boolean
  /** Serving mode Nexus reports for this router, absent for a standard model. */
  readonly serverlessMode?: string
}

/** Recorded `nexus model list --json` snapshot. */
export interface NexusSnapshot {
  /** Where the CLI obtained the list, such as `network` or `cache`. */
  readonly source: string
  /** Time the CLI reported for the list. */
  readonly updatedAt: string
  /** Number of entries the CLI reported. */
  readonly count: number
  /** Model rows. */
  readonly models: readonly NexusModel[]
}

const FIXTURE = fileURLToPath(new URL('./fixtures/fireworks-nexus-models.json', import.meta.url))
const OUTPUT = fileURLToPath(new URL('../src/fireworks-nexus.generated.ts', import.meta.url))
/** Nexus model ids this build does not serve. */
const OMITTED_MODEL_IDS: ReadonlySet<string> = new Set([
  'auto',
  'deepseek-flash-latest',
  'deepseek-v4p1-flash',
  'deepseek-v4p1-flash-1017',
  'deepseek-v4p1-flash-1017-flex',
  'deepseek-v4p1-flash-1017-ultrafast',
])
/** Routers whose reported short id the gateway does not resolve yet; their full resource id is sent instead. */
const FULL_ID_MODELS: ReadonlySet<string> = new Set([
  'accounts/fireworks/routers/minimax-latest',
  'accounts/fireworks/routers/muse-spark-open-ultrafast',
  'accounts/fireworks/routers/kimi-k3p1-pro-flex',
  'accounts/fireworks/routers/kimi-k3p2-flash-flex',
])
/**
 * Snapshot build numbers shown as selector badges. The displayed name drops
 * the number the source listing carries, so it does not read twice.
 */
const SNAPSHOT_BADGES: Readonly<Record<string, { readonly name: string; readonly text: string }>> = {
  'deepseek-v4p1-flash-1214': { name: 'DeepSeek V4.1 Flash', text: '1214' },
  'deepseek-v4p1-flash-1214-flex': { name: 'DeepSeek V4.1 Flash Flex', text: '1214' },
  'deepseek-v4p1-flash-1214-ultrafast': { name: 'DeepSeek V4.1 Flash Ultra-fast', text: '1214' },
}
/** Flex routers whose source label is the base model's name; the selector names the serving mode. */
const FLEX_NAMES: Readonly<Record<string, string>> = {
  'glm-5p3-flex': 'GLM 5.3 Flex',
  'glm-5p3-flash-flex': 'GLM 5.3 Flash Flex',
  'accounts/fireworks/routers/kimi-k3p1-pro-flex': 'Kimi K3.1 Pro Flex',
  'accounts/fireworks/routers/kimi-k3p2-flash-flex': 'Kimi K3.2 Flash Flex',
}

const printer = ts.createPrinter()
const sourceFile = ts.createSourceFile('fireworks-nexus.generated.ts', '', ts.ScriptTarget.Latest)
const quote = (value: string): string =>
  printer.printNode(ts.EmitHint.Expression, ts.factory.createStringLiteral(value, true), sourceFile)
const numeric = (value: number): string => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '_')

/**
 * Render the generated TypeScript source for one recorded Nexus snapshot.
 * @param snapshot - recorded `nexus model list --json` output.
 * @param baseModels - ids in the installed Fireworks catalog; defaults to the installed catalog.
 * @returns the complete generated module source.
 */
export function renderFireworksNexus(
  snapshot: NexusSnapshot,
  baseModels: ReadonlySet<string> = new Set(
    getBuiltinModels('fireworks' as BuiltinProvider).map(model => model.id),
  ),
): string {
  if (!Array.isArray(snapshot.models) || snapshot.models.length === 0) {
    throw new Error('Fireworks Nexus snapshot lists no models')
  }
  if (snapshot.count !== snapshot.models.length) {
    throw new Error(`Fireworks Nexus snapshot count ${snapshot.count} disagrees with ${snapshot.models.length} models`)
  }
  if (typeof snapshot.source !== 'string' || typeof snapshot.updatedAt !== 'string') {
    throw new Error('Fireworks Nexus snapshot has no source or updatedAt')
  }
  const models = snapshot.models.filter((model) => {
    if (model.serverlessMode !== undefined && typeof model.serverlessMode !== 'string') {
      throw new Error('Fireworks Nexus snapshot contains an invalid serverlessMode')
    }
    if (OMITTED_MODEL_IDS.has(model.shortId) || OMITTED_MODEL_IDS.has(model.id)) return false
    if (model.serverlessMode === 'spot' || model.serverlessMode === 'flex-spot') return false
    return !model.shortId.endsWith('-spot') && !model.shortId.endsWith('-flex-spot')
  })
  if (models.length === 0) throw new Error('Fireworks Nexus snapshot has no usable models')
  const seen = new Set<string>()
  const rows = models.map((model) => {
    if (typeof model.id !== 'string' || typeof model.shortId !== 'string' || typeof model.displayName !== 'string') {
      throw new Error('Fireworks Nexus snapshot contains a model without string ids or display name')
    }
    if (model.id.length === 0 || model.shortId.length === 0 || model.displayName.length === 0) {
      throw new Error('Fireworks Nexus snapshot contains an empty model id or display name')
    }
    if (!Number.isInteger(model.maxInputTokens) || model.maxInputTokens <= 0
      || !Number.isInteger(model.maxOutputTokens) || model.maxOutputTokens <= 0
      || typeof model.vision !== 'boolean') {
      throw new Error(`Fireworks Nexus model "${model.shortId}" has invalid capacities or vision flag`)
    }
    const requestId = FULL_ID_MODELS.has(model.id) ? model.id : model.shortId
    const baseId = model.baseModelId !== undefined && baseModels.has(model.baseModelId) ? model.baseModelId : model.id
    const snapshot = SNAPSHOT_BADGES[requestId]
    if (seen.has(requestId)) throw new Error(`Fireworks Nexus snapshot repeats model "${requestId}"`)
    seen.add(requestId)
    const input = model.vision ? "['text', 'image']" : "['text']"
    const fields = [
      `      id: ${quote(requestId)},`,
      `      baseModelId: ${quote(baseId)},`,
      `      name: ${quote(snapshot?.name ?? FLEX_NAMES[requestId] ?? model.displayName)},`,
      ...snapshot === undefined ? [] : [`      badge: { text: ${quote(snapshot.text)}, tone: 'info' },`],
      `      contextWindow: ${numeric(model.maxInputTokens)},`,
      `      maxTokens: ${numeric(model.maxOutputTokens)},`,
      `      input: ${input},`,
    ]
    if (!baseModels.has(baseId)) {
      throw new Error(`Fireworks Nexus model "${model.shortId}" (${model.id}) is absent from the installed`
        + ' Fireworks catalog and names no installed base model; add its protocol metadata before regenerating')
    }
    return ['    {', ...fields, '    },'].join('\n')
  })
  return [
    '/**',
    ' * Generated from scripts/fixtures/fireworks-nexus-models.json.',
    ' * Run pnpm gen-fireworks-nexus; do not edit.',
    ` * Source: nexus model list --refresh --json (${snapshot.source}, ${snapshot.updatedAt}).`,
    ' * Unused Nexus models (auto and selected DeepSeek aliases/snapshots) and spot/flex-spot routers are omitted.',
    ' * Routers without a matching installed catalog entry inherit their base model\'s protocol metadata.',
    ' */',
    "import type { DerivedCatalogProvider } from './derived-catalog.ts'",
    '',
    '/** Fireworks Nexus models reported by the recorded Nexus CLI snapshot. */',
    'export const FIREWORKS_NEXUS: DerivedCatalogProvider = {',
    "  id: 'fireworks-nexus',",
    "  name: 'Fireworks Nexus',",
    "  baseProvider: 'fireworks',",
    '  models: [',
    ...rows,
    '  ],',
    '}',
    '',
  ].join('\n')
}

/**
 * Write the generated catalog, or reject a stale one without changing it.
 * @param check - validate the working file instead of writing it.
 * @param input - recorded Nexus JSON path.
 */
export function syncFireworksNexus(check: boolean, input: string = FIXTURE): void {
  const snapshot = JSON.parse(readFileSync(input, 'utf8')) as NexusSnapshot
  const source = renderFireworksNexus(snapshot)
  let current: string | undefined
  try {
    current = readFileSync(OUTPUT, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  if (current === source) return
  if (check) throw new Error('Fireworks Nexus model data is stale; run pnpm gen-fireworks-nexus')
  writeFileSync(OUTPUT, source)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  let check = false
  let input = FIXTURE
  for (let index = 0; index < args.length; index++) {
    const argument = args[index]!
    if (argument === '--check') check = true
    else if (argument === '--input') {
      const path = args[++index]
      if (path === undefined) throw new Error('--input requires a recorded nexus model list JSON path')
      input = resolve(path)
    } else throw new Error(`Unknown option: ${argument}`)
  }
  syncFireworksNexus(check, input)
  console.log(check ? 'Fireworks Nexus model data matches the recorded snapshot.' : 'Fireworks Nexus model data generated.')
}
