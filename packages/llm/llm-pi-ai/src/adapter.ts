/**
 * Generic pi-ai-backed implementation of the Harness LLM seam.
 *
 * Each resolution produces one **immutable** snapshot — the profiles plus a
 * `Models` collection holding the `Provider` each route built — and an
 * operation captures a whole snapshot before its first `await`. A
 * configuration change builds a *new* collection rather than mutating the one
 * in use, because `Models.streamSimple()` is lazy: it resolves the provider
 * when the stream is first consumed, which is after the credential await, so a
 * mutated collection would let a request that started under one configuration
 * finish under another — or fail with a provider that no longer exists. This is
 * what makes the seam's per-step call freeze (`llm.prepareCall()`) hold all the
 * way down: switching models mid-reply takes effect on the next step, never
 * inside the one in flight.
 *
 * A route naming a credential reference still resolves it through the harness
 * seam and passes it as the request's `apiKey` option, which pi-ai treats as
 * the highest-priority auth override — that is what keeps the fail-loud
 * reference semantics. Everything that override does not cover reaches pi-ai
 * through the collection's own auth: the credential store holds the records a
 * login wrote and a refresh rotates, and the auth context answers the ambient
 * questions a provider asks while resolving. Both are stable across snapshots,
 * so a configuration change rebuilds the collection without forgetting who is
 * signed in.
 *
 * @module dsh-llm-pi-ai/adapter
 */

import type {
  Api,
  AuthContext,
  CredentialStore,
  Model,
  Models,
  ModelThinkingLevel,
  MutableModels,
  ProviderResponse,
  SimpleStreamOptions,
  ThinkingLevel,
} from '@earendil-works/pi-ai'
import { estimateTextAndImageContentTokens } from '@earendil-works/pi-ai/utils/estimate'
import {
  attributionHeaders,
  contentHasImage,
  LlmAdapter,
  LlmError,
  offloadedImageText,
  requestImageHandleText,
  textOnlyImageText,
} from '@deepseek-ai/dsh-llm'
import type {
  GenerateOptions,
  ImageAttachmentAccess,
  LlmAlternateRoute,
  LlmImageRequestPricing,
  LlmModelInfo,
  LlmModelRouting,
  LlmProviderInfo,
  LlmResolvedModelInfo,
  PreparedAdapterCall,
  ReasoningEffortId as ReasoningEffortIdType,
  ResolvedRetryPolicy,
  StreamChunk,
  ToolSchema,
} from '@deepseek-ai/dsh-llm'
import type { AttachmentStore, ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import { brandString } from '@deepseek-ai/dsh-brand'
import { idleWatchdog, timeoutOf } from '@deepseek-ai/dsh-timeout'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import type { CredentialRef } from '@deepseek-ai/dsh-credentials'
import type { OAuthRefreshOutcome } from './auth.ts'
import { bundledBadge } from './bundled-catalog.ts'
import { catalogModels, catalogProvider } from './catalog.ts'
import { catalogAlternateProfile } from './config.ts'
import type { ResolvedPiAiProviderProfile } from './config.ts'
import { requestImageTarget, toPiContext } from './context.ts'
import { resolveImageRequestBudget } from './image-policy.ts'
import { conversationUpdates, createModels, getSupportedThinkingLevels } from './models.ts'
import { selectPeakWindow } from './peak.ts'
import { buildProvider } from './provider.ts'
import { toStreamChunks } from './stream.ts'
import { bindThinkingToPrefix } from './prefix-binding.ts'
import type { PrefixDigests } from './prefix-binding.ts'
import type { PiAiRequestHeaderContext } from './types.ts'

/**
 * Initially active declaration added to an Anthropic request whose projected
 * tools are all deferred, because Anthropic rejects a tool list without one.
 */
const ANTHROPIC_TOOL_UPDATE_PLACEHOLDER: ToolSchema = {
  name: 'DeferredToolPlaceholder',
  description: 'Reserved placeholder that keeps deferred tool loading active; never call this tool.',
  parameters: { type: 'object', properties: {} },
}

/**
 * Provider text for a stored sign-in the issuer revoked before the expiry
 * pi-ai recorded. pi-ai refreshes only near that expiry, so such a request
 * needs a forced exchange before it can succeed.
 */
const INVALIDATED_OAUTH_TOKEN = /invalidated oauth token/i

/**
 * Failure text for a rejected sign-in whose forced refresh also failed: the
 * human has to authorize the route again, and no retry can help.
 * @param provider - route whose stored sign-in was rejected.
 * @returns the actionable message carried by the terminal failure.
 */
function signInAgainMessage(provider: string): string {
  return `llm-pi-ai: the provider rejected the stored sign-in for route "${provider}" and it could not be refreshed;`
    + ' sign in again from the Models page and retry'
}

/** One resolution's frozen view: the profiles and the collection built from them. */
interface PiAiSnapshot {
  /** The resolved profiles this collection was built from, used as its identity. */
  profiles: ReadonlyMap<string, ResolvedPiAiProviderProfile>
  /** Providers for every configured profile, plus every catalog provider a peak window names. */
  models: Models
  /** Execution profiles for peak candidates resolved from the installed catalog, by provider id. */
  alternates: ReadonlyMap<string, ResolvedPiAiProviderProfile>
}

/** One request's effective route after peak substitution. */
interface EffectiveRoute {
  /** Provider id whose provider entry serves the request. */
  provider: string
  /** The model descriptor to dispatch. */
  model: Model<Api>
  /** The profile supplying stream knobs and the reasoning default. */
  profile: ResolvedPiAiProviderProfile
  /**
   * Credential reference the request resolves: the window candidate's own when
   * it names one, else the credential of the configured route that candidate
   * names. Absent only when neither exists, which leaves pi-ai's
   * provider-native ambient discovery in charge.
   */
  apiKeyEnv?: CredentialRef
}

/** Constructor options for {@link PiAiAdapter}: the two resolution hooks the plugin owns. */
export interface PiAiAdapterOptions {
  /** Current validated profiles by provider route; called once per operation. */
  profiles: () => ReadonlyMap<string, ResolvedPiAiProviderProfile>
  /**
   * Resolve the credential for one already-resolved profile; called once per
   * stream call and frozen for that call, and by `listModels`, which offers no
   * models while it throws `MISSING_CREDENTIAL`. `undefined` defers to the route's own
   * pi-ai auth, which for an installed catalog route is its provider-native
   * ambient discovery; the plugin allows that only for a profile naming no
   * credential at all, because a named reference that misses throws `LlmError`
   * `MISSING_CREDENTIAL` rather than falling back.
   */
  resolveApiKey: (provider: string, apiKeyEnv: CredentialRef | undefined) => Promise<string | undefined>
  /** Clock the peak windows read; defaults to `Date.now`. */
  now?: () => number
  /**
   * How every collection this adapter builds resolves auth the request-level
   * `apiKey` override does not cover. Required rather than optional: a
   * collection built without them gets pi-ai's in-memory default store, which
   * is empty at every boot and discarded on every configuration change, so a
   * route whose only method is a login would report itself unconfigured on
   * every request no matter how often the human signed in.
   */
  auth: PiAiAuthInjection
  /**
   * Exchange the refresh token of a sign-in the provider rejected, so the
   * adapter can retry the request on the fresh grant. Called at most once per
   * stream, only when the route resolved no `apiKeyEnv` credential.
   * @param provider - route the call named.
   * @returns whether a fresh grant is stored, the exchange failed, or this route has no OAuth sign-in.
   */
  refreshOAuth?: (provider: string) => Promise<OAuthRefreshOutcome>
  /**
   * Synchronously prepare this call's headers before SDK dispatch. The input
   * contains a fresh copy of profile headers; attribution is enforced afterward.
   * Omission preserves profile headers. Throws fail the call with REQUEST_HEADERS
   * before inference I/O. Do not retain or mutate headers after returning.
   * Non-TypeError messages become public diagnostics and must exclude secrets;
   * TypeError details and non-Error values are replaced with safe guidance.
   * @param request - immutable routing metadata from the prepared call.
   * @param headers - request-owned headers initialized from the profile.
   * @returns headers to pass to pi-ai after applying Harness attribution.
   */
  prepareHeaders?: (request: PiAiRequestHeaderContext, headers: Headers) => Headers
  /** Resolve the optional durable attachment service at request time. */
  resolveAttachments?: () => AttachmentStore | undefined
  /** Bridge one attachment reference into the current model-tool execution world. */
  resolveImageAccess?: (attachments: AttachmentStore, ref: ImageAttachmentRef) => ImageAttachmentAccess | undefined
  /**
   * Observe one assistant history message degrading to provider-neutral
   * conversion because its stored replay state is unusable by this build.
   */
  onReplayDegrade?: (detail: { provider: string; model: string; reason: string }) => void
  /**
   * Observe one request that sent replayed assistant messages without their
   * signed Anthropic thinking because the request prefix changed or was never
   * recorded. Stale messages stay omitted, so later requests of the
   * conversation report them again.
   */
  onThinkingOmitted?: (detail: { provider: string; model: string; count: number }) => void
}

/** The routing declaration one profile's peak windows expose to selectors. */
function routingOf(profile: ResolvedPiAiProviderProfile, model: string): LlmModelRouting | undefined {
  const windows = profile.peak.get(model)
  if (windows === undefined) return undefined
  return {
    windows: windows.map((window) => {
      // Configuration refused an empty window, and the first candidate serves
      // every request; that is the provider a selector names for the window.
      // oxlint-disable-next-line typescript/no-non-null-assertion -- validation guarantees a first candidate
      const { provider, model: alternate } = window.providers[0]!
      return {
        from: window.from,
        to: window.to,
        provider,
        ...alternate === undefined || alternate.length === 0 ? {} : { model: alternate },
        ...window.timeZone === undefined ? {} : { timeZone: window.timeZone },
        ...window.days === undefined || window.days.length === 0 ? {} : { days: window.days },
      }
    }),
  }
}

/** The two auth injectables a pi-ai collection is built with. */
export interface PiAiAuthInjection {
  /** Durable storage for credentials pi-ai itself writes: logins, and the refreshes it runs under its own lock. */
  credentials: CredentialStore
  /** Ambient lookups a provider performs while resolving its own auth. */
  authContext: AuthContext
}

/** Copy profile stream knobs into pi-ai's common option vocabulary. */
function profileOptions(
  profile: ResolvedPiAiProviderProfile,
  reasoning: ModelThinkingLevel | undefined,
  apiKey: string | undefined,
): SimpleStreamOptions {
  const enabledReasoning: ThinkingLevel | undefined = reasoning === 'off' ? undefined : reasoning
  return {
    ...apiKey === undefined ? {} : { apiKey },
    ...enabledReasoning === undefined ? {} : { reasoning: enabledReasoning },
    ...profile.thinkingBudgets === undefined ? {} : { thinkingBudgets: profile.thinkingBudgets },
    ...profile.cacheRetention === undefined ? {} : { cacheRetention: profile.cacheRetention },
    ...profile.transport === undefined ? {} : { transport: profile.transport },
    ...profile.timeoutMs === undefined ? {} : { timeoutMs: profile.timeoutMs },
    ...profile.websocketConnectTimeoutMs === undefined ? {} : { websocketConnectTimeoutMs: profile.websocketConnectTimeoutMs },
    // The agent recovery layer owns visible attempts; one adapter call is one SDK attempt.
    maxRetries: 0,
  }
}

/**
 * The profile default this exact model can actually take, for DESCRIBING it.
 * A configured level the model does not support yields none rather than
 * throwing: `resolveModel` builds the model catalog, and a catalog that fails
 * takes its whole provider out of every picker — so one mis-set profile field
 * would hide every model on the route, including the ones that support the
 * level. The request path still refuses, which is where a bad configuration
 * belongs: describing what a model can do must not fail because a deployment
 * asked it for something it cannot.
 * @param model - the resolved model descriptor.
 * @param effort - the profile's configured level.
 * @returns the level when this model supports it, otherwise undefined.
 */
function describableReasoningLevel(
  model: Model<Api>,
  effort: ReasoningEffortIdType | ModelThinkingLevel,
): ModelThinkingLevel | undefined {
  return getSupportedThinkingLevels(model).some(level => level === effort)
    ? effort as ModelThinkingLevel
    : undefined
}

/**
 * The level a request that names no effort runs at, when the profile
 * configures none. pi-ai has no level for "the provider's own default": it
 * treats a request without an effort as `off`, and each protocol decides what
 * that sends, as the profile's `reasoningEfforts` field documents. A model
 * without `off` has no such level to report and so has no default.
 * @param model - the resolved model descriptor.
 * @returns `off` when this model supports it, otherwise undefined.
 */
function impliedReasoningLevel(model: Model<Api>): ModelThinkingLevel | undefined {
  return getSupportedThinkingLevels(model).find(level => level === 'off')
}

/** Validate an explicit Harness/profile effort without invoking pi-ai's clamp. */
function resolveReasoningLevel(
  model: Model<Api>,
  effort: ReasoningEffortIdType | ModelThinkingLevel | undefined,
): ModelThinkingLevel | undefined {
  if (effort === undefined) return undefined
  const supported = getSupportedThinkingLevels(model)
  if (supported.some(level => level === effort)) return effort as ModelThinkingLevel
  throw new LlmError(
    `pi-ai provider "${model.provider}" model "${model.id}" does not support reasoning effort "${effort}"`,
    'UNSUPPORTED_REASONING_EFFORT',
  )
}

/**
 * Selectable reasoning efforts for one model, or nothing at all.
 *
 * A model that carries no reasoning metadata — every hand-declared one, and
 * every catalog model pi-ai marks as non-reasoning — is reported by pi-ai as
 * supporting the single level `off`. Passing that through would offer a control
 * that cannot do what it says: `off` is translated to *omitting* the reasoning
 * option, which for such a model is byte-for-byte the same request as naming no
 * effort — so a provider whose own default is to think would keep thinking with
 * `off` selected. Omitting `reasoning` entirely is the seam's way of saying the
 * capability is unavailable, which leaves the surface offering only the
 * provider's default.
 * @param model - the resolved model descriptor.
 * @param defaultLevel - the profile's configured effort, or the level a request that names none runs at.
 * @returns the `reasoning` field, or an empty object when none can be offered.
 */
function reasoningInfo(
  model: Model<Api>,
  defaultLevel: ModelThinkingLevel | undefined,
): Pick<LlmResolvedModelInfo, 'reasoning'> | Record<string, never> {
  if (!model.reasoning) return {}
  const levels = getSupportedThinkingLevels(model)
  return {
    reasoning: {
      efforts: levels.map(level => ({
        id: brandString<ReasoningEffortIdType>(level),
        name: `${level.charAt(0).toUpperCase()}${level.slice(1)}`,
      })),
      ...defaultLevel === undefined ? {} : { defaultEffort: brandString<ReasoningEffortIdType>(defaultLevel) },
    },
  }
}

/** Native header TypeErrors can echo credentials; other plugin errors own their public message. */
function requestHeaderDiagnostic(error: unknown): string {
  if (error instanceof TypeError) {
    return 'TypeError during header preparation; check the contributing plugin\'s header names, values, and configuration'
  }
  return error instanceof Error
    ? error.message
    : 'the contributing plugin threw a non-Error value; throw an Error with a safe diagnostic'
}

/** Prepare request-owned headers without allowing contributors to replace attribution. */
function requestHeaders(
  configured: Readonly<Record<string, string>> | undefined,
  options: GenerateOptions<string>,
  baseURL: string,
  prepare: PiAiAdapterOptions['prepareHeaders'],
): Record<string, string> {
  try {
    const initial = new Headers()
    // Profile aliases overwrite case-insensitively; the Headers constructor appends them.
    for (const [name, value] of Object.entries(configured ?? {})) initial.set(name, value)
    const request: PiAiRequestHeaderContext = Object.freeze({
      provider: options.provider,
      model: options.model,
      baseURL,
      ...options.sessionId === undefined ? {} : { sessionId: options.sessionId },
      ...options.purpose === undefined ? {} : { purpose: options.purpose },
    })
    const headers = prepare === undefined ? initial : prepare(request, initial)
    for (const [name, value] of Object.entries(attributionHeaders())) headers.set(name, value)
    return Object.fromEntries(headers)
  } catch (error) {
    throw new LlmError(
      `pi-ai request header preparation failed for provider "${options.provider}": ${requestHeaderDiagnostic(error)}`,
      'REQUEST_HEADERS', { cause: error },
    )
  }
}

/**
 * pi-ai-backed multi-provider adapter. Each operation reads the current
 * profiles, so a configuration change reaches the next request without a
 * restart; model descriptors come from the collection those profiles built.
 */
export class PiAiAdapter extends LlmAdapter {
  private snapshot: PiAiSnapshot | undefined

  constructor(private readonly config: PiAiAdapterOptions) {
    super()
  }

  override imageRequestPricing(provider: string, model: string): LlmImageRequestPricing | undefined {
    const snapshot = this.current()
    const selected = snapshot.models.getModel(provider, model)
    if (selected === undefined) return undefined
    if (!selected.input.includes('image')) {
      return { priceImages: images => images.map(({ attachment }) => ({ visualTokens: 0, text: textOnlyImageText(attachment) })) }
    }
    const budget = resolveImageRequestBudget(selected, this.profileOf(snapshot, provider))
    // pi-ai counts image occurrences independently of their encoded bytes.
    const visualTokens = estimateTextAndImageContentTokens([{ type: 'image', mimeType: 'image/png', data: '' }])
    return {
      priceImages: (images) => {
        const attachments = this.config.resolveAttachments?.()
        return images.map(({ attachment, offloaded }) => {
          const access = attachments === undefined ? undefined : this.config.resolveImageAccess?.(attachments, attachment)
          if (offloaded) return { visualTokens: 0, text: offloadedImageText(attachment, access) }
          const target = requestImageTarget(attachment, budget)
          return { visualTokens, text: requestImageHandleText(attachment, target, access) }
        })
      },
    }
  }

  override imageRequestTarget(provider: string, model: string, image: ImageAttachmentRef) {
    const snapshot = this.current()
    const selected = this.modelOf(snapshot, provider, model)
    const profile = this.profileOf(snapshot, provider)
    return requestImageTarget(image, resolveImageRequestBudget(selected, profile))
  }

  /**
   * The snapshot for the current profiles. Resolution memoizes its result, so
   * an unchanged configuration is recognized by identity; a changed one gets a
   * brand-new collection, leaving any snapshot an operation already captured
   * untouched for as long as that operation holds it.
   */
  private current(): PiAiSnapshot {
    const profiles = this.config.profiles()
    if (this.snapshot?.profiles === profiles) return this.snapshot
    const models: MutableModels = createModels(this.config.auth)
    for (const profile of profiles.values()) {
      if (profile.piProvider !== undefined) models.setProvider(profile.piProvider)
    }
    const alternates = new Map<string, ResolvedPiAiProviderProfile>()
    for (const profile of profiles.values()) {
      for (const windows of profile.peak.values()) {
        for (const window of windows) {
          for (const candidate of window.providers) {
            // Only a destination the installed catalog describes executes
            // inside this adapter. Any other one is a route the deployment
            // registered, and the LLM service dispatches it there; building a
            // catalog provider for it would claim a route this adapter cannot
            // describe.
            if (catalogProvider(candidate.provider) === undefined) continue
            if (profiles.has(candidate.provider) || alternates.has(candidate.provider)) continue
            const built = buildProvider({
              provider: candidate.provider,
              displayName: candidate.provider,
              models: [...catalogModels(candidate.provider).values()],
              namesCredential: candidate.apiKeyEnv !== undefined,
            })
            models.setProvider(built)
            alternates.set(candidate.provider, catalogAlternateProfile(candidate.provider, built))
          }
        }
      }
    }
    this.snapshot = { profiles, models, alternates }
    return this.snapshot
  }

  /** The clock the peak windows read. */
  private now(): number {
    return this.config.now?.() ?? Date.now()
  }

  /** The profile for one route within one snapshot, or the not-owned failure. */
  private profileOf(snapshot: PiAiSnapshot, provider: string): ResolvedPiAiProviderProfile {
    const profile = snapshot.profiles.get(provider)
    if (profile === undefined) {
      throw new LlmError(`pi-ai adapter does not own provider "${provider}"`, 'NO_ADAPTER')
    }
    return profile
  }

  /** The configured descriptor for one exact route/model pair within one snapshot. */
  private modelOf(snapshot: PiAiSnapshot, provider: string, model: string): Model<Api> {
    const profile = this.profileOf(snapshot, provider)
    const failure = profile.modelErrors.get(model)
      ?? (profile.piProvider === undefined ? profile.catalogError : undefined)
    if (failure !== undefined) throw new LlmError(failure, 'INVALID_CONFIG')
    const resolved = snapshot.models.getModel(provider, model)
    if (resolved === undefined) {
      throw new LlmError(`pi-ai provider "${provider}" has no configured model "${model}"`, 'UNKNOWN_MODEL')
    }
    return resolved
  }

  /**
   * The route one request actually uses: the configured route, or the first
   * candidate of the first peak window containing `now` that serves the model.
   * A destination this adapter cannot describe runs on a route the deployment
   * registered, which `alternateRoute()` hands to the LLM service before this
   * snapshot is chosen; a direct adapter caller keeps the requested route
   * rather than dispatch a provider this snapshot never built.
   * @param snapshot - the frozen resolution.
   * @param provider - the configured route the request named.
   * @param model - the model id.
   * @param now - epoch milliseconds of the request.
   * @returns the provider, model descriptor, profile, and credential reference to execute.
   */
  private routeFor(snapshot: PiAiSnapshot, provider: string, model: string, now: number): EffectiveRoute {
    const primary = this.profileOf(snapshot, provider)
    const windows = primary.peak.get(model)
    const window = windows === undefined ? undefined : selectPeakWindow(windows, now)
    const candidate = window?.providers[0]
    if (candidate !== undefined && catalogProvider(candidate.provider) !== undefined) {
      // A candidate may name another model of its provider; omission keeps the
      // routed model's own id.
      const served = candidate.model === undefined || candidate.model.length === 0 ? model : candidate.model
      // oxlint-disable-next-line typescript/no-non-null-assertion -- validation and registration guarantee both
      const descriptor = snapshot.models.getModel(candidate.provider, served)!
      const configured = snapshot.profiles.get(candidate.provider)
      const profile = configured
        // oxlint-disable-next-line typescript/no-non-null-assertion -- an unconfigured candidate has a synthetic profile
        ?? snapshot.alternates.get(candidate.provider)!
      // The window switches the endpoint, not how the route it names
      // authenticates: that route's own reference applies unless the window
      // names one, which is what keeps a candidate that is a configured route
      // usable without repeating its credential in every window. An
      // installed-catalog alternate has no route profile, so omission there
      // keeps pi-ai's provider-native ambient discovery.
      const apiKeyEnv = candidate.apiKeyEnv === undefined
        ? configured?.apiKeyEnv
        : credentialRef(candidate.apiKeyEnv)
      return {
        provider: candidate.provider,
        model: descriptor,
        profile,
        ...apiKeyEnv === undefined ? {} : { apiKeyEnv },
      }
    }
    return {
      provider,
      model: this.modelOf(snapshot, provider, model),
      profile: primary,
      ...primary.apiKeyEnv === undefined ? {} : { apiKeyEnv: primary.apiKeyEnv },
    }
  }

  override providerInfo(provider: string): LlmProviderInfo {
    // The configured name, not the route key: `displayName` exists so a
    // deployment can label a route, and a label only the configuration surface
    // reads would leave every selector showing the raw key.
    return { id: provider, name: this.current().profiles.get(provider)?.displayName ?? provider }
  }

  override providerRetryPolicy(provider: string): ResolvedRetryPolicy | undefined {
    return this.current().profiles.get(provider)?.retryPolicy
  }

  override listModels(provider: string): Promise<readonly LlmModelInfo[]> {
    return Promise.resolve().then(async () => {
      const snapshot = this.current()
      const profile = this.profileOf(snapshot, provider)
      try { await this.config.resolveApiKey(provider, profile.apiKeyEnv) }
      catch (error) {
        // A route whose named key does not resolve cannot serve a request, so it offers no models until the key is stored.
        if (error instanceof LlmError && error.code === 'MISSING_CREDENTIAL') return []
        throw error
      }
      return snapshot.models.getModels(provider).map((model) => {
        const routing = routingOf(profile, model.id)
        const badge = bundledBadge(provider, model.id)
        return {
          provider,
          id: model.id,
          name: model.name,
          inputModalities: [...model.input],
          ...badge === undefined ? {} : { badge },
          ...routing === undefined ? {} : { routing },
        }
      })
    })
  }

  override resolveModel(
    provider: string,
    model: string,
    _signal?: AbortSignal,
  ): Promise<LlmResolvedModelInfo> {
    return Promise.resolve().then(() => {
      const snapshot = this.current()
      return this.modelInfo(snapshot, provider, model)
    })
  }

  /**
   * Describe one execution route. The reported provider is always the route the
   * request named, so the session log keeps its stable identity; capacities and
   * reasoning levels come from the descriptor actually dispatched.
   * @param provider - the configured route the caller named.
   * @param model - the model id the caller named.
   * @param descriptor - the model descriptor actually dispatched.
   * @param profile - the execution profile supplying the configured reasoning level.
   * @param configuredMaxTokens - the request default cap the deployment configured, if any.
   * @param routing - peak routing this route declares for the model, if any.
   * @returns the resolved model information.
   */
  private describe(
    provider: string,
    model: string,
    descriptor: Model<Api>,
    profile: ResolvedPiAiProviderProfile,
    configuredMaxTokens: number | undefined,
    routing: LlmModelRouting | undefined,
  ): LlmResolvedModelInfo {
    // A configured level this model cannot take describes as no default, so
    // the request path still refuses it instead of running at `off`.
    const defaultLevel = profile.reasoning === undefined
      ? impliedReasoningLevel(descriptor)
      : describableReasoningLevel(descriptor, profile.reasoning)
    return {
      provider,
      id: model,
      name: descriptor.name,
      inputModalities: [...descriptor.input],
      ...routing === undefined ? {} : { routing },
      context: { contextWindow: descriptor.contextWindow },
      ...configuredMaxTokens === undefined ? {} : { defaultMaxTokens: configuredMaxTokens },
      ...reasoningInfo(descriptor, defaultLevel),
      ...conversationUpdates(descriptor),
    }
  }

  private modelInfo(snapshot: PiAiSnapshot, provider: string, model: string): LlmResolvedModelInfo {
    const profile = this.profileOf(snapshot, provider)
    // Only a cap the deployment configured is a request default; the
    // catalog's `maxTokens` sizes the model and stops there.
    return this.describe(
      provider,
      model,
      this.modelOf(snapshot, provider, model),
      profile,
      profile.configuredMaxTokens.get(model),
      routingOf(profile, model),
    )
  }

  /**
   * The route a peak window sends one request to when this adapter cannot
   * execute the destination itself. A destination the installed catalog
   * describes stays local: the snapshot materializes it without a configured
   * route. Any other destination is a route the deployment registered, which
   * the LLM service executes while this route keeps the call's identity.
   * @param provider - provider route the caller named.
   * @param model - exact model id the caller named.
   * @returns the registered route to execute, or `undefined` to execute locally.
   */
  override alternateRoute(provider: string, model: string): LlmAlternateRoute | undefined {
    const windows = this.current().profiles.get(provider)?.peak.get(model)
    if (windows === undefined) return undefined
    const window = selectPeakWindow(windows, this.now())
    if (window === undefined) return undefined
    // oxlint-disable-next-line typescript/no-non-null-assertion -- validation refuses an empty window
    const candidate = window.providers[0]!
    if (catalogProvider(candidate.provider) !== undefined) return undefined
    return {
      provider: candidate.provider,
      model: candidate.model === undefined || candidate.model.length === 0 ? model : candidate.model,
    }
  }

  override prepareCall(provider: string, model: string, _signal?: AbortSignal): Promise<PreparedAdapterCall> {
    const snapshot = this.current()
    const effective = this.routeFor(snapshot, provider, model, this.now())
    const primary = this.profileOf(snapshot, provider)
    return Promise.resolve({
      model: this.describe(
        provider,
        model,
        effective.model,
        effective.profile,
        primary.configuredMaxTokens.get(model),
        routingOf(primary, model),
      ),
      stream: options => this.streamWithSnapshot(options, snapshot, effective),
    })
  }

  stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const snapshot = this.current()
    return this.streamWithSnapshot(options, snapshot, this.routeFor(snapshot, options.provider, options.model, this.now()))
  }

  private async * streamWithSnapshot(
    options: GenerateOptions,
    snapshot: PiAiSnapshot,
    effective: EffectiveRoute,
  ): AsyncIterable<StreamChunk> {
    if (options.stop !== undefined) {
      throw new LlmError('llm-pi-ai does not support GenerateOptions.stop', 'UNSUPPORTED_OPTION')
    }
    // One capture per stream call, taken before any await: the profile, the
    // model descriptor, and the collection all come from the same immutable
    // snapshot, and the credential freezes with them. A configuration change
    // mid-request builds a separate snapshot, so this request finishes under
    // the one it started with and the next call picks up the new one.
    const profile = effective.profile
    const model = effective.model
    const updates = conversationUpdates(model)
    // pi-ai collapses Anthropic tool updates without an initially active declaration.
    const tools = options.tools ?? []
    const needsPlaceholder = model.api === 'anthropic-messages' && updates.toolUpdate === 'in-history'
      && tools.every(tool => tool.deferLoading === true)
      && options.messages.some(message => message.role === 'developer'
        && message.content.some(block => block.type === 'tool-addition' || block.type === 'tool-removal'))
    const request = needsPlaceholder
      ? { ...options, tools: [ANTHROPIC_TOOL_UPDATE_PLACEHOLDER, ...tools] }
      : options
    const reasoning = resolveReasoningLevel(
      model,
      options.reasoningEffort ?? profile.reasoning,
    )
    const apiKey = await this.config.resolveApiKey(effective.provider, effective.apiKeyEnv)

    const consumer = new AbortController()
    const upstream = options.signal === undefined
      ? consumer.signal
      : AbortSignal.any([options.signal, consumer.signal])
    const streamIdleTimeoutMs = profile.streamIdleTimeoutMs
    using watchdog = idleWatchdog(upstream, streamIdleTimeoutMs, 'LLM_STREAM_IDLE_TIMEOUT')

    try {
      const containsImage = options.messages.some(message => contentHasImage(message.content))
      if (containsImage && !model.input.includes('image')) {
        throw new LlmError(`pi-ai model "${model.id}" does not support image input`, 'UNSUPPORTED_CONTENT')
      }
      const attachments = containsImage ? this.config.resolveAttachments?.() : undefined
      if (containsImage && attachments === undefined) {
        throw new LlmError('pi-ai image input requires the durable attachment service', 'UNSUPPORTED_CONTENT')
      }
      const onReplayDegrade = (reason: string): void => {
        this.config.onReplayDegrade?.({ provider: options.provider, model: options.model, reason })
      }
      const prefixDigests: PrefixDigests = new Map()
      const converted = attachments === undefined
        ? toPiContext(request, undefined, onReplayDegrade, updates.systemPromptUpdate === 'in-history', prefixDigests)
        : await toPiContext({ ...request, signal: watchdog.signal }, {
          attachments,
          resolveImageAccess: ref => this.config.resolveImageAccess?.(attachments, ref),
          maxRequestImageBytes: profile.maxRequestImageBytes,
          maxRequestImages: profile.maxRequestImages,
          imageOffloadCountQuantum: profile.imageOffloadCountQuantum,
          requestImagePolicy: resolveImageRequestBudget(model, profile),
        }, onReplayDegrade, updates.systemPromptUpdate === 'in-history', prefixDigests)
      const manualThinking = model.reasoning && reasoning !== undefined && reasoning !== 'off'
        && (model as Model<'anthropic-messages'>).compat?.forceAdaptiveThinking !== true
      const { context, digest } = bindThinkingToPrefix(converted, model.api, prefixDigests, manualThinking, (count) => {
        this.config.onThinkingOmitted?.({ provider: options.provider, model: options.model, count })
      })
      // The last response decides: pi-ai reports each one, and a call it
      // resends ends on the response to the request it sent last.
      let lastResponse: ProviderResponse | undefined
      const streamOptions: SimpleStreamOptions = {
        ...profileOptions(profile, reasoning, apiKey),
        onResponse: (response) => { lastResponse = response },
        ...options.temperature === undefined ? {} : { temperature: options.temperature },
        ...options.maxTokens === undefined ? {} : { maxTokens: options.maxTokens },
        ...options.sessionId === undefined ? {} : { sessionId: String(options.sessionId) },
        signal: watchdog.signal,
        headers: requestHeaders(profile.headers, options, model.baseUrl, this.config.prepareHeaders),
      }
      // Chunks before the first content stay buffered so a sign-in the provider
      // rejected can be exchanged and the request retried without replaying
      // output the caller already saw.
      let buffered: StreamChunk[] = []
      let streaming = false
      let retried = false
      for (;;) {
        // Each attempt reports its own response: the one a sign-in exchange
        // replaced must not classify the retry.
        lastResponse = undefined
        const events = snapshot.models.streamSimple(model, context, streamOptions)
        const chunks = toStreamChunks(events, model.contextWindow, options.signal, model.id, digest, () => lastResponse)
        const iterator = chunks[Symbol.asyncIterator]()
        let exhausted = false
        let retry = false
        try {
          while (true) {
            const result = await watchdog.next(iterator)
            if (result.done) {
              exhausted = true
              return
            }
            const chunk = result.value
            if (streaming) {
              yield chunk
              continue
            }
            if (chunk.type === 'finish') {
              let final: StreamChunk = chunk
              const failure = chunk.reason.kind === 'error' ? chunk.reason.failure : undefined
              if (!retried && failure !== undefined && effective.apiKeyEnv === undefined
                && INVALIDATED_OAUTH_TOKEN.test(failure.message)) {
                retried = true
                const outcome: OAuthRefreshOutcome = this.config.refreshOAuth === undefined
                  ? 'unsupported'
                  : await this.config.refreshOAuth(effective.provider)
                if (outcome === 'refreshed') {
                  buffered = []
                  retry = true
                  break
                }
                if (outcome === 'failed') {
                  final = {
                    type: 'finish',
                    reason: {
                      kind: 'error',
                      failure: { ...failure, code: 'PI_AI_ERROR', message: signInAgainMessage(effective.provider) },
                    },
                  }
                }
              }
              for (const held of buffered) yield held
              buffered = []
              yield final
              continue
            }
            buffered.push(chunk)
            if (chunk.type !== 'usage') {
              streaming = true
              for (const held of buffered) yield held
              buffered = []
            }
          }
        } finally {
          if (!exhausted && !retry) {
            consumer.abort('pi-ai stream consumer stopped')
            // A demand the deadline abandoned can stay pending forever, and this
            // generator queues its return behind it; the abort above owns SDK termination.
            /* v8 ignore next -- the detached drain only rejects while unwinding an abandoned stream. */
            void iterator.return(undefined).catch(() => {})
          }
        }
      }
    } catch (error: unknown) {
      if (timeoutOf(watchdog.signal, 'LLM_STREAM_IDLE_TIMEOUT') !== undefined) {
        throw new LlmError(`pi-ai stream idle timeout after ${streamIdleTimeoutMs}ms`, 'TIMEOUT', { cause: error })
      }
      if (options.signal?.aborted) {
        throw new LlmError('pi-ai request aborted by caller', 'ABORTED', { cause: error })
      }
      throw error
    } finally {
      consumer.abort('pi-ai stream consumer stopped')
    }
  }
}
