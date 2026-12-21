/**
 * The Fireworks catalog shipped by the installed pi-ai release and the
 * configuration picker's display names for its snapshots and routers.
 */
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import * as LlmPiAi from '@deepseek-ai/dsh-llm-pi-ai'
import { catalogModels } from '../src/catalog.ts'

describe('Fireworks catalog', () => {
  it('carries the snapshots and routers of the installed catalog', () => {
    const models = catalogModels('fireworks')

    expect(models.get('accounts/fireworks/models/deepseek-v4p1-flash-1214')).toMatchObject({
      name: 'DeepSeek V4.1 Flash 1214',
      contextWindow: 1_048_576,
      maxTokens: 384_000,
      input: ['text', 'image'],
      reasoning: true,
    })
    expect(models.get('accounts/fireworks/models/minimax-m4')).toMatchObject({
      name: 'MiniMax-M4',
      contextWindow: 1_048_576,
      maxTokens: 262_144,
    })
    expect(models.get('accounts/fireworks/models/ultramarine-1-flash')).toMatchObject({
      name: 'Ultramarine 1 Flash',
    })
    expect(models.get('accounts/fireworks/models/ultramarine-1-flash-us')?.name)
      .toBe('Ultramarine 1 Flash (legacy -us ID)')
    expect(models.has('accounts/fireworks/models/glm-5p4'), 'glm-5p4').toBe(true)
    expect(models.has('accounts/fireworks/models/hy4p1-flash'), 'hy4p1-flash').toBe(true)
    expect(models.get('accounts/fireworks/models/kimi-k3p2-flash')).toMatchObject({
      name: 'Kimi K3.2 Flash',
      api: 'openai-completions',
      contextWindow: 1_048_573,
      maxTokens: 1_048_573,
      input: ['text', 'image'],
      reasoning: true,
    })
    expect(models.get('accounts/fireworks/models/nemotron-3p5-super-vl')).toMatchObject({
      name: 'Nemotron 3.5 Super VL 120B A12B',
      api: 'anthropic-messages',
      contextWindow: 1_048_573,
      maxTokens: 8_192,
      input: ['text', 'image'],
      reasoning: true,
    })
    expect(models.get('accounts/fireworks/models/ultramarine-1p5-flash')).toMatchObject({
      name: 'Ultramarine 1.5 Flash',
      api: 'anthropic-messages',
      contextWindow: 1_048_576,
      maxTokens: 1_048_576,
    })
    expect(models.get('accounts/fireworks/routers/glm-5p4-spot')).toMatchObject({
      name: 'GLM-5.4 Spot',
      api: 'openai-completions',
      maxTokens: 131_072,
    })
    expect(models.get('accounts/fireworks/routers/kimi-k3p2-flash-us')).toMatchObject({
      name: 'Kimi K3.2 Flash (US)',
      api: 'openai-completions',
      maxTokens: 1_048_573,
    })
    expect(models.get('accounts/fireworks/routers/muse-spark-open-ultrafast')).toMatchObject({
      name: 'Muse Spark Open Ultra-fast',
      api: 'anthropic-messages',
      maxTokens: 131_072,
    })
    for (const id of [
      'accounts/fireworks/routers/deepseek-v4p1-flash-1214-flex',
      'accounts/fireworks/routers/deepseek-v4p1-flash-1214-flex-spot',
      'accounts/fireworks/routers/deepseek-v4p1-flash-1214-spot',
      'accounts/fireworks/routers/deepseek-v4p1-flash-1214-ultrafast',
      'accounts/fireworks/routers/deepseek-v4p1-flash-1214-us',
      'accounts/fireworks/routers/deepseek-v4p1-flash-1214-us-spot',
      'accounts/fireworks/routers/minimax-m3p1-flash-spot',
    ]) expect(models.has(id), id).toBe(true)
    expect(models.size).toBe(81)
  })

  it('offers them to the configuration picker with their display names', async () => {
    const ctx = new Context()
    await ctx.use(LlmRuntime)
    await ctx.use(LlmPiAi, {})
    const listed = await ctx.llm.discoverModels('llm-pi-ai', { provider: 'fireworks' })

    expect(listed).toHaveLength(81)
    expect(listed.find(model => model.id === 'accounts/fireworks/models/deepseek-v4p1-flash-1214')).toMatchObject({
      name: 'DeepSeek V4.1 Flash 1214',
      contextWindow: 1_048_576,
      maxTokens: 384_000,
      inputModalities: ['text', 'image'],
    })
  })
})
