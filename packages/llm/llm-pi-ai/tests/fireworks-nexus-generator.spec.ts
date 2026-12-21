/** The committed Fireworks Nexus catalog stays reproducible from its recorded CLI snapshot. */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { renderFireworksNexus, type NexusSnapshot } from '../scripts/gen-fireworks-nexus.ts'

const fixture = new URL('../scripts/fixtures/fireworks-nexus-models.json', import.meta.url)
const generated = new URL('../src/fireworks-nexus.generated.ts', import.meta.url)

describe('Fireworks Nexus generator', () => {
  it('reproduces the committed catalog from the recorded Nexus listing without calling the CLI', () => {
    const snapshot = JSON.parse(readFileSync(fixture, 'utf8')) as NexusSnapshot
    expect(readFileSync(generated, 'utf8')).toBe(renderFireworksNexus(snapshot))
  })

  it('omits auto, unused DeepSeek models and spot/flex-spot routers while keeping fast, ultrafast and flex models', () => {
    const snapshot = JSON.parse(readFileSync(fixture, 'utf8')) as NexusSnapshot
    const source = renderFireworksNexus(snapshot)
    expect(snapshot.models.some(model => model.shortId === 'auto')).toBe(true)
    expect(snapshot.models.filter(model => model.serverlessMode === 'spot')).toHaveLength(4)
    expect(source).not.toContain("id: 'auto'")
    expect(source).not.toContain("-spot'")
    expect(source).not.toContain("-flex-spot'")
    expect(source).not.toContain("'deepseek-flash-latest'")
    expect(source).not.toContain("'deepseek-v4p1-flash'")
    expect(source).not.toContain("'deepseek-v4p1-flash-1017'")
    expect(source).not.toContain("'deepseek-v4p1-flash-1017-ultrafast'")
    expect(source).toContain("'deepseek-v4p1-flash-1214'")
    expect(source).toContain("'deepseek-v4p1-flash-1214-ultrafast'")
    expect(source).toContain("'glm-5p3-fast'")
    expect(source).toContain("id: 'deepseek-v4p1-flash-1214-flex'")
    expect(source).toContain("id: 'glm-5p3-flex'")
    expect(source).toContain("id: 'glm-5p3-flash-flex'")
    expect(source).toContain("id: 'accounts/fireworks/routers/kimi-k3p1-pro-flex'")
    expect(source).not.toContain("id: 'kimi-k3p1-pro-flex'")
    expect(source).toContain("id: 'accounts/fireworks/routers/kimi-k3p2-flash-flex'")
    expect(source).not.toContain("id: 'kimi-k3p2-flash-flex'")
    expect(source).toContain("name: 'DeepSeek V4.1 Flash Flex',")
    expect(source).toContain("name: 'GLM 5.3 Flex',")
    expect(source).toContain("name: 'GLM 5.3 Flash Flex',")
    expect(source).toContain("name: 'Kimi K3.1 Pro Flex',")
    expect(source).toContain("name: 'Kimi K3.2 Flash Flex',")
    expect(source).toContain("id: 'glm-5p4'")
    expect(source).toContain("id: 'hy4p1-flash'")
    // These routers' short ids do not resolve; their full ids do, and the
    // ultrafast router's protocol metadata comes from the base model Nexus names.
    expect(source).toContain("id: 'accounts/fireworks/routers/minimax-latest'")
    expect(source).not.toContain("id: 'minimax-latest'")
    expect(source).toContain("id: 'accounts/fireworks/routers/muse-spark-open-ultrafast'")
    expect(source).not.toContain("id: 'muse-spark-open-ultrafast'")
    expect(source).toContain("baseModelId: 'accounts/fireworks/models/muse-spark-open'")
    // The 1214 snapshots show the shared name with a badge instead of repeating the number.
    expect(source).toContain("name: 'DeepSeek V4.1 Flash',")
    expect(source).toContain("name: 'DeepSeek V4.1 Flash Ultra-fast',")
    expect(source).toContain("name: 'DeepSeek V4.1 Flash Flex',")
    expect(source.match(/badge: \{ text: '1214', tone: 'info' \}/g)).toHaveLength(3)
    expect(source).not.toContain('1017')

    const base = snapshot.models.find(model => model.shortId === 'glm-5p3')!
    const withFlexSpot: NexusSnapshot = {
      ...snapshot,
      count: snapshot.count + 1,
      models: [
        ...snapshot.models,
        {
          ...base,
          id: 'accounts/fireworks/routers/glm-5p3-flex-spot',
          shortId: 'glm-5p3-flex-spot',
          serverlessMode: 'flex-spot',
        },
      ],
    }
    expect(renderFireworksNexus(withFlexSpot)).toBe(source)
    const withFlexSpotSuffixOnly: NexusSnapshot = {
      ...snapshot,
      count: snapshot.count + 1,
      models: [
        ...snapshot.models,
        { ...base, id: 'accounts/fireworks/routers/glm-5p3-flex-spot', shortId: 'glm-5p3-flex-spot' },
      ],
    }
    expect(renderFireworksNexus(withFlexSpotSuffixOnly)).toBe(source)
  })

  it('rejects a snapshot that lists only omitted routers', () => {
    const snapshot: NexusSnapshot = {
      source: 'fixture',
      updatedAt: '2026-12-24T15:40:23.920Z',
      count: 3,
      models: [
        {
          id: 'auto',
          shortId: 'auto',
          displayName: 'Nexus Auto',
          maxInputTokens: 1_048_575,
          maxOutputTokens: 131_072,
          vision: true,
        },
        {
          id: 'accounts/fireworks/routers/future-spot',
          shortId: 'future-spot',
          displayName: 'Future Spot',
          maxInputTokens: 1_048_576,
          maxOutputTokens: 131_072,
          vision: true,
          serverlessMode: 'spot',
        },
        {
          id: 'accounts/fireworks/routers/future-flex-spot',
          shortId: 'future-flex-spot',
          displayName: 'Future Flex Spot',
          maxInputTokens: 1_048_576,
          maxOutputTokens: 131_072,
          vision: true,
          serverlessMode: 'flex-spot',
        },
      ],
    }
    expect(() => renderFireworksNexus(snapshot, new Set())).toThrow('no usable models')
  })

  it('refuses a model with no installed Fireworks protocol metadata', () => {
    const snapshot: NexusSnapshot = {
      source: 'fixture',
      updatedAt: '2026-12-24T15:19:18.704Z',
      count: 1,
      models: [{
        id: 'accounts/fireworks/models/future-model',
        shortId: 'future-model',
        displayName: 'Future Model',
        maxInputTokens: 1_048_576,
        maxOutputTokens: 131_072,
        vision: true,
      }],
    }
    expect(() => renderFireworksNexus(snapshot, new Set())).toThrow('absent from the installed Fireworks catalog')
  })
})
