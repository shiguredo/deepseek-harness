/**
 * Background refresh of stored OAuth grants while the adapter runs.
 *
 * A grant's due time is derived once from its remaining lifetime when its
 * expiry is first observed, so a short-lived token is not due again on every
 * scan. Exchanges run through the credential store's cross-process lock and
 * skip when another process or a login already replaced the observed grant.
 * The timer is unref'd so an idle adapter never keeps a short-lived process
 * alive.
 *
 * @module dsh-llm-pi-ai/background-refresh
 */
import type { Context } from '@deepseek-ai/cordis'
import type { CredentialStore, OAuthAuth } from '@earendil-works/pi-ai'
import { refreshExpiringOAuth } from './auth.ts'
import type { OAuthRefreshConfig } from './config.ts'

/** Inputs the background OAuth refresh scans read. */
export interface BackgroundOAuthRefreshOptions {
  /** Durable store holding pi-ai grants under its cross-process lock. */
  readonly credentials: CredentialStore
  /** Provider's OAuth method, when it ships one. */
  readonly oauthFor: (providerId: string) => OAuthAuth | undefined
  /** Whether a route profile currently authenticates through stored sign-in rather than an API key. */
  readonly isActive: (providerId: string) => boolean
  /** Enablement and timing of scans and exchanges. */
  readonly policy: OAuthRefreshConfig
  /** Report a failed scan and the first failure of each consecutive failed-exchange streak. */
  readonly warn: (message: string) => void
}

/** State a scan keeps for one provider's grant until its expiry or access changes. */
interface TrackedGrant {
  readonly access: string
  readonly expires: number
  /** Earliest scan time at which this grant is refreshed; `Infinity` stops retries of an expired grant. */
  dueAt: number
  /** Whether this failing streak has already been reported. */
  warned: boolean
}

/**
 * Earliest time a grant observed at `now` should refresh: `leadMs` before its
 * expiry, or after three quarters of a remaining lifetime shorter than four
 * leads, so a short-lived token is not refreshed immediately at issuance.
 * @param now - observation time in milliseconds.
 * @param expires - grant's recorded expiry in milliseconds.
 * @param leadMs - maximum lead before expiry.
 * @returns the due time in milliseconds.
 */
function oauthRefreshDueAt(now: number, expires: number, leadMs: number): number {
  const remaining = expires - now
  if (remaining <= 0) return now
  return expires - Math.min(leadMs, remaining / 4)
}

/**
 * Start background OAuth refresh scans on `ctx`'s lifetime.
 *
 * The first scan runs immediately, so an expired grant after a long idle
 * period is exchanged without waiting for a request; later scans repeat every
 * `policy.intervalMs`. Disposal stops scheduling and waits for an in-flight
 * scan because a refresh already sent must still persist its rotated token.
 * @param ctx - injection-scoped context whose disposal owns the timer.
 * @param options - store, provider lookups, policy, and diagnostics.
 */
export function startBackgroundOAuthRefresh(ctx: Context, options: BackgroundOAuthRefreshOptions): void {
  const { credentials, oauthFor, isActive, policy, warn } = options
  const tracked = new Map<string, TrackedGrant>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let inflight: Promise<void> | undefined
  let disposed = false
  let scanFailing = false

  const scan = async (): Promise<void> => {
    const entries = await credentials.list()
    if (disposed) return
    const current = new Map(entries.filter(entry => entry.type === 'oauth')
      .map(entry => [entry.providerId, entry]))
    for (const providerId of tracked.keys()) {
      if (!current.has(providerId)) tracked.delete(providerId)
    }
    for (const providerId of current.keys()) {
      // oxlint-disable-next-line typescript/no-unnecessary-condition -- disposal can arrive while an earlier provider awaits.
      if (disposed) return
      const oauth = oauthFor(providerId)
      if (oauth === undefined || !isActive(providerId)) {
        tracked.delete(providerId)
        continue
      }
      const credential = await credentials.read(providerId)
      if (credential?.type !== 'oauth' || !Number.isFinite(credential.expires)) {
        tracked.delete(providerId)
        continue
      }
      const now = Date.now()
      let grant = tracked.get(providerId)
      if (grant === undefined || grant.access !== credential.access || grant.expires !== credential.expires) {
        grant = {
          access: credential.access,
          expires: credential.expires,
          dueAt: oauthRefreshDueAt(now, credential.expires, policy.leadMs),
          warned: false,
        }
        tracked.set(providerId, grant)
      }
      if (now < grant.dueAt) continue
      const outcome = await refreshExpiringOAuth(credentials, providerId, oauth, credential)
      if (outcome === 'failed') {
        if (!grant.warned) {
          grant.warned = true
          warn(`llm-pi-ai: background OAuth refresh failed for provider "${providerId}"; keeping the stored sign-in`)
        }
        if (Date.now() >= credential.expires) grant.dueAt = Number.POSITIVE_INFINITY
      } else {
        tracked.delete(providerId)
      }
    }
  }

  const tick = async (): Promise<void> => {
    timer = undefined
    const run = scan()
    inflight = run
    try {
      await run
      scanFailing = false
    } catch (error) {
      // The next interval retries the scan after a storage or list failure.
      if (!scanFailing) {
        scanFailing = true
        warn(`llm-pi-ai: background OAuth refresh scan failed: ${String(error)}`)
      }
    } finally {
      inflight = undefined
      if (!disposed) {
        timer = setTimeout(() => { void tick() }, policy.intervalMs)
        timer.unref()
      }
    }
  }

  ctx.effect(() => async () => {
    disposed = true
    clearTimeout(timer)
    await inflight
  }, 'llm-pi-ai: background OAuth refresh')

  void tick()
}
