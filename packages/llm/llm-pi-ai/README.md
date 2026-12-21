---
description: "The pi-ai-backed multi-provider adapter for users and maintainers routing the harness LLM service through pi-ai catalogs and hand-declared gateways."
kind: "package-reference"
---

# @deepseek-ai/dsh-llm-pi-ai

English | [中文](README.zh.md)

## Summary

`@deepseek-ai/dsh-llm-pi-ai` routes model requests to multiple pi-ai providers, OpenAI-compatible gateways, or self-hosted servers from one configuration. Installed pi-ai providers supply defaults; this build bundles Ollama Cloud and Akamai Inference and derives Fireworks Nexus from its Fireworks catalog; custom routes declare their own endpoint and protocol. Profiles, credentials, and per-model peak destinations resolve per request, so settings changes take effect on the next request without a restart. Supported providers can use stored OAuth or interactive-key sign-in with cross-process refresh locking and background refresh while the adapter runs. The package may start with no routes and activate when user settings add them.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount this plugin when a composition routes model requests through pi-ai's provider catalogs or through gateways that pi-ai's installed catalog does not describe. The `providers` dictionary configures the routes of the row itself: each key is the provider route name a request selects with `GenerateOptions.provider`. A composition layer that adds a route without restating that dictionary writes a [provider row](#add-a-route-from-another-composition-layer) instead.

The adapter accepts the LLM service's [request-only user inputs](../llm/README.md#use-this-package) alongside durable history. User identity and attribution do not enter pi-ai content; assistant replay metadata and tool-call correlation remain attached to durable messages.

### When to choose it

Choose this adapter when the same composition serves several providers, when a route needs pi-ai's catalog defaults with a few fields corrected, or when a hand-declared gateway must be reached through its own endpoint and protocol. Choose `dsh-llm-deepseek` for the direct DeepSeek route when the deployment needs no other provider. Both adapters can be mounted together because their route names do not collide; registering a route another adapter already owns fails plugin loading.

### Routes this build bundles

pi-ai's installed catalog is the authoritative answer for every provider it ships, and a route it names uses that answer. A provider pi-ai has never heard of gets nothing from it, which is why this build bundles **Ollama Cloud** (`ollama-cloud`): a profile naming only a credential resolves `https://ollama.com/v1`, the OpenAI Responses protocol, and the service's models with their real context windows, output caps, input modalities, and reasoning levels. The DeepSeek V4.1 Flash snapshots carry the shared name `DeepSeek-V4.1-Flash` and show their build number, `1017` or `1214`, as the selector badge. The route key is the cloud service's; a local Ollama server stays a hand-declared route under whatever id the deployment gives it. Nothing about the bundled route needs configuration, and nothing about it is hardcoded against a profile: naming `baseURL`, `api`, `models`, or `modelOverrides` still wins field by field, so repointing the route at a proxy or correcting one capacity works exactly as it does on a catalog route. A model the bundle does not name resolves from the route's `defaultContextWindow` and `defaultMaxTokens` like any hand-declared entry. Selectors show the bundled product name where a profile names none. **Akamai Inference** (`akamai`) is bundled the same way over OpenAI Chat Completions at `https://api.akamai-inference.com/v1`, with the eleven chat models its model pages list after the December 21, 2026 retirement.

**Fireworks Nexus** (`fireworks-nexus`) is a derived route for the Nexus subscription. It keeps the installed Fireworks protocol implementations and per-model compatibility and reasoning metadata, but serves the model ids from a recorded `nexus model list --json` snapshot (the short id, or the full resource id for a router whose short id the gateway does not resolve yet) with Nexus's display names, context and output limits, and image support. Nexus Auto, the selected DeepSeek aliases and 1017 snapshots (`auto`, `deepseek-flash-latest`, `deepseek-v4p1-flash`, `deepseek-v4p1-flash-1017`, `deepseek-v4p1-flash-1017-flex`, and `deepseek-v4p1-flash-1017-ultrafast`), and spot- or flex-spot-serving routers (`serverlessMode: "spot"`, `serverlessMode: "flex-spot"`) are omitted. Flex-serving routers (`serverlessMode: "flex"`) are served. The 1214 snapshots show the shared name `DeepSeek V4.1 Flash` (and `DeepSeek V4.1 Flash Ultra-fast`, `DeepSeek V4.1 Flash Flex`) with a `1214` badge instead of repeating the build number in the name. The route authenticates only through its own credential reference, such as `apiKeyEnv: FIREWORKS_NEXUS_API_KEY`; it never borrows the base provider's native `FIREWORKS_API_KEY` lookup, and `fireworks` stays unchanged. A model the recorded list does not name is unavailable on it.

Reasoning levels on a bundled route come from the bundle rather than from configuration. A model whose endpoint keeps thinking whatever it is asked offers no `off` level, so a selector never presents a setting the provider ignores. Every level carries its own wire spelling, and `off` is sent as the parameter value that suppresses thinking rather than as an omitted field.

### Configure provider routes

Each profile may set a `retryPolicy`; omission uses normal mode with five retries. `apiKeyEnv` is a credential reference resolved per request through the harness credential seam, so no secret enters the configuration file; a reference that resolves to nothing fails the request with `MISSING_CREDENTIAL`. Omitting it leaves the route configured-but-keyless, which for an installed catalog route defers to pi-ai's provider-native ambient discovery.

```yaml
- name: '@deepseek-ai/dsh-llm-pi-ai'
  config:
    providers:
      openai:
        apiKeyEnv: OPENAI_API_KEY
        baseURL: https://proxy.example.com:8443
        reasoning: high
        requestImagePixelBudget: 4194304 # total pixels; 2048 by 2048 default
        requestImageMaxDimension: 3000  # override catalog width and height limits
        requestImageMaxBytes: 1048576   # hard per-image cap before allocation
        requestImageBudgetCount: 20     # fixed number of equal budget shares
        maxRequestImageBytes: 20971520   # accumulated base64 payload
        maxRequestImages: 50             # retained image occurrences
        imageOffloadCountQuantum: 10     # oldest images offloaded per count overflow
        retryPolicy:
          mode: normal
          maxRetries: 3
      anthropic:
        apiKeyEnv: ANTHROPIC_API_KEY
        models:
          - id: claude-sonnet-4-6
            contextWindow: 200000
      acme-gateway:
        displayName: Acme Gateway
        apiKeyEnv: ACME_GATEWAY_API_KEY
        api: openai-completions
        baseURL: https://gateway.acme.example/v1
        compat:
          thinkingFormat: deepseek
        models:
          - id: acme-think
            name: Acme Think
            contextWindow: 262144
            defaultReasoningEffort: high
            reasoningEfforts:
              off:
              high: high
```

| Field | Default | Meaning |
|---|---|---|
| `apiKeyEnv` | absent | Credential reference resolved per request; omission defers to pi-ai ambient discovery |
| `displayName` | provider name | Label shown by selector surfaces |
| `api` | catalog protocol | Wire protocol; only needed for routes the catalog does not supply |
| `baseURL` | catalog endpoint | Endpoint of every model on the route |
| `models` | installed catalog | Replaces the route's catalog wholesale; each entry defaults from the installed model |
| `modelOverrides` | none | Reshapes individual installed-catalog models without replacing the rest |
| `compat` | catalog detection | Wire-compatibility switches for unrecognized endpoints |
| `defaultContextWindow` | `1,000,000` | Capacity fallback for undescribed models |
| `defaultMaxTokens` | `128,000` | Output-cap fallback for undescribed models |
| `requestImagePixelBudget` | `4,194,304` | Total-pixel budget for each deterministic request image |
| `requestImageMaxDimension` | Catalog limit for each dimension, or 2000 px if missing | Sets the maximum width and height of each request image to the same value |
| `requestImageMaxBytes` | catalog base64 cap converted to raw bytes; otherwise `1 MiB` | Hard per-image cap before allocation; an explicit value overrides the catalog cap |
| `requestImageBudgetCount` | `20` | Fixed divisor of the aggregate image budget; independent of retained image count |
| `maxRequestImageBytes` | `20 MiB` | Aggregate base64 image-payload bound; a request whose retained images exceed it fails with `IMAGE_OFFLOAD_REQUIRED` |
| `maxRequestImages` | `50` | Retained request-image count bound; a request whose retained images exceed it fails with `IMAGE_OFFLOAD_REQUIRED`. The default follows Azure OpenAI's 50-image limit; raise it on routes whose provider accepts more images |
| `imageOffloadCountQuantum` | `10`, capped at `maxRequestImages` | Oldest images offloaded per count overflow |
| `retryPolicy` | normal, 5 retries | Provider-owned retry policy executed by `dsh-llm-retry` |

The adapter reads `inputLimits.images.resize` from the selected provider and model. Without a `requestImageMaxDimension` override, it uses the catalog width and height independently and defaults each missing limit to 2000 pixels. `requestImagePixelBudget` still limits total pixels.

The catalog also supplies the per-image base64 byte limit. `requestImageMaxBytes` overrides the per-image cap in raw encoded bytes. The effective hard limit is `min(3 × floor(maxRequestImageBytes / (4 × requestImageBudgetCount)), requestImageMaxBytes or catalog cap or 1 MiB)`, with the catalog cap converted using `3 × floor(catalogBytes / 4)`. Configuration must allow at least four aggregate base64 bytes per budget share. Defaults allocate 0.75 MiB per image, so 20 images at that limit use at most 20 MiB of base64 payload. Budget shares stay fixed as history grows. `maxRequestImages` separately controls retained occurrences.

pi exposes no separate soft-byte target: the shared encoder's `imageTargetBytes` equals its effective `maxImageBytes`. After the quality ladder, images that still exceed the limit are resized and re-encoded until they fit; an impossible limit fails explicitly. Stored attachments stay unchanged. Image descriptors and screenshot coordinates use the final encoded dimensions. Increase `requestImageBudgetCount` for smaller per-image allocations, or decrease it for larger ones; the aggregate cap still applies to actual payloads.

The generated [configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-llm-pi-ai) is the exhaustive source for every accepted field and its JSDoc.

<a id="add-a-route-from-another-composition-layer"></a>
### Add a route from another composition layer

A patch that sets `providers` replaces the whole dictionary of the layers before it, so a layer that only adds a route writes a row of the provider plugin, `@deepseek-ai/dsh-llm-pi-ai/provider`. The row's config is the route key in `provider` and the profile fields of the table above beside it. A deployment's home patch adds its providers this way and leaves the dictionary in the profile patch, which the Models page writes, as it is.

```yaml
- insert:
    - id: llm-pi-ai-team-gateway
      name: '@deepseek-ai/dsh-llm-pi-ai/provider'
      config:
        provider: team-gateway
        displayName: Team Gateway
        apiKeyEnv: TEAM_GATEWAY_API_KEY
        api: openai-completions
        baseURL: https://gateway.team.example/v1
        models:
          - id: team-large
```

The adapter row serves the routes of the provider rows together with its dictionary's. When several declarations name one route, the one that comes last in the composed entry list is in effect, and the dictionary takes the position of the adapter's row: a row that a home patch or a `--patch` overlay adds replaces the dictionary entry of the same route, and that entry serves again once the row is gone. A route key selects one profile, so a deployment whose provider must be offered beside a person's own provider of the same vendor gives its row a route key of its own and a `displayName`. Only a route key that names an installed pi-ai provider inherits that provider's endpoint, protocol, and models; a row under any other key declares `api`, `baseURL`, and `models`.

Settings gives each provider row a form of its own under the row's id, and the configuration editor refuses a write to a row that a home patch or an overlay adds. The Models page recognizes that form as a pi-ai profile: it lists the row's route beside the dictionary's routes, offers no deletion for it, and opens it as a pi-ai card with the config the row runs with. A key typed there is stored under the credential reference the row names.

### Sign in to a provider

A provider pi-ai ships a login for can be signed into through the harness authorization seam: the flow offers OAuth or an interactive key prompt (a key is typed into pi-ai's own login prompt, not into the settings form), and the resulting credential is stored in the harness credential store at `llm-pi-ai/<provider id>`. The stored sign-in authenticates its route beneath any `apiKeyEnv` override and refreshes itself under the store's cross-process lock; signing out deletes the stored record. A hand-declared route key outside the record grammar — a lowercase hyphenated identifier — cannot be signed into, because a record write for it refuses with `LlmError('UNSTORABLE_PROVIDER_ID')`; such a route authenticates through `apiKeyEnv` or ambient provider settings instead.

The stored sign-in refreshes itself shortly before the issuer's recorded expiry. When the issuer revokes an access token earlier, the rejected request exchanges the refresh token once inside the credential store's lock and retries on the new grant, so a revoked-but-refreshable sign-in needs no human. If the exchange is refused, the stream reports that signing in again is required instead of leaving the provider's raw rejection.

While the adapter runs, it also scans stored OAuth grants for active route profiles that use stored sign-in (a profile naming no `apiKeyEnv`) and refreshes a grant before its recorded expiry under the same store lock, on the `oauthRefresh.intervalMs` schedule. The first scan runs at startup, so a grant that expired while the installation was stopped is exchanged before any request; later scans repeat on that interval. `oauthRefresh.enabled` disables the scans, `oauthRefresh.leadMs` caps how early before expiry a grant refreshes (a grant with less than four times that lead remaining refreshes after three quarters of its remaining lifetime), and `oauthRefresh.intervalMs` also sets the retry cadence after a failed exchange while the grant remains unexpired. A scan skips a grant another process or login already replaced; a failed exchange keeps the grant, logs the first failure of its streak, and stops retrying once the grant's recorded expiry passes.

`openai` is the one provider whose sign-in names the app installation rather than the route. [OpenAI's guide](https://developers.openai.com/siwc/token-sharing-open-source) covers that flow for open-source and locally hosted apps: the client registers dynamically, asks the user to authorize ChatGPT plan usage, and sends a stable `ext_agent_host_id` for the host that runs it. This adapter persists that host id at `$DSH_HOME/agent-host-id` before the first sign-in and presents it as `urn:uuid:<uuid>`; the id is not a credential and does not travel with a credential copied to another host. The Codex flow opens by offering a headless device-code grant beside its browser one; this adapter answers that question with the browser step, because the surface completes through the browser or through the redirect URL a remote browser shows and has nothing to do with a code typed on another page. The harness introduces itself as `deepseek-harness`, and it names the two account sign-ins itself: OpenAI publishes "Continue with ChatGPT" for the `openai` flow, and the `openai-codex` flow appears as "OpenAI (ChatGPT plan)" because pi-ai's own name counts the two tiers it was written against where OpenAI's help center admits Go, Plus, Pro, and Business subscribers. The flow is offered only when the deployment sets `chatGptSignIn: true`, because enabling it asks the user to spend their ChatGPT plan here; otherwise the route signs in with an API key. Eligibility is OpenAI's to answer: [their help center](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites) names Go, Plus, Pro, and Business subscribers for plan usage, the flow's authorization either grants it or refuses it, and the request path answers `subscription_sharing_user_not_eligible` for a refused user, workspace, or policy. A Business workspace adds a second gate this adapter does not read: Standard and Premium seats spend the included allowance under the workspace's own controls, a usage-based seat spends workspace credits and only with permission, so the same sign-in may authorize inference in one workspace and not in another. The consent screen, the plan's limits, the usage settings, and the [Sign in with ChatGPT Terms](https://openai.com/policies/sign-in-with-chatgpt-terms/) the integration runs under are OpenAI's, so this adapter states them and claims nothing further. Those terms also fix the shape of what an integrating app may do — the request comes from the user's own runtime, the plan serves the user who signed in and the app they connected, and the sign-in itself stays free of charge to them — which is why this adapter stores one credential on the host that runs it and never shares a plan across people. A paid or remotely hosted service needs OpenAI's [sign-in-with-ChatGPT process](https://openai.com/form/sign-in-with-chatgpt-interest/) first, and one person's plan must not serve several people.

### Resolve the model catalog

A profile's `models` list replaces the route's installed catalog rather than extending it; each entry defaults its unset fields from the installed model of the same id, so narrowing a route to two models, correcting one capacity, or adding a model newer than the installed catalog are one-line edits. `modelOverrides` reshapes individual installed-catalog models without that cost — correct one model, keep the other thirty-seven — and is refused when set beside a `models` list, on a hand-declared route, or naming a model the catalog does not describe, because a silently unchanged model would be a typo someone hunts for later.

### Switch providers during published peak hours

A `models` entry may declare `peak`: the destinations the model's requests go to during its published peak window. The period is the provider's price policy rather than a deployment preference, so it ships with the catalog data of the models that publish an off-peak rate, and configuration names only where requests go meanwhile. Ollama Cloud prices `deepseek-v4.1-flash:1017` and `deepseek-v4-pro:0813` at peak from 12:00 to 18:00 UTC on weekdays, and at the off-peak rate at every other hour and all weekend.

```yaml
providers:
  ollama-cloud:
    apiKeyEnv: OLLAMA_CLOUD_API_KEY
    models:
      - id: deepseek-v4.1-flash:1017
        peak:
          - provider: opencode-go
            model: kimi-k3
            apiKeyEnv: OPENCODE_GO_API_KEY
```

The route keeps its own provider, endpoint, and display name, so the Session log and every selector keep one stable identity while the wire request follows the window.

A destination need not belong to this adapter. One the installed catalog does not describe executes through the route the deployment registers under that id — `deepseek-official` is the native DeepSeek route this build mounts beside this adapter — and the LLM service dispatches there with the configured route's identity:

```yaml
providers:
  ollama-cloud:
    apiKeyEnv: OLLAMA_CLOUD_API_KEY
    models:
      - id: deepseek-v4.1-flash:1017
        peak:
          - provider: deepseek-official
            model: deepseek-flash
```

A registered destination resolves its own credential, so its window names no `apiKeyEnv`. The first destination is the one used.

A destination the installed catalog describes runs inside this adapter, with or without a profile of its own; configuration refuses one that does not serve the model it will receive. A destination this adapter cannot describe runs on the route the deployment registered under that id, which owns its models and credential; a settings write refuses one no adapter serves, and a YAML load fails the first request that needs it. That model is the destination's own `model` when it names one and the routed model's id otherwise, so a window may move the request to another model of the same provider or of another one. A catalog destination's `apiKeyEnv` is resolved per request exactly as a route's own is; one that is also a configured route keeps that route's credential when the destination names none, while a catalog-only one defers to pi-ai's provider-native ambient discovery. A destination that runs on its own route refuses `apiKeyEnv`.

Declaring `peak` on a model this build ships no window for is refused at load, because a period configuration cannot answer is a routing rule that would never fire. A stored entry that still carries a period from an earlier shape is read for its destination, and the shipped period wins.

The reported identity does not change: the configured provider, model id, reasoning effort, and the Session log stay as selected, while the wire request goes to the candidate the window names — that candidate's model when it names one, otherwise the routed model's own id — and the capacities come from the descriptor the executing route holds for it. An operator who needs the backend that physically served a request reads that provider's own records. The model catalog advertises the windows, so a selector can mark the model while one is active. History sent to another adapter's route starts from provider-neutral content, because replay state belongs to the adapter that produced it.

### Run with reasoning and wire compatibility

`reasoningEfforts` declares a model's selectable thinking levels: each key is a level selectors offer, its value the spelling dispatch sends on the wire, so `max: ultra` renames a level for a gateway with its own vocabulary. Declaring `off` states that the model can turn reasoning off; its value may stay empty, and pi-ai then sends the protocol's own instruction: `reasoning.effort: "none"` on the Responses protocols, `thinking: {type: disabled}` on Anthropic Messages, and nothing on Chat Completions unless `compat.thinkingFormat` selects a vendor form. Without `off`, the Responses protocols and Anthropic Messages send no reasoning parameter; the `deepseek` and `openrouter` forms send nothing either, while the `zai`, `qwen`, and `qwen-chat-template` forms still send their off field, and Gemini sends a zero thinking budget or, for a model that takes levels, the lowest level. Omitting the field keeps the installed catalog entry's capability; `false` declares a non-reasoning model. `compat` switches reshape the request for endpoints pi-ai cannot recognize — which role carries the system prompt, which field caps output, how a thinking level travels — configurable per route and per model. A model neither the entry nor the installed catalog sizes takes the route's `defaultContextWindow` and `defaultMaxTokens` fallbacks.

Exact-model metadata lists `reasoning.efforts` from least to greatest selectable effort. A configuration function can select from that list before `prepareCall()` validates the concrete effort. The adapter receives only the resolved controls. A model's `defaultReasoningEffort` (on a `models` entry or `modelOverrides`) sets the level a request uses when it names none; the level must be one the resolved model offers, or resolution refuses the route. The profile's route `reasoning` wins over the model default, which wins over `off`: pi-ai runs a request that names no effort at `off`, so a model that supports `off` reports it as `defaultEffort` unless the model or profile sets another level, and a model without `off` reports no default unless the model sets one; its request then carries what its protocol sends without `off`. Selecting `off` does not guarantee disabled reasoning: a protocol that expresses it by omitting the reasoning field leaves the gateway's default in effect. Reasoning tokens at any selected level count toward the request's output cap.

For self-hosted Chat Completions endpoints, `thinkingTokenBudgetField` selects the reasoning-budget parameter, and `vllmPriority` sets an integer scheduler priority when the server enables priority scheduling. Template arguments accept `$var: thinking.budget`. `openai-responses` gateways can set `supportsMaxOutputTokens: false` to omit `max_output_tokens`; Azure and Codex transports ignore this shared compatibility field. These controls are opt-in; catalog-owned Anthropic effort and fallback capabilities are not configurable switches.

An `anthropic-messages` route whose endpoint accepts them can declare `supportsMidConvoSystemMessages` and `supportsMidConvoToolChanges`. Declared together, they keep the request's `tools` list unchanged while tools are added or removed during a conversation: the route sends each change as a `tool_addition` or `tool_removal` block in a later `system` message, with the `inline-tools-2026-09-15` beta. A model the installed catalog does not list needs this declaration on every route, because it has no catalog entry to inherit the capabilities from. `supportsMidConvoToolChanges` alone has no effect. A catalog route whose endpoint does not accept these request forms sets the field to `false` and then sends the current tools in `tools`. A route that sets its own `anthropic-beta` header must name that beta there, because the configured header replaces the list pi-ai computes.

A Gemini route takes `thinkingConfig` and `requiresToolCallId`. The installed catalog sets both on its Google models. For a model it does not list, pi-ai decides from the model id, so a Gemini 3 or later model under an id that pi-ai does not recognize, such as `gemini-helium` on a hand-declared route, receives a token budget and no tool call ids until the route or model sets `thinkingConfig: level` and `requiresToolCallId: true`.

### Change configuration at runtime

Each operation captures the current `providers` Config reference. New or changed provider profiles are validated before form persistence; unchanged catalog failures remain editable. Route-set or retry-policy changes update registration atomically, preserving previous routes if another adapter owns a requested route. A provider row applies a changed profile field in place and validates the changed row before it is stored; a row whose route another adapter owns fails alone. After a configuration reload moves rows, the adapter re-evaluates which declaration of each route is in effect.

### Discover models from endpoints

The plugin answers "which models can this provider serve?" for a route a configuration surface is editing or drafting. A route the installed catalog ships — or one this build bundles — is answered from that catalog with no network call, preserving its `input` array as discovery `inputModalities`; only a route neither describes is interrogated over the wire. `openai-completions` and `openai-responses` use `GET {baseURL}/models` with bearer auth, while `anthropic-messages` uses native `GET /v1/models?limit=1000` semantics with `x-api-key` and `anthropic-version`; its listing URL accepts the API root with or without a trailing `/v1` because gateway documentation publishes both spellings, and only that listing URL normalizes the segment, so model requests receive the configured `baseURL` unchanged. `google-generative-ai` uses `GET {baseURL}/models?pageSize=1000` with `x-goog-api-key`, because its `baseURL` already carries the API version, such as `/v1beta`. A named configured route supplies its stored credential and profile `headers` inside the Host, so deployment headers configured through `cordis.patch.yml` or Cordis config reach model discovery without becoming discovery-request or Models-page fields; a key typed into the form still wins over the stored credential. The parser accepts either the standard `data` array or an enriched `models` map, normalizing each candidate's id, display name, context window, and output-token cap; Anthropic's `max_input_tokens` and `max_tokens` feed the same capacity fields, a map key remains the request id even when its entry names a different canonical id, primitive-valued map properties are ignored, and a missing display name falls back to that request id. A Gemini reply is a `models` array instead: each `name` without its `models/` prefix becomes the request id, `displayName`, `inputTokenLimit`, and `outputTokenLimit` fill the same fields, and an entry whose `supportedGenerationMethods` omits `generateContent` is skipped. The reply is candidate metadata a surface may offer for adoption — nothing is stored, and `cordis.patch.yml` remains the only thing that decides what a route serves.

### Failures and recovery

A route pi-ai does not ship and this build does not bundle needs `api`, `baseURL`, and a non-empty `models` list; an unserviceable profile is refused where it is written, naming the route and model. A bundled route needs none of them, and a profile that names only a credential is serviceable as written. Failures carry stable codes: a credential that cannot be used fails with `INVALID_CREDENTIAL` naming the route and reference, a route whose `apiKeyEnv` reference resolves to nothing fails with `MISSING_CREDENTIAL`, an unconfigured model fails with `UNKNOWN_MODEL`, and terminal provider failures distinguish `QUOTA` from transient `RATE_LIMIT`. `GenerateOptions.stop` is rejected with `UNSUPPORTED_OPTION` because pi-ai's common streaming UI cannot guarantee it across providers.

Config updates strictly validate changed providers. Initial loading retains stored catalog failures as editable provider diagnostics; unchanged failed providers do not block edits elsewhere. Serviceable models remain selectable, and unresolved models fail before network I/O. Repairing or deleting the offending configuration clears its diagnostic.

Changing `displayName`, `apiKeyEnv`, or `baseURL` without resolving the provider's model errors still rejects the save. For example, renaming an OpenRouter route whose model `111` needs an `api` cannot be saved on its own: repair or remove that model in the same editor draft, then save the complete provider configuration. Intermediate repairs remain in the draft until the whole provider validates; other providers can be saved independently.

Model discovery resolves each route’s credential configuration. A missing required credential yields an empty catalog; other resolution errors propagate. Routes with native authentication or no required key retain their configured catalog. This check does not probe the inference endpoint.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains the design behind the adapter; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design philosophy

The adapter is built on immutable snapshots and per-operation resolution. Each operation captures a whole snapshot — the profiles plus a `createModels()` collection holding the `Provider` each route built — before its first `await`, and a configuration change builds a new collection rather than mutating the one in use, so a request that started under one configuration never finishes under another. A route's own credential reference resolves through the harness seam and rides as the request's `apiKey` option, which pi-ai treats as the highest-priority auth override — that is what keeps the fail-loud reference semantics. Everything that override does not cover reaches pi-ai through the collection's own auth: the credential store holds the records a login wrote and a refresh rotates (addressed as `llm-pi-ai/<provider id>`), and the auth context answers the ambient questions a provider asks while resolving. Both are stable across snapshots, so a configuration change rebuilds the collection without forgetting who is signed in. Runtime imports use pi-ai's provider, API, and utility entry points; `src/models.ts` supplies the small model-helper subset this adapter needs without evaluating pi-ai's aggregate entry point.

Initial prompt text and active tools use pi-ai's `Context.systemPrompt` and `Context.tools`; later system and tool updates remain in `Context.messages`. pi-ai normalizes these fields and applies the selected protocol's serialization rules. User and tool text blocks remain separate for pi-ai to serialize. System text, including developer updates, is joined with blank lines before delegation because pi-ai otherwise joins separate system blocks with single newlines. The initial prompt and system-reminder fallback use the same separator. Empty text blocks are omitted. System text blocks are trimmed first, so whitespace-only blocks are omitted too; user and tool text keeps its whitespace.

<a id="request-headers"></a>
### Request headers

Plugins can contribute model-hidden transport metadata through the synchronous `llm-pi-ai/request-headers` waterfall. Each inference call supplies immutable routing metadata (`PiAiRequestHeaderContext`) and a fresh `Headers` copy of its profile headers; when configured names differ only in capitalization, the last entry wins. The endpoint belongs to the prepared model, so concurrent calls and configuration changes cannot exchange header state. Listeners edit that copy, call `next()`, and release their references on return; `ctx.on()` removes their registration when the owning plugin unloads. Harness attribution is applied after all contributors, and pi-ai receives a detached header record.

This event covers inference calls with or without a Session id, including auxiliary calls, but excludes model discovery. A contributor exception or invalid HTTP header fails the call with `REQUEST_HEADERS` before inference dispatch; no partially prepared request is sent. The failure identifies the provider and includes the contributor's top-level error message, which must exclude credentials and header values. Native header validation can echo values in a `TypeError`, so TypeError details and non-Error throws receive safe guidance instead; nested causes remain attached to the thrown error but are not copied into the public failure. Contributions do not change messages, tool schemas, or the Session log. Direct `PiAiAdapter` consumers can supply the equivalent `prepareHeaders` callback.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Config snapshots, directory and route registration |
| [`src/auth.ts`](src/auth.ts) | The credential store and ambient auth context over the harness credential plane |
| [`src/background-refresh.ts`](src/background-refresh.ts) | Scheduled background refresh of stored OAuth grants for active routes |
| [`src/login.ts`](src/login.ts) | Authorization flows for the installed providers that ship a login |
| [`src/registry.ts`](src/registry.ts) | `ctx.piAiProviders`: the routes that provider rows add, ordered by the composed entry list |
| [`src/provider-row.ts`](src/provider-row.ts) | The provider row plugin, exported as `@deepseek-ai/dsh-llm-pi-ai/provider` |
| [`src/config.ts`](src/config.ts) | Profile schema, resolution, and serviceability checks |
| [`src/catalog.ts`](src/catalog.ts) | Installed-catalog integration and drift gates |
| [`src/bundled-catalog.ts`](src/bundled-catalog.ts) | Routes this build describes that pi-ai's catalog does not |
| [`src/derived-catalog.ts`](src/derived-catalog.ts) | Routes derived from an installed provider's catalog |
| [`src/fireworks-nexus.generated.ts`](src/fireworks-nexus.generated.ts) | Generated Fireworks Nexus model snapshot |
| [`src/provider-data.ts`](src/provider-data.ts) | Generated authentication and endpoint metadata for configuration surfaces |
| [`src/models.ts`](src/models.ts) | Model collections, static providers, and reasoning levels over narrow pi-ai entry points |
| [`src/provider.ts`](src/provider.ts) | The supported-protocol table and provider construction |
| [`src/context.ts`](src/context.ts) | Harness-to-pi-ai context conversion, image handling, replay restore |
| [`src/stream.ts`](src/stream.ts) | pi-ai event conversion into harness `StreamChunk` values |
| [`src/replay.ts`](src/replay.ts) | Versioned `ReplayEnvelope` storage and validation |
| [`src/prefix-binding.ts`](src/prefix-binding.ts) | Anthropic thinking omission after a request-prefix change |
| [`src/discovery.ts`](src/discovery.ts) | Endpoint interrogation for configuration surfaces |

### Registration and directory

The plugin declares every installed catalog provider it can authenticate in the configurable-provider directory, joined with every bundled route and every route the current profiles declare, so configuration surfaces can offer the full catalog before any route exists. A catalog provider whose catalog lists models but no chat model, such as one of classifier models alone, is left out and gets no sign-in flow, because this adapter dispatches chat requests only. Each entry carries `declared` — whether pi-ai ships nothing under that key — because only the adapter can distinguish a hand-declared route from a narrowed catalog route. A bundled route is not `declared`: pi-ai ships nothing for it either, but this adapter describes it, so it behaves as a shipped route rather than one a deployment invented. A catalog entry carries `defaultBaseURL` for a fixed provider endpoint or a fixed endpoint shared by all its models, `baseURLEnv` for endpoint configuration variables, and `nativeAuth` for authentication variables and OAuth availability. Different model endpoints and unresolved URL templates are not presented as one fixed default. Route registration is atomic: a candidate set that collides with another adapter leaves the previous routes serving. A bare mount with zero routes is the dormant posture: nothing registers until the Config or a provider row supplies a profile, and routes drop when both are empty. The directory addresses a route that a provider row serves by that row, whose whole config section is the profile, and every other route by its entry of the `providers` dictionary.

<a id="generated-provider-metadata"></a>
### Generated provider metadata

[`scripts/gen-provider-data.ts`](scripts/gen-provider-data.ts) owns [`src/provider-data.generated.ts`](src/provider-data.generated.ts). It uses public resolvers with synthetic `AuthContext` answers to discover environment reads across empty, individual and suffix configurations. Resolver failures use `findEnvKeys` through the temporary compatibility entry. All current authentication variables come from resolvers; no authentication supplement is needed. The generator reports fallback use and fails if fallback metadata is missing. It does not read real credentials, start a login flow, or send a model request. Probing covers the installed resolvers; it does not prove all possible value-dependent branches.

Endpoint data comes from the public provider/model catalog and uppercase URL placeholders. Azure, Vertex and Bedrock need small supplements for variables read outside the auth context. Runtime directory reads execute no probes. The dependency range remains unchanged. A provider added by a newer consumer installation has no generated authentication hints until regeneration. For an existing provider, changed environment names and endpoints also remain at the generated snapshot until regeneration. Environment hints check only the listed credential references; they do not inspect provider-managed files such as AWS profiles or Google application-default credentials.

After updating pi-ai or changing the generator, install the updated locked dependencies, then run these commands from the repository root:

```sh
pnpm run gen-provider-data
pnpm run verify-provider-data
git add packages/llm/llm-pi-ai/src/provider-data.generated.ts
```

Review the generated diff and stage the dependency or generator changes with it. Do not edit the generated file by hand. Generation errors must be resolved before committing.

The `pre-commit` hook runs `node_modules/.bin/tsx packages/llm/llm-pi-ai/scripts/gen-provider-data.ts --check --cached` when `pnpm-lock.yaml`, this package's `package.json`, the generator, or the generated file is staged. It compares the staged generated file with expected data computed from the installed dependency and current generator. It does not rewrite files or stage them. Updating only the working file is insufficient; stage the generated file too. If the check reports stale metadata, rerun the commands above before retrying the commit. CI runs `pnpm run verify-provider-data` against the checkout and installed lockfile dependencies even when the local hook was not triggered.

Fireworks Nexus has its own generator: [`scripts/gen-fireworks-nexus.ts`](scripts/gen-fireworks-nexus.ts) renders [`src/fireworks-nexus.generated.ts`](src/fireworks-nexus.generated.ts) from the recorded snapshot at [`scripts/fixtures/fireworks-nexus-models.json`](scripts/fixtures/fireworks-nexus-models.json). It reads the fixture and installed Fireworks catalog only; it does not run the Nexus CLI or make network requests. Generation omits `auto`, `deepseek-flash-latest`, `deepseek-v4p1-flash`, the `deepseek-v4p1-flash-1017` snapshots (including `deepseek-v4p1-flash-1017-flex`), and spot- or flex-spot-serving routers identified by `serverlessMode` or an id suffix. A router the installed catalog does not list inherits protocol metadata from the base model Nexus names. To refresh, replace the fixture with current `nexus model list --refresh --json` output where the CLI is available, run `pnpm run gen-fireworks-nexus && pnpm run verify-fireworks-nexus`, review the diff, and stage the fixture and generated file. If a listed model has neither an installed Fireworks catalog entry nor an installed base model, generation fails until protocol metadata is added. The unit test compares the generated file with the recorded fixture.

### Replay and vocabulary

Successful assistant responses store a versioned, lossless-JSON replay state beside the provider and model that produced them — response-level facts plus one per-block entry per streamed block. At request time, `LlmRuntime` passes replay state only when the same adapter instance owns both routes; the adapter validates it and restores native response ids, provider signatures, and optional `providerThinkingLevel` effort metadata, keeping absent effort metadata absent. Replay validates the requested model identity against the assistant source and uses it to retain same-model signatures; provider-reported response models remain diagnostic metadata. Absent or unusable replay state degrades to provider-neutral content while preserving the assistant source’s required provider and model. pi-ai tool-call arguments are parsed objects, so the adapter parses input and re-stringifies output to the harness raw-JSON convention; pi-ai in-stream error events map to terminal `finish` chunks. Protocol conversion operates on request-local copies. Switching from A to B and back to A preserves the stored content, including empty text blocks, tool ids, original block order, and native replay metadata; requests to a different provider, API, or model omit unsupported signatures and reasoning blocks. Degraded replay without native metadata also omits reasoning. Valid native replay retains the stored reasoning when the original model resumes.

Anthropic can bind each signed thinking block to the request prefix it was generated under: system prompt, tools, and earlier messages. Accounts and requests that enforce this check reject a request that replays a stale block. Anthropic Messages responses therefore record a SHA-256 digest of their request context as `prefixDigest`. A later Anthropic Messages request recomputes the digest of the reconstructed prefix before each replayed response and omits that response's signed and redacted thinking when the digests differ, as after compaction, tool-result pruning, image offload, or a system-prompt or tool change. Replay state without `prefixDigest`, written before this check existed, is treated the same way, which repairs conversations that already fail. Text, tool calls, and unsigned thinking remain; a response that held only signed thinking is no longer sent. Omitted thinking stays omitted on later requests. Manual thinking requires the final assistant turn of a tool round to start with a thinking block, so when a request enables thinking and the model's compat does not set `forceAdaptiveThinking`, the assistant message whose tool round the request continues with tool results keeps its thinking.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package-level contract is not enough. They move from the service contract to the twin adapter and the shared types.

- [dsh-llm service](../llm/README.md) — the provider-neutral service this adapter registers on.
- [llm-deepseek adapter](../llm-deepseek/README.md) — the direct DeepSeek twin for the `deepseek-official` route.
- [LLM streaming subsystem](../../../docs/subsystems/llm-streaming.md) — the `StreamChunk` protocol and adapter contract.
- [llm-retry](../llm-retry/README.md) — the retry executor that applies each profile's `retryPolicy`.
- [Generated configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-llm-pi-ai) — every accepted config field and its source declaration.

-----

<a id="model-experience"></a>
## Model Experience

### Provider request through pi-ai

#### What the model sees

The selected catalog model receives system-message text, conversation history, tools, and supported sampling fields. The adapter preserves later system messages in history order when the model declares `supportsMidConvoSystemMessages` through its catalog entry or its route's `compat`. Otherwise, it converts each non-empty later system message to a user message wrapped in `<system-reminder>` before passing it to pi-ai. The wrapper does not grant system-role priority. One-shot `GenerateOptions.system` precedes the initial history prompt. Repeated system messages remain repeated; empty system messages are skipped without discarding earlier text. Tool-update capabilities select the shared historical declaration projection; pi-ai receives initially active tools and grouped developer updates carrying additions and supported removals. When every projected declaration of an Anthropic request with tool updates is deferred, the initially active tools are one placeholder, `DeferredToolPlaceholder`, whose description tells the model never to call it; a call reaches the ordinary unknown-tool result. Anthropic receives later tool definitions inline in the update message. A non-strict Anthropic tool definition carries its schema's `properties`, `required`, and root `additionalProperties`, `$schema`, `$defs`, and `definitions`; other root keywords are not sent. Replay preserves tool-call namespaces for dynamically loaded Responses tools. Each retained image is preceded by text naming its complete attachment id and actual request dimensions. When the current execution filesystem maps the attachment provider's host object, the text also carries a read-only normalized-object path and warns that normalization or request projection may have resized or re-encoded the upload. Each occurrence selected by a logged image-offload decision keeps its own identity and currently resolved access in replacement text, and its normalized attachment is not read or transformed. When the retained occurrences still exceed the route's `maxRequestImages`, or their exact base64 payload exceeds its `maxRequestImageBytes`, the call fails with `IMAGE_OFFLOAD_REQUIRED` so `dsh-compaction-image-offload` records the selected occurrences in an `image/offload` event and retries the step. The default allocation limits each encoded image to 0.75 MiB, allowing 20 such images within the 20 MiB aggregate base64 budget. Smaller images can retain more occurrences, subject to the count limit. Provider-native replay metadata is restored only when the adapter validates it for the historical content. On Anthropic Messages routes, a replayed response whose request prefix changed since generation, for example through compaction, loses its thinking blocks; its text and tool calls remain. On an Anthropic Messages route with message threads, a request that carries a Session id and extends the conversation the endpoint last answered for that Session sends only the newer messages, without the system prompt and tools, and names the previous reply; the endpoint continues from the conversation it holds. Every other request sends the whole conversation and starts a new thread: the first one of a process, one whose earlier messages, system prompt, tools, thinking settings, or model differ, and one that follows a rejected continuation. Threads apply when the route's `baseURL` is on `api.anthropic.com` or its `compat.supportsMessageThreads` is `true`, and never under `cacheRetention: none`. `imageRequestTarget(provider, model, image)` exposes the maximum dimensions and byte limits to screenshot consumers; `readImageRequest` returns the actual encoded dimensions after enforcing the byte limit.

#### Token effect

Provider tokenization governs exact input. For compaction and tool-result retention, each retained image contributes pi-ai’s fixed per-image token estimate plus its handle text at the target dimensions. Images omitted by offload or sent to a text-only model contribute only their placeholder text. Replay metadata may let a native API reuse provider-side state. A continued Anthropic message thread shortens the request body; the model's input is the same conversation.

#### KV Cache effect

Later system messages supplied to the adapter stay out of the initial prompt, preserving the preceding request prefix. This does not change the agent loop’s prompt admission, which consolidates updates on routes without native system-update support. Conversion preserves logical request order, while image handles and offload placeholders add model-visible text. A changed execution-world path rewrites a historical handle and can prevent reuse from that image even when attachment identity and request bytes stay stable. Changing adapter instance, provider, model, or another upstream token has the same suffix effect, and a peak window's alternate provider is a provider change for that purpose: the first request of each window starts a new prefix. Omitting stale Anthropic thinking follows a prefix change that already ended reuse at the changed message. The first request that omits thinking recorded without a digest ends reuse at the first such message once. An offload decision turns an earlier image into placeholder text, so reuse ends at that message; the omission never reverts, so the prefix stays stable until the next decision. Changing configured byte budgets can resize historical request images and end prefix reuse; merely adding an image does not change the per-image allocation. A count overflow offloads `imageOffloadCountQuantum` images at once, so a saturated route ends reuse at the oldest retained image once per that many new images.

### Provider response

#### What the model sees

pi-ai events become harness reasoning, text, tool-call, usage, and finish chunks. The adapter passes parsed tool arguments to the harness as raw JSON strings. If pi-ai reports invalid completed arguments, the attempt fails with `INVALID_TOOL_ARGUMENTS` before tool dispatch and publishes no successful replay state. The default normal retry policy retries this code; an explicit `retryableCodes` list still controls recovery.

#### Token effect

Generated content affects later inputs only after the loop records it. pi-ai folds reasoning tokens into output usage when the provider does not report them separately, and preserves its exact `totalTokens` value unchanged.

#### KV Cache effect

Recorded response content appends to the next request and does not invalidate its earlier reusable prefix. Unrecorded transport metadata and usage accounting do not affect cache identity.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits define where the adapter stops and future work begins. They are current package constraints, not a general pi-ai comparison or a task backlog.

- **A bundled route's facts are a snapshot of the service** — Ollama Cloud's and Akamai Inference's models can change without this build; a model the bundle does not name resolves from the route's capacities and offers no reasoning levels until it is added here, and a model the service retires stays listed until then.
- **Fireworks Nexus's model list is a recorded snapshot** — refreshing it requires a new recorded `nexus model list --json` fixture and generation; generation omits `auto`, selected DeepSeek aliases and 1017 snapshots, and `serverlessMode: "spot"` or `"flex-spot"` entries, models added or retired by Nexus do not appear or disappear until then, and a Nexus model absent from the installed Fireworks catalog needs either an installed base model or its own protocol metadata before it can be generated.
- **The Fireworks catalog carries a fork data patch** — pi-ai 1.12.0's Fireworks catalog predates six models models.dev lists (Kimi K3.2 Flash, Kimi K3.2 Flash (US), Nemotron 3.5 Super VL 120B A12B, Ultramarine 1.5 Flash, GLM-5.4 Spot, and Muse Spark Open Ultra-fast); `patches/@earendil-works__pi-ai@1.12.0.patch` adds them with protocol and reasoning metadata copied from their families. A newer pi-ai release that ships these entries makes the hunk obsolete; regenerate it from models.dev when the catalog changes.
- **A bundled entry's output cap is only as good as its source** — Ollama Cloud's vendor-documented models (GLM 5.3, GLM 5.3 Flash, GLM 5.4, and Ergo) state 131,072, and its other entries carry the largest `max_tokens` Ollama's endpoint accepts, an upper bound rather than the model's own limit; Akamai Inference entries use the output limit its chat-completions endpoint reports for each model.
- **`maxRequestImageBytes` counts base64 image payload only** — text, tools, descriptors, and JSON structure ride outside the bound, so it must sit below the gateway's request-body cap with headroom.
- **The byte bound has no removal quantum** — at `maxRequestImageBytes`, every new image offloads the minimum oldest prefix, so prompt-cache reuse restarts from that point on each image-adding request.
- **A sign-in lives only in the process that started it** — an authorization attempt is not durable, so reloading the page mid-login abandons it and the human starts over. Signing out is `deleteRecord` on the stored record, which forgets it locally without telling the issuer.
- **Background refresh does not outlive the process** — OAuth grants refresh at startup and on each interval while the adapter runs, but nothing refreshes them while the installation is stopped; a refresh token that expires or is revoked during downtime requires signing in again.
- **The ChatGPT sign-in is an opt-in app-identifying flow** — pi-ai's Sign in with ChatGPT tells OpenAI which app installation is asking, through the host id the harness persists at `$DSH_HOME/agent-host-id`; the flow stays behind `chatGptSignIn: true`, and a deployment that never opts in leaves the `openai` route on an API key.
- **pi-ai re-registers instead of reauthorizing** — each sign-in starts with OpenAI's dynamic-registration client id and the issued client id is kept for token refreshes, so a returning user registers a new client where OpenAI's guide reuses the saved one; pi-ai also checks that the ID token is present without validating its signature, and it stores one credential per provider rather than one per ChatGPT account or workspace. The harness relies on the issuer's consent screen and on the store's single record.
- **Provider-native discovery answers through this plugin's ambient context** — a route naming no credential defers to the catalog provider's own resolution, which asks for environment values (`AZURE_OPENAI_API_KEY`, `AWS_PROFILE`, and each provider's own set) and for local credential files. Both questions are answered here: the credential seam is consulted before the process environment, and file existence is checked against the host process's filesystem with `~` expanded. What it cannot do is *read* a credential file's contents — a provider that parses `~/.aws/credentials` itself does so directly, outside the seam.
- **Reset restores inherited configuration** — resetting a route supplied by a lower profile layer restores that route.
- **Complete Config replacement can remove inherited dictionary entries** — a field reset instead restores its inherited value.
- **A `providers` dictionary that cannot start stops provider rows too** — the adapter row provides the registry that provider rows register with, so when an entry of the dictionary fails resolution the adapter row fails, every provider row waits for it, and no pi-ai route serves until the dictionary is repaired. A provider row that cannot start fails alone.
- **A provider row under its own route key inherits no installed catalog** — only a route key that names an installed pi-ai provider takes that provider's endpoint, protocol, and models. A row under another key declares `api`, `baseURL`, and `models`, and a model it lists by id alone gets the route's default capacities and text input.
- **One route key serves one profile** — when the dictionary and a provider row name one route, the declaration placed last serves it and the other serves nothing while that one runs; nothing reports the overlap.
- **Rows that move without restarting are re-evaluated only after a profile reconciliation** — the adapter re-reads the places of the provider rows on `app-boot/config-reload`. A composition that reorders running rows by another means keeps serving the previous choice for a shared route until a provider row registers, changes, or is withdrawn.
- **The Models page does not tell a deployment's provider row from a person's own provider** — apart from the missing delete control the two cards look alike, and a changed field of a row that a home patch or an overlay adds is refused by the configuration editor only when it is saved. A typed key is stored, because it is a credential and not a field of the row.
- **`headers` can carry a credential the redactor never sees** — profile resolution rejects names and values Fetch cannot represent, but the dict remains plain strings; store credentials as `apiKeyEnv` references.
- **Discovery does not change configured models** — adopt discovery results explicitly into the route configuration.
- **Anthropic and Gemini discovery read at most 1,000 models** — the request uses the API's maximum page size but does not traverse `has_more` or `nextPageToken`; entries beyond the first page must be added by hand.
- **Uncataloged models need an unambiguous protocol** — catalog routes preserve each model's protocol, including both Azure APIs under `azure`. A model absent from a mixed-protocol catalog needs an explicit route-level `api`, which overrides every model on the route and must be one of the supported custom protocols. For Azure deployment names, keep the catalog model ID and set `AZURE_OPENAI_DEPLOYMENT_NAME_MAP`.
- **A bundled route carries no sign-in** — `ollama-cloud` and `akamai` authenticate through `apiKeyEnv` or the process environment like a hand-declared route, because nothing here ships an authorization flow for it.
- **A modality declaration is not verified** — a model declaring `image` its gateway does not serve is refused by the provider after prompt admission. The durable image remains in history and the same misdeclared model can fail again; switching to a text-only model remains possible because the shared LLM runtime projects image references into stable text for that request.
- **An unauthenticated route depends on its protocol** — a route naming no credential resolves as configured-but-keyless, but pi-ai's OpenAI-compatible implementation still requires an API key or an `Authorization` header, so a keyless local server needs a placeholder credential referenced by `apiKeyEnv` or an `Authorization` entry in `headers`. pi-ai's Gemini implementation refuses a request without an API key, so a `google-generative-ai` route always needs `apiKeyEnv`, whose value it sends as `x-goog-api-key`.
- **Gemini accepts five reasoning levels** — on `google-generative-ai`, pi-ai's Gemini implementation sends only `minimal`, `low`, `medium`, `high`, or `xhigh`, compared without case, and fails a request whose `reasoningEfforts` value names anything else; the [Models page](../../client/ui-settings-models/README.md) offers only these levels for a route whose `api` names this protocol. A model that takes a token budget instead of a level receives the `high` budget for `xhigh`. A request without a level, including `off`, sends pi-ai's disabled-thinking configuration, which models that cannot disable thinking, such as Gemini 2.5 Pro, may reject.
- **Peak routing does not record the backend it used** — a request served inside a window still logs the configured route, so the concrete provider is visible only in that provider's own usage records.
- **A destination on another adapter's route does not reuse replay state** — the executing adapter receives provider-neutral history, so each request in that window starts a new prefix.
- **The peak period is catalog data** — a deployment cannot set the hours or weekdays of a peak window, because they are the provider's published price policy; a model whose policy this build does not ship cannot be routed.
- **`GenerateOptions.stop` is unsupported** — pi-ai's common stream options cannot guarantee stop-sequence behavior across providers.
- **Conversation update support comes only from the installed pi-ai catalog** — native system and tool updates require the catalog model’s mid-conversation compat flags, which profiles cannot set. Hand-declared routes and unflagged models receive later system text as user-role reminders and the complete current tool list at the start of each request.
- **Images are accepted only in user and tool-result messages** — images in system, developer, or assistant history fail with `UNSUPPORTED_CONTENT` on both conversion paths.
- **Failure facts come from the last response pi-ai reports** — the adapter classifies a failure by the HTTP status of the last response pi-ai reported for the call through `onResponse`, and copies that response's status, its `retry-after-ms` or `retry-after` delay, and its `request-id`, `x-request-id`, or `x-amzn-requestid` header into the failure. pi-ai's Gemini implementation reports an error status without headers and does not report a successful response, so its failures carry no retry delay or request identifier. A failure without a reported error response, such as a refused connection, a timeout, or a stream cut after a successful response, is classified from pi-ai's error text and keeps only the successful response's request identifier. So is a transport or timeout wording that does not name the reported status, because pi-ai can send the request again within one call after an error response. In text, the status rules read only a leading 4xx or 5xx status when the message has one and otherwise match a status quoted anywhere. The quota, rate-limit, and invalid-request wording rules read the whole message in either case, so a gateway 5xx that relays an upstream `insufficient_quota` or `invalid_request_error` becomes a non-retryable `QUOTA` or `INVALID_REQUEST` failure. pi-ai's context-overflow detection is consulted first and treats an error text that states 413 as the response's own status as overflow, so that failure is `CONTEXT_WINDOW_EXCEEDED`. Five failures without a reported error response have their own rules, each with a code the default retry policy retries: a native Gemini `MALFORMED_RESPONSE` stop is `SERVER`; the `returned an empty response` wording, which pi-ai gives the same stop when OpenRouter relays it, is `EMPTY_RESPONSE`; Bedrock's `Throttling error:` prefix is `RATE_LIMIT`; a Claude `schema_enforcement_failed` stop, which reports output that cannot match a strict schema, is `SERVER`; and a gateway's `upstream SSE stream failed` wording is `TRANSPORT`. A Gemini `MALFORMED_FUNCTION_CALL` stop stays `PI_AI_ERROR`.
- **Retry policy is provider-owned, not an SDK retry** — pi-ai SDK retries stay disabled so durable agent steps and `llm/retry` events own every visible attempt, and direct `ctx.llm.stream()` calls remain single-attempt.
- **Message-thread state lasts for the process, not the Session** — pi-ai keeps the last answered reply of each Session id in process memory, for at most 10,000 Sessions, and the adapter does not release an entry when a Session ends. Another process, or the same one after a restart, starts a new thread with the whole conversation. Requests of one Session that carry different conversations, such as a summarization between two steps, each start a new thread.
- **Stale Anthropic thinking is omitted even where the endpoint would accept it** — prefix checks depend on the model, the account, and the request, which the adapter cannot observe, so every prefix change and every replay state without `prefixDigest` costs the model that reasoning, and Anthropic regenerates it as output tokens. The digest covers the pi-ai context objects, not the wire body: switching authentication or wire-changing compat settings mid-conversation is not detected, a pi-ai upgrade that changes Anthropic message serialization requires a new `DIGEST_SEED` in [`src/prefix-binding.ts`](src/prefix-binding.ts), and any change to how this package builds those objects drops recorded thinking once.
- **A manual-thinking tool round that spans a prefix change can still be rejected** — its open assistant message must keep its stale thinking to satisfy manual thinking, so an endpoint that enforces the prefix check rejects each request until a user message ends the round. Models that enforce the check use adaptive thinking in the installed catalog. Adding or removing a tool does not reach this case on a route that declares tool changes, because its `tools` list stays the same.
- **Gemini tool-call thought signatures are patched into Chat Completions** — the installed pi-ai carries [`patches/@earendil-works__pi-ai@1.12.0.patch`](../../../patches/@earendil-works__pi-ai@1.12.0.patch), which reads `tool_calls[].extra_content.google.thought_signature` from a streamed OpenAI-compatible response into the tool call's replay signature and sends it back as `extra_content` when the same model resumes (upstream [earendil-works/pi#10157](https://github.com/earendil-works/pi/issues/10157)); unpatched, Gemini rejects the next step of a tool-calling turn with HTTP 400. Encrypted OpenRouter reasoning details keep their `reasoning_details` replay. Re-apply or retire the patch on every pi-ai upgrade.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

This Dev Note is non-authoritative working context: undecided directions and notes for maintainers. Shipped behavior and accepted rationale live in the sections above, the package code, and the linked Agent Notes.

- The offered protocol set is deliberately narrower than pi-ai's full API set: Bedrock, Vertex, Azure, and Codex authenticate through flows a profile cannot completely describe with a key, an endpoint, and headers; catalog routes still reach them through their own provider, and only an explicit override is refused. Codex is sign-in-able through the authorization flow's OAuth grant.
- The `compat` switch set is pinned to pi-ai's compat types by drift gates; an upstream upgrade that adds a field, gives a further protocol a compat type, or widens a value union fails the build until someone classifies it.

</details>
