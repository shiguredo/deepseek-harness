/**
 * The three adapters between pi-ai's auth model and the harness credential
 * plane. Every pi-ai-specific concept stays on this side of them: the harness
 * seams they consume — `ctx.credentials` records and `ctx.authorization` flows —
 * name nothing from this library, so another adapter family can arrive with a
 * different auth model and share the same two seams.
 *
 * @module dsh-llm-pi-ai/auth
 */

import { homedir } from 'node:os'
import { access } from 'node:fs/promises'
import { resolve as resolvePath } from 'node:path'
import type { AuthContext, Credential, CredentialInfo, CredentialStore, OAuthAuth, OAuthCredential } from '@earendil-works/pi-ai'
import type { Context } from '@deepseek-ai/cordis'
import {
  credentialKey, credentialKeyId, credentialKeyScope, credentialRef, isCredentialKeySegment, isCredentialRefName,
} from '@deepseek-ai/dsh-credentials'
import type { CredentialKey, CredentialProvider, CredentialRecord } from '@deepseek-ai/dsh-credentials'
import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment'
import { LlmError } from '@deepseek-ai/dsh-llm'

/**
 * The record scope every credential this adapter family stores is written
 * under. It is the plugin's registered name, which is what tells a later
 * reader — a configuration UI, or a second adapter family serving the same
 * provider name — that this plugin owns the format inside the record.
 */
export const RECORD_SCOPE = 'llm-pi-ai'

/**
 * The record address for one pi-ai provider id.
 * @param providerId - pi-ai's own provider id, which is also the harness route key.
 * @returns the scoped credential key this adapter family reads and writes.
 */
export function recordKeyFor(providerId: string): CredentialKey {
  return credentialKey(RECORD_SCOPE, providerId)
}

/**
 * Apply JSON omission and array-null rules to optional grant fields. Preserve non-finite numbers and
 * foreign prototypes for the store to reject.
 * @param value - the value to render.
 * @returns the value's JSON image.
 */
function jsonImage(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(entry => entry === undefined ? null : jsonImage(entry))
  if (typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype) {
    const image: Record<string, unknown> = {}
    for (const [key, member] of Object.entries(value)) {
      if (member !== undefined) image[key] = jsonImage(member)
    }
    return image
  }
  return value
}

/**
 * Translate a stored record into the credential pi-ai expects.
 *
 * An `api-key` record is structural on both sides, so it is rebuilt field by
 * field. A `grant` payload is pi-ai's own OAuth credential, stored verbatim:
 * the seam treats it as opaque JSON precisely so a library that owns a token
 * format keeps owning it, refresh fields and all.
 * @param record - the stored record, or undefined when nothing is stored.
 * @returns the pi-ai credential, or undefined for an absent record.
 */
function toPiCredential(record: CredentialRecord | undefined): Credential | undefined {
  if (record === undefined) return undefined
  if (record.kind === 'api-key') {
    return {
      type: 'api_key',
      ...record.key === undefined ? {} : { key: record.key },
      ...record.env === undefined ? {} : { env: { ...record.env } },
    }
  }
  return record.payload as Credential
}

/**
 * Translate a pi-ai credential into the record to store.
 * @param credential - what a login or refresh produced.
 * @returns the record to commit, in the union the credential seam stores.
 */
function toRecord(credential: Credential): CredentialRecord {
  if (credential.type === 'api_key') {
    return {
      kind: 'api-key',
      ...credential.key === undefined ? {} : { key: credential.key },
      ...credential.env === undefined ? {} : { env: { ...credential.env } },
    }
  }
  return { kind: 'grant', payload: jsonImage(credential) }
}

/**
 * The credential service, or the failure that names what is missing. Reads
 * answer "nothing stored" without a service, because a composition with no
 * credential plane genuinely holds no credential; writes refuse, because a
 * login whose grant silently evaporated would report success and then fail
 * every request.
 * @param ctx - the plugin context.
 * @returns the live service.
 * @throws {LlmError} code `NO_CREDENTIAL_STORE` when none is mounted.
 */
function writableStore(ctx: Context): CredentialProvider {
  const credentials = ctx.get('credentials')
  if (credentials === undefined) {
    throw new LlmError(
      'llm-pi-ai: this composition mounts no credentials service, so there is nowhere to store the'
      + ' credential a sign-in produces; mount one (dsh-credentials-local) to sign in',
      'NO_CREDENTIAL_STORE',
    )
  }
  return credentials
}

/**
 * A pi-ai `CredentialStore` over the harness credential records.
 *
 * pi-ai runs OAuth refresh *inside* `modify()`, so this store's exclusion has
 * to cover a network round trip rather than a file rename — which is why the
 * record write path takes a wait limit of its own rather than the short one a
 * local write would need.
 *
 * pi-ai asks this store about every provider in the collection, hand-declared
 * routes included, and a route key is an arbitrary settings dict key while a
 * record id is not. An id outside the record grammar can never have stored a
 * record, so reads answer "nothing stored" and a delete has nothing to remove;
 * only `modify` refuses it, because a write that cannot land must not report
 * that it did.
 * @param ctx - the plugin context carrying the optional `ctx.credentials`.
 * @returns the store to hand `createModels()`.
 */
export function credentialStoreFrom(ctx: Context): CredentialStore {
  return {
    async read(providerId) {
      const credentials = ctx.get('credentials')
      if (credentials === undefined) return undefined
      if (!isCredentialKeySegment(providerId)) return undefined
      return toPiCredential(await credentials.readRecord(recordKeyFor(providerId)))
    },
    async list(): Promise<readonly CredentialInfo[]> {
      const stored = await ctx.get('credentials')?.listRecords() ?? []
      const mine: CredentialInfo[] = []
      for (const entry of stored) {
        // Records another plugin owns are not this collection's to report:
        // their payloads are written in a format pi-ai never agreed to.
        if (credentialKeyScope(entry.key) !== RECORD_SCOPE) continue
        mine.push({
          providerId: credentialKeyId(entry.key),
          type: entry.kind === 'api-key' ? 'api_key' : 'oauth',
        })
      }
      return mine
    },
    async modify(providerId, mutate) {
      if (!isCredentialKeySegment(providerId)) {
        throw new LlmError(
          `llm-pi-ai: provider id "${providerId}" cannot address a stored credential record (a record id is a`
          + ' lowercase hyphenated identifier); authenticate this route through apiKeyEnv instead of a stored'
          + ' credential',
          'UNSTORABLE_PROVIDER_ID',
        )
      }
      const stored = await writableStore(ctx).modifyRecord(recordKeyFor(providerId), async (current) => {
        const next = await mutate(toPiCredential(current))
        return next === undefined ? undefined : toRecord(next)
      })
      return toPiCredential(stored)
    },
    // `async` so a missing service reaches the caller as a rejection: pi-ai's
    // store contract is promise-returning, and a synchronous throw would
    // escape the `ModelsError` wrapper every other storage failure gets.
    async delete(providerId) {
      if (!isCredentialKeySegment(providerId)) return
      await writableStore(ctx).deleteRecord(recordKeyFor(providerId))
    },
  }
}

/** How a forced refresh of a rejected OAuth sign-in ended. */
export type OAuthRefreshOutcome =
  /** A fresh access token is stored and the request may be retried. */
  | 'refreshed'
  /** The issuer refused the exchange or could not be reached; signing in again is required. */
  | 'failed'
  /** This route has no stored OAuth sign-in to refresh. */
  | 'unsupported'

/** Bound on one forced exchange; a rotated refresh token must still be persisted. */
const OAUTH_REFRESH_TIMEOUT_MS = 15_000

/**
 * Exchange the refresh token of a sign-in the provider just rejected.
 *
 * pi-ai refreshes only when the recorded expiry is near, so an access token
 * the issuer invalidates early leaves every request failing until the human
 * signs in again. This runs the exchange inside the store's `modify()` so
 * concurrent requests cannot rotate the same refresh token twice, and keeps a
 * credential another caller already replaced.
 * @param store - the credential store the adapter reads and writes.
 * @param providerId - route whose stored sign-in the provider rejected.
 * @param oauth - the provider's OAuth method, when it offers one.
 * @returns whether a fresh grant is stored, the exchange failed, or this route has no sign-in.
 */
export async function refreshRejectedOAuth(
  store: CredentialStore,
  providerId: string,
  oauth: OAuthAuth | undefined,
): Promise<OAuthRefreshOutcome> {
  if (oauth === undefined) return 'unsupported'
  const rejected = await store.read(providerId)
  if (rejected?.type !== 'oauth') return 'unsupported'
  try {
    const stored = await store.modify(providerId, async (current) => {
      // A grant another request already replaced is the one to keep.
      if (current?.type !== 'oauth' || current.access !== rejected.access) return undefined
      return await oauth.refresh(current, AbortSignal.timeout(OAUTH_REFRESH_TIMEOUT_MS))
    })
    return stored?.type === 'oauth' && stored.access !== rejected.access ? 'refreshed' : 'failed'
  } catch {
    // A refused exchange (invalid_grant) or an unreachable issuer leaves the
    // rejected grant in place, and the caller reports that signing in is required.
    return 'failed'
  }
}

/** Outcome of one background OAuth exchange. */
export type BackgroundOAuthRefreshOutcome =
  /** This caller exchanged the observed grant and stored its replacement. */
  | 'refreshed'
  /** The grant changed before the lock was taken, so no exchange ran. */
  | 'skipped'
  /** The issuer refused the exchange or could not be reached; the grant stays in place. */
  | 'failed'

/**
 * Exchange one stored OAuth grant that a background scan found due.
 *
 * The observed grant must still be current inside the store's `modify()` so a
 * concurrent login or another process's refresh wins and this caller skips
 * the exchange instead of rotating one refresh token twice. Failures leave
 * the stored grant for the request path to report or refresh.
 * @param store - credential store the adapter reads and writes.
 * @param providerId - route whose grant the scan found due.
 * @param oauth - provider's OAuth method, which owns the exchange format.
 * @param observed - grant the scan decided to refresh.
 * @returns whether this caller exchanged the grant, skipped it, or failed.
 */
export async function refreshExpiringOAuth(
  store: CredentialStore,
  providerId: string,
  oauth: OAuthAuth,
  observed: OAuthCredential,
): Promise<BackgroundOAuthRefreshOutcome> {
  let exchanged = false
  try {
    await store.modify(providerId, async (current) => {
      if (current?.type !== 'oauth'
        || current.access !== observed.access
        || current.expires !== observed.expires) return undefined
      exchanged = true
      return await oauth.refresh(current, AbortSignal.timeout(OAUTH_REFRESH_TIMEOUT_MS))
    })
    // oxlint-disable-next-line typescript/no-unnecessary-condition -- the store callback marks the exchange.
    return exchanged ? 'refreshed' : 'skipped'
  } catch {
    // A refused exchange keeps the stored grant for the request path to report.
    return 'failed'
  }
}

/**
 * A pi-ai `AuthContext` over the harness credential plane and the host
 * filesystem.
 *
 * `env()` answers from the credential seam first, so a value a deployment
 * stored through the harness is found by a provider's own ambient discovery —
 * without this, that discovery reads only the process environment and a stored
 * `AWS_ACCESS_KEY_ID` is invisible to it. `fileExists()` answers about the host
 * process's own filesystem rather than the workspace `ctx.fs` seam, because the
 * paths it is asked about (`~/.aws/credentials`, application-default
 * credentials) are facts about where this process runs, not about the project
 * under edit.
 * @param ctx - the plugin context carrying the optional `ctx.credentials`.
 * @returns the auth context to hand `createModels()`.
 */
export function authContextFrom(ctx: Context): AuthContext {
  return {
    async env(name) {
      // pi-ai asks about arbitrary provider-declared names; one that is not a
      // POSIX identifier can never have been stored as a reference, and asking
      // the seam would throw instead of answering "not set".
      if (isCredentialRefName(name)) {
        const credentials = ctx.get('credentials')
        const hit = await credentials?.resolve(credentialRef(name))
        if (hit !== undefined) return hit.value
      }
      return launchEnvironmentOf(ctx).get(name)?.value
    },
    async fileExists(path) {
      const expanded = path.startsWith('~/') || path === '~'
        ? resolvePath(homedir(), path.slice(1).replace(/^\//, ''))
        : path
      try {
        await access(expanded)
        return true
      } catch {
        // Absent, unreadable, or a broken symlink — every one of which means
        // this ambient credential source cannot be used, which is the only
        // distinction the caller makes.
        return false
      }
    },
  }
}
