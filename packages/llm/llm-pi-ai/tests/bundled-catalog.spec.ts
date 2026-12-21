/**
 * Bundled-catalog behavior: a route pi-ai does not ship still resolves its
 * endpoint, capacities, and reasoning levels from the data this build carries,
 * while every configured field keeps winning over it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import * as LlmPiAi from '@deepseek-ai/dsh-llm-pi-ai'
import { resolveProfiles } from '../src/config.ts'
import { BUNDLED_PROVIDERS, bundledModel, bundledProvider } from '../src/bundled-catalog.ts'
import { assemble } from './assemble.ts'
import { memoryAuth } from './auth-double.ts'
import { closeMockServers, mockServer } from './mock-server.ts'

const KEY_ENV = 'PI_TEST_KEY'

beforeEach(() => {
  vi.stubEnv(KEY_ENV, 'test-key')
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await closeMockServers()
})

/** A context with the runtime mounted, for `listModels`/`resolveModelInfo` reads. */
async function harness(profiles: LlmPiAi.Options): Promise<Context> {
  const ctx = new Context()
  await ctx.use(LlmRuntime)
  await ctx.use(LlmPiAi, profiles)
  return ctx
}

describe('bundled catalog', () => {
  it('describes a route pi-ai does not ship, with its own endpoint and protocol', () => {
    const resolved = resolveProfiles({ 'ollama-cloud': { apiKeyEnv: KEY_ENV } }).get('ollama-cloud')!

    expect(resolved.catalogError).toBeUndefined()
    expect(resolved.modelErrors.size).toBe(0)
    expect(resolved.api).toBe('openai-responses')
    expect(resolved.baseURL).toBe('https://ollama.com/v1')
    expect(resolved.piProvider?.id).toBe('ollama-cloud')
  })

  it('describes Akamai Inference with its endpoint, protocol and current chat models', () => {
    const resolved = resolveProfiles({ akamai: { apiKeyEnv: KEY_ENV } }).get('akamai')!

    expect(resolved.catalogError).toBeUndefined()
    expect(resolved.modelErrors.size).toBe(0)
    expect(resolved.api).toBe('openai-completions')
    expect(resolved.baseURL).toBe('https://api.akamai-inference.com/v1')
    expect(resolved.piProvider?.id).toBe('akamai')
    expect(resolved.piProvider?.getModels().map(model => model.id)).toEqual([
      'deepseek-v4.1-flash',
      'deepseek-v4.1-flash-1017',
      'gemma-4-26b-a4b-it',
      'glm-5.3',
      'glm-5.3-flash',
      'gpt-oss-120b',
      'kimi-k3',
      'kimi-k3.1-pro',
      'nvidia-nemotron-3.5-super-vl',
      'qwen3-5-9b',
      'qwen3-8-27b',
    ])
  })

  it('serves Akamai models with their documented capacities and reasoning controls', async () => {
    const ctx = await harness({ providers: { akamai: { apiKeyEnv: KEY_ENV } } })
    const deepseek = await ctx.llm.resolveModelInfo('akamai', 'deepseek-v4.1-flash-1017')
    expect(deepseek.name).toBe('DeepSeek V4.1 Flash 1017')
    expect(deepseek.context?.contextWindow).toBe(1_048_576)
    expect(deepseek.inputModalities).toEqual(['text', 'image'])
    expect(deepseek.reasoning?.efforts.map(effort => effort.id)).toContain('off')

    const kimi = await ctx.llm.resolveModelInfo('akamai', 'kimi-k3.1-pro')
    expect(kimi.context?.contextWindow).toBe(1_048_576)
    expect(kimi.reasoning?.efforts.map(effort => effort.id)).not.toContain('off')

    const resolved = resolveProfiles({ akamai: { apiKeyEnv: KEY_ENV } }).get('akamai')!
    const outputLimits: Readonly<Record<string, number>> = {
      'deepseek-v4.1-flash': 384_000,
      'deepseek-v4.1-flash-1017': 262_144,
      'gemma-4-26b-a4b-it': 32_768,
      'glm-5.3': 128_000,
      'glm-5.3-flash': 128_000,
      'gpt-oss-120b': 131_072,
      'kimi-k3': 262_144,
      'kimi-k3.1-pro': 1_048_576,
      'nvidia-nemotron-3.5-super-vl': 1_048_576,
      'qwen3-5-9b': 81_920,
      'qwen3-8-27b': 131_072,
    }
    for (const [id, maxTokens] of Object.entries(outputLimits)) {
      expect(resolved.piProvider?.getModels().find(model => model.id === id)?.maxTokens, id).toBe(maxTokens)
    }
    expect(resolved.piProvider?.getModels().find(model => model.id === 'glm-5.3-flash')).toMatchObject({
      contextWindow: 1_048_576,
      input: ['text', 'image'],
    })
    expect(resolved.piProvider?.getModels().find(model => model.id === 'gpt-oss-120b')).toMatchObject({
      contextWindow: 131_072,
      maxTokens: 131_072,
      input: ['text'],
    })
    // The service retired these on Dec 21, 2026 and does not serve the embedding model as chat.
    const listed = await ctx.llm.listModels('akamai')
    for (const retired of [
      'deepseek-v4-flash-0731',
      'deepseek-v4-pro-0813',
      'nvidia-nemotron-3-ultra',
      'qwen3-embedding-8b',
    ]) expect(listed.map(model => model.id)).not.toContain(retired)
  })

  it('serves the bundled models with their real capacities instead of the route defaults', async () => {
    const ctx = await harness({ providers: { 'ollama-cloud': { apiKeyEnv: KEY_ENV } } })
    const models = await ctx.llm.listModels('ollama-cloud')

    expect(models.map(model => model.id)).toContain('deepseek-v4.1-flash:1017')
    expect(models.map(model => model.id)).toContain('deepseek-v4.1-flash:1214')
    expect(models.map(model => model.id)).toContain('kimi-k3')
  })

  it('serves the 1214 snapshot beside the pinned 1017 build', async () => {
    const ctx = await harness({ providers: { 'ollama-cloud': { apiKeyEnv: KEY_ENV } } })
    const info = await ctx.llm.resolveModelInfo('ollama-cloud', 'deepseek-v4.1-flash:1214')

    expect(info.name).toBe('DeepSeek-V4.1-Flash')
    expect(info.badge).toBeUndefined()
    expect(info.context?.contextWindow).toBe(1_048_576)
    expect(info.inputModalities).toEqual(['text', 'image'])
    expect(info.reasoning?.efforts.map(effort => effort.id)).toContain('off')

    const resolved = resolveProfiles({ 'ollama-cloud': { apiKeyEnv: KEY_ENV } }).get('ollama-cloud')!
    const model = resolved.piProvider?.getModels().find(entry => entry.id === 'deepseek-v4.1-flash:1214')
    expect(model?.maxTokens).toBe(393_216)
    const listed = await ctx.llm.listModels('ollama-cloud')
    expect(listed.map(entry => entry.id)).toContain('deepseek-v4.1-flash:1017')
    expect(listed.find(entry => entry.id === 'deepseek-v4.1-flash:1017')?.badge)
      .toEqual({ text: '1017', tone: 'info' })
    expect(listed.find(entry => entry.id === 'deepseek-v4.1-flash:1214')?.badge)
      .toEqual({ text: '1214', tone: 'info' })
  })

  it('serves the pinned 1017 build under DeepSeek\'s own name and no untagged entry', async () => {
    const ctx = await harness({ providers: { 'ollama-cloud': { apiKeyEnv: KEY_ENV } } })
    const info = await ctx.llm.resolveModelInfo('ollama-cloud', 'deepseek-v4.1-flash:1017')

    expect(info.name).toBe('DeepSeek-V4.1-Flash')
    expect(info.context?.contextWindow).toBe(1_048_576)
    expect(info.inputModalities).toEqual(['text', 'image'])
    expect(info.reasoning?.efforts.map(effort => effort.id)).toContain('off')

    const resolved = resolveProfiles({ 'ollama-cloud': { apiKeyEnv: KEY_ENV } }).get('ollama-cloud')!
    const model = resolved.piProvider?.getModels().find(entry => entry.id === 'deepseek-v4.1-flash:1017')
    expect(model?.maxTokens).toBe(393_216)
    // The pinned tag is the route's Flash entry: a deployment goes through one
    // selectable model rather than two names for the same weights.
    expect((await ctx.llm.listModels('ollama-cloud')).map(entry => entry.id))
      .not.toContain('deepseek-v4.1-flash')
  })

  it('reports the model context window rather than the 262,144 route default', async () => {
    const ctx = await harness({ providers: { 'ollama-cloud': { apiKeyEnv: KEY_ENV } } })
    const info = await ctx.llm.resolveModelInfo('ollama-cloud', 'deepseek-v4.1-flash:1017')

    expect(info.context?.contextWindow).toBe(1_048_576)
    expect(info.inputModalities).toEqual(['text', 'image'])
  })

  it('carries the model output maximum the endpoint accepts', () => {
    const resolved = resolveProfiles({ 'ollama-cloud': { apiKeyEnv: KEY_ENV } }).get('ollama-cloud')!
    const model = resolved.piProvider?.getModels().find(entry => entry.id === 'deepseek-v4.1-flash:1017')

    expect(model?.maxTokens).toBe(393_216)
  })

  it('offers reasoning levels for a reasoning model', async () => {
    const ctx = await harness({ providers: { 'ollama-cloud': { apiKeyEnv: KEY_ENV } } })
    const info = await ctx.llm.resolveModelInfo('ollama-cloud', 'deepseek-v4.1-flash:1017')

    expect(info.reasoning?.efforts.map(effort => effort.id)).toEqual([
      'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max',
    ])
  })

  it('withholds the off level from a model whose endpoint keeps thinking', async () => {
    const ctx = await harness({ providers: { 'ollama-cloud': { apiKeyEnv: KEY_ENV } } })
    const info = await ctx.llm.resolveModelInfo('ollama-cloud', 'gpt-oss:20b')

    expect(info.reasoning?.efforts.map(effort => effort.id)).not.toContain('off')
    expect(info.reasoning?.efforts.map(effort => effort.id)).toContain('high')
  })

  it('omits thinking levels for a bundled entry that does not reason', () => {
    const bundle = bundledProvider('ollama-cloud')!
    const descriptor = bundledModel('ollama-cloud', bundle, {
      id: 'plain-completion', name: 'Plain Completion', contextWindow: 8_192, maxTokens: 1_024,
      input: ['text'] as const, reasoning: false, supportsOff: false,
    })

    expect(descriptor.thinkingLevelMap).toBeUndefined()
  })

  it('lets configuration correct a bundled capacity', async () => {
    const ctx = await harness({
      providers: {
        'ollama-cloud': {
          apiKeyEnv: KEY_ENV,
          models: [{ id: 'deepseek-v4.1-flash:1017', contextWindow: 131_072 }],
        },
      },
    })
    const info = await ctx.llm.resolveModelInfo('ollama-cloud', 'deepseek-v4.1-flash:1017')

    expect(info.context?.contextWindow).toBe(131_072)
  })

  it('lets configuration repoint the route at another endpoint and protocol', () => {
    const resolved = resolveProfiles({
      'ollama-cloud': { apiKeyEnv: KEY_ENV, baseURL: 'https://proxy.example/v1', api: 'openai-completions' },
    }).get('ollama-cloud')!

    expect(resolved.api).toBe('openai-completions')
    expect(resolved.baseURL).toBe('https://proxy.example/v1')
    expect(resolved.piProvider?.getModels()[0]?.baseUrl).toBe('https://proxy.example/v1')
  })

  it('resolves a model the bundle does not name from the route defaults', () => {
    const resolved = resolveProfiles({
      'ollama-cloud': { apiKeyEnv: KEY_ENV, models: [{ id: 'not-in-the-bundle' }] },
    }).get('ollama-cloud')!

    expect(resolved.modelErrors.size).toBe(0)
    expect(resolved.piProvider?.getModels().map(model => model.id)).toEqual(['not-in-the-bundle'])
  })

  it('offers every bundled route in the configurable directory', async () => {
    const ctx = await harness({})
    const offered = ctx.llm.listConfigurableProviders()

    for (const bundle of BUNDLED_PROVIDERS) {
      expect(offered).toContainEqual({
        provider: bundle.id,
        displayName: bundle.id,
        settingsNs: 'llm-pi-ai',
        settingsPath: ['providers', bundle.id],
        declared: false,
      })
    }
  })

  it('lists a dormant bundled route by its key and names it once a profile resolves it', async () => {
    // The directory keeps listing route keys, which is what a provider picker
    // renders; the resolved route is what a configured row and the model
    // picker name.
    const dormant = await harness({})
    expect(dormant.llm.listConfigurableProviders().find(entry => entry.provider === 'ollama-cloud')?.displayName)
      .toBe('ollama-cloud')

    const configured = await harness({ providers: { 'ollama-cloud': { apiKeyEnv: KEY_ENV } } })
    expect(configured.llm.listProviders()).toContainEqual({ id: 'ollama-cloud', name: 'Ollama Cloud' })
  })

  it('lets a profile rename a bundled route', async () => {
    const ctx = await harness({ providers: { 'ollama-cloud': { displayName: 'Local Ollama' } } })

    expect(ctx.llm.listProviders()).toContainEqual({ id: 'ollama-cloud', name: 'Local Ollama' })
  })

  it('places a bundled route where its name reads rather than after every installed one', async () => {
    const ctx = await harness({})
    const offered = ctx.llm.listConfigurableProviders().map(entry => entry.provider)

    // The merged directory is what a provider picker renders, so a bundled
    // route belongs in name order among the installed ones instead of
    // trailing the list.
    expect(offered).toEqual([...offered].sort())
    expect(offered.indexOf('ollama-cloud')).toBeGreaterThan(-1)
  })

  it('carries the endpoint and protocol a bundled model resolves from', () => {
    const bundle = bundledProvider('ollama-cloud')!
    expect(bundle.api).toBe('openai-responses')
    for (const model of bundle.models) {
      // A ceiling the endpoint rejects a larger value against, and a window the
      // model is actually served at — either one missing would silently fall
      // back to the adapter's generic defaults.
      expect(model.maxTokens).toBeGreaterThan(0)
      expect(model.contextWindow).toBeGreaterThanOrEqual(model.maxTokens)
    }
  })

  it('serves the models the service published after the first snapshot', async () => {
    const ctx = await harness({ providers: { 'ollama-cloud': { apiKeyEnv: KEY_ENV } } })
    const listed = await ctx.llm.listModels('ollama-cloud')
    expect(listed.map(model => model.id)).toEqual(expect.arrayContaining([
      'ergo',
      'glm-5.4',
      'hy4',
      'inkling-2-small',
      'kimi-k3.1-pro',
      'kimi-k3.2-flash',
      'mimo-v2.6-flash',
      'mimo-v2.6-pro',
      'nemotron-3.5-super',
    ]))
    // The service retired these models and lists two decision-only entries;
    // the bundle follows its current chat listing.
    for (const retired of ['minimax-m2.7', 'mistral-large-3:675b', 'nemotron-3-nano:30b']) {
      expect(listed.map(model => model.id)).not.toContain(retired)
    }
    for (const excluded of ['clef:27b', 'clef-2:35b-a3b']) {
      expect(listed.map(model => model.id)).not.toContain(excluded)
    }
    const minimax = await ctx.llm.resolveModelInfo('ollama-cloud', 'minimax-m3.1-flash')
    expect(minimax.reasoning?.efforts.map(effort => effort.id)).toContain('off')
    const minimaxM3 = await ctx.llm.resolveModelInfo('ollama-cloud', 'minimax-m3')
    expect(minimaxM3.reasoning?.efforts.map(effort => effort.id)).toContain('off')
    const inkling = await ctx.llm.resolveModelInfo('ollama-cloud', 'inkling-2-small')
    expect(inkling.context?.contextWindow).toBe(1_048_576)
    expect(inkling.inputModalities).toEqual(['text', 'image'])
    expect(inkling.reasoning?.efforts.map(effort => effort.id)).toContain('off')

    const hy4 = await ctx.llm.resolveModelInfo('ollama-cloud', 'hy4')
    expect(hy4.context?.contextWindow).toBe(1_048_576)
    expect(hy4.inputModalities).toEqual(['text', 'image'])
    expect(hy4.reasoning?.efforts.map(effort => effort.id)).toContain('off')

    const glm = await ctx.llm.resolveModelInfo('ollama-cloud', 'glm-5.4')
    expect(glm.inputModalities).toEqual(['text', 'image'])
    expect(glm.reasoning?.efforts.map(effort => effort.id)).not.toContain('off')

    const ergo = await ctx.llm.resolveModelInfo('ollama-cloud', 'ergo')
    expect(ergo.inputModalities).toEqual(['text'])
    expect(ergo.reasoning?.efforts.map(effort => effort.id)).not.toContain('off')
    // Each carries the capacity and modalities its endpoint reports, so the
    // picker, compaction, and image admission plan against real values.
    const mimo = await ctx.llm.resolveModelInfo('ollama-cloud', 'mimo-v2.6-flash')
    expect(mimo.context?.contextWindow).toBe(1_048_576)
    expect(mimo.inputModalities).toEqual(['text', 'image'])
    expect(mimo.reasoning?.efforts.map(effort => effort.id)).toContain('off')

    const resolved = resolveProfiles({ 'ollama-cloud': { apiKeyEnv: KEY_ENV } }).get('ollama-cloud')!
    const models = resolved.piProvider?.getModels() ?? []
    // The endpoint rejects a larger max_tokens outright and names this ceiling.
    expect(models.find(entry => entry.id === 'mimo-v2.6-pro')?.maxTokens).toBe(131_072)
    expect(models.find(entry => entry.id === 'kimi-k3.1-pro')?.maxTokens).toBe(1_048_576)
    expect(models.find(entry => entry.id === 'hy4')?.maxTokens).toBe(131_072)
    expect(models.find(entry => entry.id === 'glm-5.4')?.maxTokens).toBe(131_072)
    expect(models.find(entry => entry.id === 'ergo')?.maxTokens).toBe(131_072)
    expect(models.find(entry => entry.id === 'deepseek-v4-pro:0813')?.maxTokens).toBe(393_216)
    expect(models.find(entry => entry.id === 'inkling-2-small')?.maxTokens).toBe(131_072)
    expect(models.find(entry => entry.id === 'muse-spark-open')?.maxTokens).toBe(1_048_576)
    expect(models.find(entry => entry.id === 'nemotron-3.5-super')).toMatchObject({
      contextWindow: 262_144,
      maxTokens: 65_536,
      input: ['text', 'image'],
    })
    const nemotron = await ctx.llm.resolveModelInfo('ollama-cloud', 'nemotron-3.5-super')
    expect(nemotron.reasoning?.efforts.map(effort => effort.id)).toContain('off')
    expect(models.find(entry => entry.id === 'kimi-k3.2-flash')).toMatchObject({
      name: 'Kimi K3.2 Flash',
      contextWindow: 1_048_576,
      maxTokens: 1_048_576,
      input: ['text', 'image'],
    })
    const kimiFlash = await ctx.llm.resolveModelInfo('ollama-cloud', 'kimi-k3.2-flash')
    expect(kimiFlash.reasoning?.efforts.map(effort => effort.id)).toContain('off')
  })

  it('sends a bundled model to the route endpoint under its own protocol', async () => {
    const server = await mockServer([{ status: 401, body: JSON.stringify({ error: { message: 'expected mock failure' } }) }])
    const adapter = new LlmPiAi.PiAiAdapter({
      profiles: () => resolveProfiles({
        'ollama-cloud': { apiKeyEnv: KEY_ENV, baseURL: `${server.url}/v1` },
      }),
      resolveApiKey: () => Promise.resolve('test-key'),
      auth: memoryAuth(),
    })
    const ctx = new Context()
    await ctx.use(LlmRuntime)
    ctx.llm.registerAdapter(['ollama-cloud'], adapter)

    const result = await assemble(ctx, {
      provider: 'ollama-cloud',
      model: 'deepseek-v4.1-flash:1017',
      messages: [],
    })

    // A bundled route carries data rather than a protocol implementation, so
    // this proves the adapter's own construction served the request: the
    // Responses path is what the bundle names, and the profile's own endpoint
    // is what it reached.
    expect(result.finish.kind).toBe('error')
    expect(server.paths).toEqual(['/v1/responses'])
  })
})
