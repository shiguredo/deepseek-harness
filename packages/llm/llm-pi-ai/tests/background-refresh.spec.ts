import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Credential, CredentialStore, OAuthAuth, OAuthCredential } from '@earendil-works/pi-ai'
import { startBackgroundOAuthRefresh } from '../src/background-refresh.ts'
import type { BackgroundOAuthRefreshOptions } from '../src/background-refresh.ts'

const T0 = 1_800_000_000_000
const PROVIDER = 'openai-codex'

function oauth(overrides: Partial<OAuthCredential> = {}): OAuthCredential {
  return { type: 'oauth', access: 'at-old', refresh: 'rt-old', expires: T0 + 86_400_000, ...overrides }
}

function oauthMethod(
  refresh: (credential: OAuthCredential) => Promise<OAuthCredential>,
): OAuthAuth {
  return {
    name: 'fixture',
    login: () => Promise.reject(new Error('not used')),
    refresh,
    toAuth: () => Promise.resolve({ apiKey: 'access' }),
  }
}

function memoryCredentials(seed: Record<string, Credential> = {}) {
  const records = new Map(Object.entries(seed))
  const lists = vi.fn(async () => [...records].map(([providerId, credential]) => ({
    providerId, type: credential.type,
  })))
  const reads = vi.fn((providerId: string) => Promise.resolve(records.get(providerId)))
  return {
    records,
    lists,
    reads,
    store: {
      read: (providerId: string) => reads(providerId),
      list: () => lists(),
      modify: async (providerId: string, mutate: (current: Credential | undefined) => Promise<Credential | undefined>) => {
        const next = await mutate(records.get(providerId))
        if (next !== undefined) records.set(providerId, next)
        return records.get(providerId)
      },
      delete: async (providerId: string) => { records.delete(providerId) },
    } satisfies CredentialStore,
  }
}

function context(): Context {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  return ctx
}

function start(
  ctx: Context,
  credentials: CredentialStore,
  overrides: Partial<BackgroundOAuthRefreshOptions> = {},
): { warn: ReturnType<typeof vi.fn<(message: string) => void>>; options: BackgroundOAuthRefreshOptions } {
  const warn = vi.fn<(message: string) => void>()
  const options: BackgroundOAuthRefreshOptions = {
    credentials,
    oauthFor: providerId => providerId === PROVIDER ? oauthMethod(credential => Promise.resolve(credential)) : undefined,
    isActive: () => true,
    policy: { enabled: true, leadMs: 1_000, intervalMs: 1_000 },
    warn,
    ...overrides,
  }
  startBackgroundOAuthRefresh(ctx, options)
  return { warn, options }
}

const flush = async (): Promise<void> => { await vi.advanceTimersByTimeAsync(0) }

afterEach(() => {
  vi.useRealTimers()
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(T0)
})

describe('background OAuth refresh scheduling', () => {
  it('refreshes an expired grant immediately and then only scans on its interval', async () => {
    const credentials = memoryCredentials({
      [PROVIDER]: oauth({ expires: T0 - 1 }),
    })
    const refresh = vi.fn((credential: OAuthCredential) => Promise.resolve({
      ...credential, access: 'at-new', refresh: 'rt-new', expires: T0 + 86_400_000,
    }))
    const { warn } = start(context(), credentials.store, {
      oauthFor: () => oauthMethod(refresh),
    })

    await flush()
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(credentials.records.get(PROVIDER)).toMatchObject({
      type: 'oauth', access: 'at-new', refresh: 'rt-new', expires: T0 + 86_400_000,
    })

    await vi.advanceTimersByTimeAsync(1_000)
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(warn).not.toHaveBeenCalled()
  })

  it('scales the lead to a quarter of a short remaining lifetime', async () => {
    const credentials = memoryCredentials({
      [PROVIDER]: oauth({ expires: T0 + 10_000 }),
    })
    const refresh = vi.fn((credential: OAuthCredential) => Promise.resolve({
      ...credential, access: 'at-new', expires: T0 + 10_000_000,
    }))
    start(context(), credentials.store, {
      oauthFor: () => oauthMethod(refresh),
      policy: { enabled: true, leadMs: 1_000_000, intervalMs: 500 },
    })

    await vi.advanceTimersByTimeAsync(7_000)
    expect(refresh).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(500)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('caps the lead at the configured maximum for a long remaining lifetime', async () => {
    const credentials = memoryCredentials({
      [PROVIDER]: oauth({ expires: T0 + 10_000 }),
    })
    const refresh = vi.fn((credential: OAuthCredential) => Promise.resolve({
      ...credential, access: 'at-new', expires: T0 + 10_000_000,
    }))
    start(context(), credentials.store, {
      oauthFor: () => oauthMethod(refresh),
      policy: { enabled: true, leadMs: 1_000, intervalMs: 500 },
    })

    await vi.advanceTimersByTimeAsync(8_500)
    expect(refresh).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(500)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('ignores API-key records, providers without OAuth, inactive routes, and unreadable grants', async () => {
    const malformed = JSON.parse('{"type":"oauth","access":"a","refresh":"r"}') as Credential
    const credentials = memoryCredentials({
      apiKey: { type: 'api_key', key: 'k' },
      noOAuth: oauth({ expires: T0 - 1 }),
      inactive: oauth({ expires: T0 - 1 }),
      malformed,
      missing: oauth({ expires: T0 - 1 }),
      changedType: oauth({ expires: T0 - 1 }),
    })
    const base = credentials.store
    const store: CredentialStore = {
      ...base,
      read: (providerId) => {
        if (providerId === 'missing') return Promise.resolve(undefined)
        if (providerId === 'changedType') return Promise.resolve({ type: 'api_key', key: 'k' })
        return base.read(providerId)
      },
    }
    const refresh = vi.fn((credential: OAuthCredential) => Promise.resolve(credential))
    const { warn } = start(context(), store, {
      oauthFor: providerId => providerId === 'noOAuth' ? undefined : oauthMethod(refresh),
      isActive: providerId => providerId !== 'inactive',
    })

    await flush()
    expect(refresh).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
  })

  it('drops tracked state when a grant is removed or replaced between scans', async () => {
    const credentials = memoryCredentials({
      [PROVIDER]: oauth({ expires: T0 + 86_400_000 }),
    })
    const refresh = vi.fn((credential: OAuthCredential) => Promise.resolve({
      ...credential, access: 'at-refreshed', expires: T0 + 20_000_000,
    }))
    start(context(), credentials.store, {
      oauthFor: () => oauthMethod(refresh),
      policy: { enabled: true, leadMs: 1_000, intervalMs: 1_000 },
    })
    await flush()

    credentials.records.delete(PROVIDER)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(refresh).not.toHaveBeenCalled()

    credentials.records.set(PROVIDER, oauth({ access: 'at-relogin', expires: T0 - 1 }))
    await vi.advanceTimersByTimeAsync(1_000)
    expect(refresh).toHaveBeenCalledTimes(1)

    // Same access, newer expiry: the tracker still replaces its due time.
    credentials.records.set(PROVIDER, oauth({ access: 'at-refreshed', expires: T0 + 5_000 }))
    await vi.advanceTimersByTimeAsync(1_000)
    expect(refresh).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(3_000)
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('logs the first failure of a streak, retries on the interval until expiry, and logs a new streak after a new grant', async () => {
    const credentials = memoryCredentials({
      [PROVIDER]: oauth({ expires: T0 + 5_000 }),
    })
    let failing = true
    const refresh = vi.fn((credential: OAuthCredential) => {
      if (failing) return Promise.reject(new Error('temporary outage'))
      return Promise.resolve({
        ...credential, access: `at-${Date.now()}`, refresh: `rt-${Date.now()}`, expires: Date.now() + 86_400_000,
      })
    })
    const { warn } = start(context(), credentials.store, {
      oauthFor: () => oauthMethod(refresh),
      policy: { enabled: true, leadMs: 1_000, intervalMs: 500 },
    })

    await vi.advanceTimersByTimeAsync(3_500)
    expect(refresh).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(500)
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('background OAuth refresh failed for provider "openai-codex"'))

    await vi.advanceTimersByTimeAsync(500)
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(warn).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(500)
    expect(refresh).toHaveBeenCalledTimes(3)
    expect(warn).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(5_000)
    expect(refresh).toHaveBeenCalledTimes(3)

    failing = true
    credentials.records.set(PROVIDER, oauth({ access: 'at-relogin', expires: Date.now() - 1 }))
    await vi.advanceTimersByTimeAsync(500)
    expect(refresh).toHaveBeenCalledTimes(4)
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it('reports a failed scan and keeps scanning on the interval', async () => {
    const credentials = memoryCredentials()
    const base = credentials.store
    let fail = true
    const store: CredentialStore = {
      ...base,
      list: () => fail ? Promise.reject(new Error('storage down')) : base.list(),
    }
    const { warn } = start(context(), store)

    await flush()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('background OAuth refresh scan failed: Error: storage down'))
    expect(warn).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(warn).toHaveBeenCalledTimes(1)

    fail = false
    await vi.advanceTimersByTimeAsync(1_000)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(credentials.lists).toHaveBeenCalledTimes(1)

    fail = true
    await vi.advanceTimersByTimeAsync(1_000)
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it('stops scheduling on disposal and does not rescan', async () => {
    const credentials = memoryCredentials({
      [PROVIDER]: oauth({ expires: T0 + 86_400_000 }),
    })
    const ctx = context()
    start(ctx, credentials.store)
    await flush()
    expect(credentials.lists).toHaveBeenCalledTimes(1)

    await ctx.fiber.dispose()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(credentials.lists).toHaveBeenCalledTimes(1)
  })

  it('waits for a started exchange on disposal and starts no later one', async () => {
    const credentials = memoryCredentials({
      [PROVIDER]: oauth({ expires: T0 - 1 }),
      second: oauth({ expires: T0 - 1 }),
    })
    const pending = Promise.withResolvers<OAuthCredential>()
    const refresh = vi.fn(() => {
      return pending.promise.then(next => next)
    })
    const ctx = context()
    start(ctx, credentials.store, {
      oauthFor: providerId => providerId === PROVIDER || providerId === 'second' ? oauthMethod(refresh) : undefined,
      policy: { enabled: true, leadMs: 1_000, intervalMs: 1_000 },
    })
    await flush()
    expect(refresh).toHaveBeenCalledTimes(1)

    const disposed = ctx.fiber.dispose()
    pending.resolve({ ...oauth(), access: 'at-new', refresh: 'rt-new', expires: T0 + 86_400_000 })
    await disposed
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(credentials.records.get(PROVIDER)).toMatchObject({ access: 'at-new' })
  })

  it('stops before scanning when disposed while the record list is loading', async () => {
    const credentials = memoryCredentials()
    const base = credentials.store
    const listed = Promise.withResolvers<readonly { providerId: string; type: Credential['type'] }[]>()
    const store: CredentialStore = {
      ...base,
      list: () => listed.promise,
    }
    const ctx = context()
    start(ctx, store)
    const disposed = ctx.fiber.dispose()
    listed.resolve([])
    await disposed
    expect(credentials.reads).not.toHaveBeenCalled()
  })
})
