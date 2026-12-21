import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { credentialKey, credentialKeyId } from '@deepseek-ai/dsh-credentials'
import LocalCredentialProvider from '@deepseek-ai/dsh-credentials-local'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import * as LlmPiAi from '@deepseek-ai/dsh-llm-pi-ai'

const farExpiry = (): number => Date.now() + 86_400_000

function grant(): { kind: 'grant'; payload: Record<string, unknown> } {
  return {
    kind: 'grant',
    payload: { type: 'oauth', access: 'at', refresh: 'rt', expires: farExpiry() },
  }
}

async function credentialsContext(): Promise<Context> {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-pi-background-plugin-'))
  const ctx = new Context()
  onTestFinished(async () => {
    await ctx.fiber.dispose()
    await rm(dir, { recursive: true, force: true })
  })
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(LocalCredentialProvider, { path: join(dir, '.credentials.yaml'), watch: false })
  return ctx
}

describe('llm-pi-ai background OAuth refresh wiring', () => {
  it('scans only active stored-sign-in routes for catalog OAuth providers', async () => {
    const ctx = await credentialsContext()
    for (const provider of ['openai-codex', 'anthropic', 'openai', 'unknown-provider']) {
      await ctx.credentials.modifyRecord(credentialKey('llm-pi-ai', provider), () => Promise.resolve(grant()))
    }
    const listRecords = vi.spyOn(ctx.credentials, 'listRecords')
    const readRecord = vi.spyOn(ctx.credentials, 'readRecord')
    await ctx.plugin(LlmPiAi, {
      providers: {
        'openai-codex': {},
        openai: { apiKeyEnv: 'OPENAI_API_KEY' },
      },
    })

    await vi.waitFor(() => { expect(readRecord).toHaveBeenCalled() })
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(listRecords).toHaveBeenCalled()
    expect(readRecord.mock.calls.map(([key]) => credentialKeyId(key))).toEqual(['openai-codex'])
  })

  it('does not scan when background refresh is disabled', async () => {
    const ctx = await credentialsContext()
    await ctx.credentials.modifyRecord(credentialKey('llm-pi-ai', 'openai-codex'), () => Promise.resolve(grant()))
    const listRecords = vi.spyOn(ctx.credentials, 'listRecords')
    await ctx.plugin(LlmPiAi, {
      providers: { 'openai-codex': {} },
      oauthRefresh: { enabled: false },
    })

    await new Promise(resolve => setTimeout(resolve, 20))
    expect(listRecords).not.toHaveBeenCalled()
  })

  it('reports a failed background scan through the plugin logger', async () => {
    const ctx = await credentialsContext()
    const listRecords = vi.spyOn(ctx.credentials, 'listRecords').mockRejectedValueOnce(new Error('scan boom'))
    const warn = vi.spyOn(ctx.logger, 'warn')
    await ctx.plugin(LlmPiAi, { providers: { 'openai-codex': {} } })

    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('background OAuth refresh scan failed: Error: scan boom'))
    })
    expect(listRecords).toHaveBeenCalledTimes(1)
  })
})
