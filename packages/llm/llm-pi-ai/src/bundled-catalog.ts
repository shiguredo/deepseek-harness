/**
 * Provider routes this adapter ships knowledge of that pi-ai's installed
 * catalog does not describe.
 *
 * pi-ai's catalog is the authoritative answer for every provider it ships, and
 * a route it describes keeps using that answer. A provider pi-ai has never
 * heard of gets nothing from it, which leaves facts configuration cannot
 * recover on its own: the endpoint, each model's capacities, and its reasoning
 * levels. Without them such a route falls back to the adapter's generic
 * defaults — a context window that under-reports a much larger model, and no
 * reasoning levels at all — because a model listing reports neither, and
 * neither is a deployment's choice.
 *
 * This is catalog *data*, not a pi-ai `Provider`: nothing here is executed, and
 * no bundled route carries a login. It answers the same questions
 * {@link catalogModels} answers for an installed route, so every consumer keeps
 * one resolution path. A model this catalog does not name still resolves from
 * its own configuration against the route's `defaultContextWindow` and
 * `defaultMaxTokens`, exactly as a hand-declared route always has, and a route
 * a deployment repoints at another protocol keeps using its configuration.
 *
 * @module dsh-llm-pi-ai/bundled-catalog
 */

import type { LlmModelBadge } from '@deepseek-ai/dsh-llm'
import type { Api, Model, ModelCost, ModelThinkingLevel, ThinkingLevelMap } from '@earendil-works/pi-ai'
import type { PiAiPeakDay } from './peak.ts'

/**
 * The reasoning levels a bundled model may offer, in pi-ai's escalation order.
 *
 * A model's `/api/show` entry reports a narrower set, but that set describes
 * the level the model likes rather than what a request may name: the endpoint
 * accepts every level here on every reasoning model and maps each onto that
 * model's own thinking budget, so offering only the reported subset would
 * withhold levels that measurably change how much the model thinks.
 */
const REASONING_LEVELS: readonly ModelThinkingLevel[] = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

/**
 * The wire value that stops a model whose endpoint honours it. Ollama's
 * reasoning parameter is `none` rather than an absent field, because omitting
 * it selects the model's own default — which is thinking for every model here.
 */
const OFF_WIRE_VALUE = 'none'

/**
 * The thinking-level map for one reasoning model.
 *
 * Every level carries its own wire spelling and every level the model cannot be
 * asked for is pinned to `null`, because pi-ai's own defaulting is asymmetric —
 * an absent key means "supported" for the five base levels but "unsupported"
 * for `xhigh`/`max`. `off` is the one level with a model-dependent answer: a
 * model whose endpoint keeps reasoning whatever it is asked declares `off:
 * null`, which both withholds the level and makes pi-ai drop the reasoning
 * field entirely, so the control never claims something the model does not do.
 *
 * The pinned null matters beyond the control: pi-ai renders the reasoning field
 * from this map when a request names no level, so a model with a working `off`
 * sends the value that suppresses thinking and one without it sends nothing.
 * @param supportsOff - whether asking this model for `off` actually stops it from reasoning.
 * @returns the map pi-ai's level selection and request rendering read.
 */
function reasoningLevels(supportsOff: boolean): ThinkingLevelMap {
  const map: ThinkingLevelMap = {}
  for (const level of REASONING_LEVELS) {
    if (level !== 'off') map[level] = level
  }
  map.off = supportsOff ? OFF_WIRE_VALUE : null
  return map
}

/**
 * The published peak-pricing window of one bundled model, stated the way the
 * provider publishes it.
 */
export interface BundledPeakWindow {
  /** Inclusive local start as `HH:mm`. */
  readonly from: string
  /** Exclusive local end as `HH:mm`; earlier than {@link from} crosses midnight. */
  readonly to: string
  /** IANA zone the provider states the window in. */
  readonly timeZone: string
  /** Local weekdays the window applies to, counted from the day it starts. */
  readonly days: readonly PiAiPeakDay[]
}

/** One bundled model: the facts no endpoint reports about itself. */
export interface BundledModel {
  /** Model id sent to the provider and accepted by configuration. */
  readonly id: string
  /** Display name for selectors. */
  readonly name: string
  /**
   * Snapshot label shown beside the model name in selectors, stated the way
   * the provider publishes it for its own listing. Absent for a model whose
   * snapshot has no label.
   */
  readonly badge?: LlmModelBadge
  /** Maximum combined request and response context in tokens. */
  readonly contextWindow: number
  /**
   * Output cap for the model: the value a request that names no `max_tokens`
   * is sent with, and the capability a configuration entry of the same id
   * inherits. It never exceeds what the endpoint accepts, because it rejects a
   * larger value outright and the session could then never complete another
   * request.
   */
  readonly maxTokens: number
  /** Request modalities the model accepts. */
  readonly input: readonly ('text' | 'image')[]
  /** Whether the model produces reasoning output. */
  readonly reasoning: boolean
  /** Whether asking for `off` stops this model from reasoning; only meaningful when {@link reasoning}. */
  readonly supportsOff: boolean
  /**
   * Peak-pricing window the provider bills this model at peak in. Absent when
   * the provider prices the model the same all day. A price policy is not a
   * deployment preference, so the period ships with the catalog and
   * configuration names only the destination it routes to.
   */
  readonly peakWindow?: BundledPeakWindow
}

/** One bundled provider route and the models it serves. */
export interface BundledProvider {
  /** Provider route key, matching the settings dict key. */
  readonly id: string
  /** Display name for selectors and configuration surfaces. */
  readonly name: string
  /** Endpoint every model on the route is served from, unless a profile repoints it. */
  readonly baseURL: string
  /** Wire protocol every model on the route speaks. */
  readonly api: Api
  /** The route's models, in directory order. */
  readonly models: readonly BundledModel[]
}

/**
 * Ollama Cloud.
 *
 * `contextWindow` and `input` come from `/api/show`
 * (`<architecture>.context_length` and `capabilities`). `reasoning` and
 * `supportsOff` come from the provider's own `thinking.values`, which names
 * `false` exactly when thinking can be turned off — measuring "does a reasoning
 * item come back" is not a substitute, because a model that thinks always
 * simply stops reporting the item when asked for `off` while still thinking.
 *
 * `maxTokens` is the model's own output maximum. A vendor-published cap wins
 * where one exists; otherwise the entry carries the ceiling Ollama's Responses
 * endpoint names when a request asks for more, or the largest `max_tokens` the
 * endpoint accepts when it names none, which is safe but can overstate the
 * model's real limit.
 *
 * `clef:27b` and `clef-2:35b-a3b` serve the decision endpoint, which answers
 * typed questions rather than chat completions, so no entry describes them.
 * The untagged `deepseek-v4.1-flash` alias names the same weights as the two
 * pinned snapshots, so the snapshots are the selectable Flash entries.
 */
/**
 * The hours Ollama Cloud bills at peak: 12:00-18:00 UTC on weekdays. Every other
 * hour, and the whole of Saturday and Sunday in UTC, bills at the off-peak
 * rate. Only the models that publish an off-peak rate carry this window.
 */
const OLLAMA_PEAK: BundledPeakWindow = {
  from: '12:00',
  to: '18:00',
  timeZone: 'UTC',
  days: ['mon', 'tue', 'wed', 'thu', 'fri'],
}

const OLLAMA_CLOUD: BundledProvider = {
  id: 'ollama-cloud',
  name: 'Ollama Cloud',
  baseURL: 'https://ollama.com/v1',
  api: 'openai-responses',
  models: [
    { id: 'beam', name: 'Beam', contextWindow: 1_048_576, maxTokens: 131_072, input: ['text'], reasoning: true, supportsOff: false },
    { id: 'deepseek-v4.1-flash:1017', name: 'DeepSeek-V4.1-Flash', badge: { text: '1017', tone: 'info' }, contextWindow: 1_048_576, maxTokens: 393_216, input: ['text', 'image'], reasoning: true, supportsOff: true, peakWindow: OLLAMA_PEAK },
    { id: 'deepseek-v4.1-flash:1214', name: 'DeepSeek-V4.1-Flash', badge: { text: '1214', tone: 'info' }, contextWindow: 1_048_576, maxTokens: 393_216, input: ['text', 'image'], reasoning: true, supportsOff: true, peakWindow: OLLAMA_PEAK },
    { id: 'deepseek-v4-pro:0813', name: 'DeepSeek V4 Pro', contextWindow: 1_048_576, maxTokens: 393_216, input: ['text'], reasoning: true, supportsOff: true, peakWindow: OLLAMA_PEAK },
    { id: 'ergo', name: 'Ergo', contextWindow: 1_048_576, maxTokens: 131_072, input: ['text'], reasoning: true, supportsOff: false },
    { id: 'gemma4:31b', name: 'Gemma 4 31B', contextWindow: 262_144, maxTokens: 262_144, input: ['text', 'image'], reasoning: true, supportsOff: true },
    { id: 'glm-5.2', name: 'GLM 5.2', contextWindow: 1_048_576, maxTokens: 131_072, input: ['text'], reasoning: true, supportsOff: true },
    { id: 'glm-5.3', name: 'GLM 5.3', contextWindow: 1_048_576, maxTokens: 131_072, input: ['text'], reasoning: true, supportsOff: false },
    { id: 'glm-5.3-flash', name: 'GLM 5.3 Flash', contextWindow: 1_048_576, maxTokens: 131_072, input: ['text', 'image'], reasoning: true, supportsOff: false },
    { id: 'glm-5.4', name: 'GLM 5.4', contextWindow: 1_048_576, maxTokens: 131_072, input: ['text', 'image'], reasoning: true, supportsOff: false },
    { id: 'gpt-oss:120b', name: 'GPT-OSS 120B', contextWindow: 131_072, maxTokens: 131_072, input: ['text'], reasoning: true, supportsOff: false },
    { id: 'gpt-oss:20b', name: 'GPT-OSS 20B', contextWindow: 131_072, maxTokens: 131_072, input: ['text'], reasoning: true, supportsOff: false },
    { id: 'hy4', name: 'Hy4', contextWindow: 1_048_576, maxTokens: 131_072, input: ['text', 'image'], reasoning: true, supportsOff: true },
    { id: 'inkling-2-small', name: 'Inkling 2 Small', contextWindow: 1_048_576, maxTokens: 131_072, input: ['text', 'image'], reasoning: true, supportsOff: true },
    { id: 'kimi-k2.6', name: 'Kimi K2.6', contextWindow: 262_144, maxTokens: 262_144, input: ['text', 'image'], reasoning: true, supportsOff: true },
    { id: 'kimi-k2.7-code', name: 'Kimi K2.7 Code', contextWindow: 262_144, maxTokens: 262_144, input: ['text', 'image'], reasoning: true, supportsOff: true },
    { id: 'kimi-k3', name: 'Kimi K3', contextWindow: 1_048_576, maxTokens: 1_048_576, input: ['text', 'image'], reasoning: true, supportsOff: true },
    { id: 'kimi-k3.1-pro', name: 'Kimi K3.1 Pro', contextWindow: 1_048_576, maxTokens: 1_048_576, input: ['text', 'image'], reasoning: true, supportsOff: true },
    { id: 'kimi-k3.2-flash', name: 'Kimi K3.2 Flash', contextWindow: 1_048_576, maxTokens: 1_048_576, input: ['text', 'image'], reasoning: true, supportsOff: true },
    { id: 'mimo-v2.6-flash', name: 'MiMo V2.6 Flash', contextWindow: 1_048_576, maxTokens: 131_072, input: ['text', 'image'], reasoning: true, supportsOff: true },
    { id: 'mimo-v2.6-pro', name: 'MiMo V2.6 Pro', contextWindow: 1_048_576, maxTokens: 131_072, input: ['text', 'image'], reasoning: true, supportsOff: true },
    { id: 'minimax-m3', name: 'MiniMax M3', contextWindow: 512_000, maxTokens: 131_072, input: ['text', 'image'], reasoning: true, supportsOff: true },
    { id: 'minimax-m3.1-flash', name: 'MiniMax M3.1 Flash', contextWindow: 1_000_000, maxTokens: 524_288, input: ['text', 'image'], reasoning: true, supportsOff: true },
    { id: 'mistral-large-4', name: 'Mistral Large 4', contextWindow: 1_048_576, maxTokens: 262_144, input: ['text', 'image'], reasoning: true, supportsOff: false },
    { id: 'muse-spark-open', name: 'Muse Spark Open', contextWindow: 1_048_576, maxTokens: 1_048_576, input: ['text', 'image'], reasoning: true, supportsOff: true },
    { id: 'nemotron-3-super', name: 'Nemotron 3 Super', contextWindow: 262_144, maxTokens: 65_536, input: ['text'], reasoning: true, supportsOff: true },
    { id: 'nemotron-3-ultra', name: 'Nemotron 3 Ultra', contextWindow: 262_144, maxTokens: 65_536, input: ['text'], reasoning: true, supportsOff: true },
    { id: 'nemotron-3.5-super', name: 'Nemotron 3.5 Super', contextWindow: 262_144, maxTokens: 65_536, input: ['text', 'image'], reasoning: true, supportsOff: true },
  ],
}

/**
 * Akamai Inference.
 *
 * The service publishes an OpenAI-compatible Chat Completions API at this
 * endpoint and documents each model's inputs and limits on its model pages.
 * The Dec 21, 2026 retirement removed DeepSeek-V4-Flash-0731,
 * DeepSeek V4 Pro 0813 and NVIDIA Nemotron 3 Ultra; entries here are the chat
 * models the service lists after it. Qwen3-Embedding-8B is embedding-only and
 * is not a chat model. `maxTokens` is the output limit the service's
 * chat-completions endpoint reports for each model.
 */
const AKAMAI_INFERENCE: BundledProvider = {
  id: 'akamai',
  name: 'Akamai Inference',
  baseURL: 'https://api.akamai-inference.com/v1',
  api: 'openai-completions',
  models: [
    { id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', contextWindow: 1_048_576, maxTokens: 384_000, input: ['text', 'image'], reasoning: true, supportsOff: true },
    { id: 'deepseek-v4.1-flash-1017', name: 'DeepSeek V4.1 Flash 1017', contextWindow: 1_048_576, maxTokens: 262_144, input: ['text', 'image'], reasoning: true, supportsOff: true },
    { id: 'gemma-4-26b-a4b-it', name: 'Gemma 4 26B A4B IT', contextWindow: 262_144, maxTokens: 32_768, input: ['text', 'image'], reasoning: true, supportsOff: true },
    { id: 'glm-5.3', name: 'GLM-5.3', contextWindow: 1_048_576, maxTokens: 128_000, input: ['text'], reasoning: true, supportsOff: false },
    { id: 'glm-5.3-flash', name: 'GLM-5.3-Flash', contextWindow: 1_048_576, maxTokens: 128_000, input: ['text', 'image'], reasoning: true, supportsOff: false },
    { id: 'gpt-oss-120b', name: 'GPT OSS 120B', contextWindow: 131_072, maxTokens: 131_072, input: ['text'], reasoning: true, supportsOff: false },
    { id: 'kimi-k3', name: 'Kimi K3', contextWindow: 1_048_576, maxTokens: 262_144, input: ['text', 'image'], reasoning: true, supportsOff: false },
    { id: 'kimi-k3.1-pro', name: 'Kimi K3.1 Pro', contextWindow: 1_048_576, maxTokens: 1_048_576, input: ['text', 'image'], reasoning: true, supportsOff: false },
    { id: 'nvidia-nemotron-3.5-super-vl', name: 'NVIDIA Nemotron 3.5 Super VL', contextWindow: 1_048_576, maxTokens: 1_048_576, input: ['text', 'image'], reasoning: true, supportsOff: true },
    { id: 'qwen3-5-9b', name: 'Qwen3.5 9B', contextWindow: 262_144, maxTokens: 81_920, input: ['text', 'image'], reasoning: true, supportsOff: true },
    { id: 'qwen3-8-27b', name: 'Qwen3.8-27B', contextWindow: 262_144, maxTokens: 131_072, input: ['text', 'image'], reasoning: true, supportsOff: true },
  ],
}

/** Every bundled route. Configuration surfaces sort the merged catalog, so this order only fixes which routes exist. */
export const BUNDLED_PROVIDERS: readonly BundledProvider[] = [OLLAMA_CLOUD, AKAMAI_INFERENCE]

/** Bundled routes by id. */
const BY_ID: ReadonlyMap<string, BundledProvider> = new Map(BUNDLED_PROVIDERS.map(entry => [entry.id, entry]))

/**
 * The published peak window of one bundled model.
 * @param provider - provider route key.
 * @param model - model id on that route.
 * @returns the window, or `undefined` when this build ships none for that model.
 */
export function bundledPeakWindow(provider: string, model: string): BundledPeakWindow | undefined {
  return BY_ID.get(provider)?.models.find(entry => entry.id === model)?.peakWindow
}

/**
 * The selector badge of one bundled model.
 * @param provider - provider route key.
 * @param model - model id on that route.
 * @returns the badge, or `undefined` when this build ships none for that model.
 */
export function bundledBadge(provider: string, model: string): LlmModelBadge | undefined {
  return BY_ID.get(provider)?.models.find(entry => entry.id === model)?.badge
}

/**
 * One bundled route, when this build ships knowledge of it.
 * @param provider - provider route key.
 * @returns the bundled route, or `undefined` when nothing bundles that key.
 */
export function bundledProvider(provider: string): BundledProvider | undefined {
  return BY_ID.get(provider)
}

/**
 * The pricing stand-in for a bundled model. The harness reports no spend and
 * reads no rate, so this states the absence of a fact rather than a zero price.
 */
const NO_COST: ModelCost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

/**
 * One bundled model as a pi-ai `Model` descriptor, shaped like the entries
 * {@link catalogModels} returns so every consumer above resolves both the same
 * way. The provider and endpoint are stamped here rather than stored, because
 * those follow the route key configuration chose.
 * @param provider - provider route key to stamp on the model.
 * @param bundle - the bundled route the model belongs to.
 * @param entry - the bundled model entry.
 * @returns the model descriptor.
 */
export function bundledModel(provider: string, bundle: BundledProvider, entry: BundledModel): Model<Api> {
  return {
    id: entry.id,
    name: entry.name,
    api: bundle.api,
    provider,
    baseUrl: bundle.baseURL,
    reasoning: entry.reasoning,
    ...entry.reasoning ? { thinkingLevelMap: reasoningLevels(entry.supportsOff) } : {},
    input: [...entry.input],
    cost: NO_COST,
    contextWindow: entry.contextWindow,
    maxTokens: entry.maxTokens,
  }
}
