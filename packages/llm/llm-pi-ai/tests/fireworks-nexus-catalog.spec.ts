/**
 * Fireworks Nexus is a Fireworks subscription with its own model list,
 * capacities and API key. Its provider route derives protocol and reasoning
 * metadata from the installed Fireworks catalog while presenting the Nexus
 * listing and using only the route's own credential.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime, { createUserMessage } from '@deepseek-ai/dsh-llm'
import * as LlmPiAi from '@deepseek-ai/dsh-llm-pi-ai'
import { catalogModels } from '../src/catalog.ts'
import { resolveProfiles } from '../src/config.ts'
import { assemble } from './assemble.ts'
import {
  anthropicTextEvents,
  closeMockServers,
  mockServer,
  textEvents,
} from './mock-server.ts'

const KEY_ENV = 'FIREWORKS_NEXUS_API_KEY'

beforeEach(() => {
  vi.stubEnv(KEY_ENV, 'nexus-test-key')
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await closeMockServers()
})

async function harness(providers: Record<string, LlmPiAi.PiAiProviderProfile>): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(LlmPiAi, { providers })
  return ctx
}

describe('Fireworks Nexus catalog', () => {
  it('presents the Nexus listing while deriving Fireworks protocol metadata', () => {
    const nexus = catalogModels('fireworks-nexus')
    const fireworks = catalogModels('fireworks')

    expect(nexus.size).toBe(21)
    expect([...nexus.keys()].some(id => id.startsWith('accounts/'))).toBe(false)
    expect(nexus.has('auto')).toBe(false)
    for (const removed of [
      'deepseek-flash-latest',
      'deepseek-v4p1-flash',
      'deepseek-v4p1-flash-1017',
      'deepseek-v4p1-flash-1017-ultrafast',
    ]) expect(nexus.has(removed), removed).toBe(false)
    for (const spot of [
      'deepseek-v4p1-flash-1017-spot',
      'deepseek-v4p1-flash-spot',
      'glm-5p3-spot',
      'kimi-k3-spot',
    ]) expect(nexus.has(spot), spot).toBe(false)
    expect(nexus.has('glm-5p3-fast')).toBe(true)
    expect(nexus.has('deepseek-v4p1-flash-1214')).toBe(true)
    expect(nexus.has('deepseek-v4p1-flash-1214-ultrafast')).toBe(true)
    expect(fireworks.size).toBe(73)
    expect([...nexus.keys()]).not.toContain('accounts/fireworks/models/qwen4-max')
    expect([...nexus.keys()]).not.toContain('ultramarine-1-flash')

    const deepseek = nexus.get('deepseek-v4p1-flash-1214')!
    const baseDeepseek = fireworks.get('accounts/fireworks/models/deepseek-v4p1-flash-1214')!
    expect(deepseek).toMatchObject({
      id: 'deepseek-v4p1-flash-1214',
      provider: 'fireworks-nexus',
      name: 'DeepSeek V4.1 Flash 1214',
      api: 'anthropic-messages',
      baseUrl: 'https://api.fireworks.ai/inference',
      contextWindow: 1_048_576,
      maxTokens: 131_072,
      input: ['text', 'image'],
      reasoning: true,
    })
    expect(deepseek.compat).toEqual(baseDeepseek.compat)
    expect(deepseek.thinkingLevelMap).toEqual(baseDeepseek.thinkingLevelMap)
    expect(deepseek.cost).toEqual(baseDeepseek.cost)

    const glm = nexus.get('glm-5p3')!
    expect(glm).toMatchObject({
      name: 'GLM 5.3',
      api: 'openai-completions',
      baseUrl: 'https://api.fireworks.ai/inference/v1',
      maxTokens: 131_072,
      input: ['text'],
    })
    // Nexus reports no image input for these two, unlike the base Fireworks entries.
    expect(nexus.get('minimax-latest')?.input).toEqual(['text'])
    expect(nexus.get('minimax-m3')?.input).toEqual(['text'])
    expect(fireworks.get('accounts/fireworks/models/minimax-m3')?.input).toEqual(['text', 'image'])
    expect(nexus.get('glm-latest')?.name).toBe('GLM 5.3 (Latest)')
    expect(nexus.get('minimax-m3p1-flash')?.maxTokens).toBe(131_072)
    expect(nexus.get('minimax-m4')?.maxTokens).toBe(131_072)
    expect(nexus.get('kimi-k3')?.maxTokens).toBe(131_072)
  })

  it('names and lists the route without inheriting the Fireworks native key', async () => {
    const ctx = await harness({ 'fireworks-nexus': { apiKeyEnv: KEY_ENV } })
    expect(ctx.llm.listConfigurableProviders()).toContainEqual({
      provider: 'fireworks-nexus',
      displayName: 'Fireworks Nexus',
      settingsNs: 'llm-pi-ai',
      settingsPath: ['providers', 'fireworks-nexus'],
      declared: false,
      defaultBaseURL: 'https://api.fireworks.ai/inference',
    })
    expect(ctx.llm.listProviders()).toContainEqual({ id: 'fireworks-nexus', name: 'Fireworks Nexus' })

    const resolved = resolveProfiles({ 'fireworks-nexus': { apiKeyEnv: KEY_ENV } }).get('fireworks-nexus')!
    expect(resolved.displayName).toBe('Fireworks Nexus')
    expect(resolved.piProvider?.id).toBe('fireworks-nexus')
    expect(resolved.piProvider?.getModels()).toHaveLength(21)
    expect(resolved.modelErrors.size).toBe(0)
    expect(resolved.catalogError).toBeUndefined()

    const listed = await ctx.llm.discoverModels('llm-pi-ai', { provider: 'fireworks-nexus' })
    expect(listed).toHaveLength(21)
    expect(listed.some(model => model.id === 'auto')).toBe(false)
    expect((await ctx.llm.resolveModelInfo('fireworks-nexus', 'deepseek-v4p1-flash-1214')).reasoning?.efforts)
      .toEqual([
        { id: 'off', name: 'Off' },
        { id: 'low', name: 'Low' },
        { id: 'high', name: 'High' },
        { id: 'max', name: 'Max' },
      ])
  })

  it('streams OpenAI- and Anthropic-backed models through the base provider with the route key', async () => {
    const openai = await mockServer([{ events: textEvents }])
    vi.stubEnv('FIREWORKS_API_KEY', 'wrong-base-account-key')
    const ctx = await harness({
      'fireworks-nexus': { apiKeyEnv: KEY_ENV, baseURL: openai.url },
    })
    const glm = await assemble(ctx, {
      provider: 'fireworks-nexus',
      model: 'glm-5p3',
      messages: [createUserMessage({
        content: [{ type: 'text', text: 'hi' }],
        source: { kind: 'model', provider: 'fireworks-nexus', model: 'glm-5p3' },
      })],
    })
    expect(glm.message.content).toEqual([{ type: 'text', text: 'hello' }])
    expect(glm.finish).toEqual({ kind: 'stop' })
    expect(openai.paths).toEqual(['/chat/completions'])
    expect(openai.headers[0]?.authorization).toBe('Bearer nexus-test-key')
    expect(openai.headers[0]?.authorization).not.toContain('wrong-base-account-key')
    expect(openai.requests[0]).toMatchObject({ model: 'glm-5p3' })

    const anthropic = await mockServer([{ events: anthropicTextEvents }])
    const anthropicCtx = await harness({
      'fireworks-nexus': { apiKeyEnv: KEY_ENV, baseURL: anthropic.url },
    })
    const reply = await assemble(anthropicCtx, {
      provider: 'fireworks-nexus',
      model: 'deepseek-v4p1-flash-1214',
      messages: [createUserMessage({
        content: [{ type: 'text', text: 'hi' }],
        source: { kind: 'model', provider: 'fireworks-nexus', model: 'deepseek-v4p1-flash-1214' },
      })],
    })
    expect(reply.message.content).toEqual([{ type: 'text', text: 'hello' }])
    expect(reply.finish).toEqual({ kind: 'stop' })
    expect(anthropic.paths).toEqual(['/v1/messages?beta=true'])
    expect(anthropic.headers[0]?.['x-api-key']).toBe('nexus-test-key')
    expect(anthropic.headers[0]?.['x-api-key']).not.toBe('wrong-base-account-key')
    expect(anthropic.requests[0]).toMatchObject({ model: 'deepseek-v4p1-flash-1214' })
  })

  it('never falls back to the base provider key when the route names no credential', async () => {
    const server = await mockServer([])
    vi.stubEnv('FIREWORKS_API_KEY', 'wrong-base-account-key')
    const ctx = await harness({ 'fireworks-nexus': { baseURL: server.url } })
    const result = await assemble(ctx, {
      provider: 'fireworks-nexus',
      model: 'glm-5p3',
      messages: [createUserMessage({
        content: [{ type: 'text', text: 'hi' }],
        source: { kind: 'model', provider: 'fireworks-nexus', model: 'glm-5p3' },
      })],
    })
    expect(result.finish).toMatchObject({
      kind: 'error',
      failure: { message: 'No API key for provider: fireworks-nexus' },
    })
    expect(server.headers).toHaveLength(0)
  })
})
