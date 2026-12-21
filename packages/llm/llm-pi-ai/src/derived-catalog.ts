/**
 * Provider routes whose model list is derived from another installed pi-ai
 * provider. A derived route keeps the base provider's protocol implementations
 * and per-model compatibility metadata while applying the source service's
 * model ids, display names, capacities and input modalities.
 *
 * @module dsh-llm-pi-ai/derived-catalog
 */

import { getBuiltinModels } from '@earendil-works/pi-ai/providers/all'
import type { BuiltinProvider } from '@earendil-works/pi-ai/providers/all'
import type { Api, Model } from '@earendil-works/pi-ai'
import type { LlmModelBadge } from '@deepseek-ai/dsh-llm'
import { FIREWORKS_NEXUS } from './fireworks-nexus.generated.ts'

/** One request modality a derived model accepts. */
export type DerivedModality = 'text' | 'image'

/** One model entry on a derived provider route. */
export interface DerivedCatalogModel {
  /** Model id sent to the provider; the source service's short id. */
  readonly id: string
  /** Display name reported by the source service. */
  readonly name: string
  /** Selector label shown beside the model name, such as a snapshot build number. */
  readonly badge?: LlmModelBadge
  /** Id of the corresponding model in the base provider's installed catalog. */
  readonly baseModelId: string
  /** Maximum combined request and response context in tokens. */
  readonly contextWindow: number
  /** Maximum output tokens the source service reports for the model. */
  readonly maxTokens: number
  /** Request modalities the source service reports for the model. */
  readonly input: readonly DerivedModality[]
}

/** One provider route derived from another installed pi-ai provider. */
export interface DerivedCatalogProvider {
  /** Provider route key, matching the settings dict key. */
  readonly id: string
  /** Display name for selectors and configuration surfaces. */
  readonly name: string
  /** Installed provider id whose protocol implementations and model metadata the route reuses. */
  readonly baseProvider: string
  /** Models the route serves, in the source service's listing order. */
  readonly models: readonly DerivedCatalogModel[]
}

/** Every derived route this build ships. */
export const DERIVED_CATALOG_PROVIDERS: readonly DerivedCatalogProvider[] = [FIREWORKS_NEXUS]

/** Derived routes by id. */
const BY_ID: ReadonlyMap<string, DerivedCatalogProvider> = new Map(DERIVED_CATALOG_PROVIDERS.map(entry => [entry.id, entry]))

/**
 * One derived route, when this build ships knowledge of it.
 * @param provider - provider route key.
 * @returns the derived route, or `undefined` when nothing derives that key.
 */
export function derivedCatalogProvider(provider: string): DerivedCatalogProvider | undefined {
  return BY_ID.get(provider)
}

/**
 * Materialize the models of one derived route from its source service's data
 * and the installed base-provider catalog. An entry whose base model is
 * unavailable is omitted, so a newer pi-ai release that removes a base model
 * cannot break the whole route.
 * @param provider - derived route to materialize.
 * @returns model descriptors indexed by the source service's short id.
 */
export function derivedCatalogModels(provider: DerivedCatalogProvider): Map<string, Model<Api>> {
  const baseModels = new Map(
    (getBuiltinModels(provider.baseProvider as BuiltinProvider) as Model<Api>[]).map(model => [model.id, model]),
  )
  const models = new Map<string, Model<Api>>()
  for (const entry of provider.models) {
    const base = baseModels.get(entry.baseModelId)
    if (base === undefined) continue
    models.set(entry.id, {
      ...base,
      id: entry.id,
      name: entry.name,
      provider: provider.id,
      contextWindow: entry.contextWindow,
      maxTokens: entry.maxTokens,
      input: [...entry.input],
    })
  }
  return models
}

/**
 * The selector badge of one derived model.
 * @param provider - provider route key.
 * @param model - model id on that route.
 * @returns the badge, or `undefined` when this build ships none for that model.
 */
export function derivedBadge(provider: string, model: string): LlmModelBadge | undefined {
  return BY_ID.get(provider)?.models.find(entry => entry.id === model)?.badge
}
