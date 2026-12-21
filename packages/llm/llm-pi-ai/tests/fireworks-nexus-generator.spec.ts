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

  it('omits auto, unused DeepSeek models and spot/flex routers while keeping fast and ultrafast models', () => {
    const snapshot = JSON.parse(readFileSync(fixture, 'utf8')) as NexusSnapshot
    const source = renderFireworksNexus(snapshot)
    expect(snapshot.models.some(model => model.shortId === 'auto')).toBe(true)
    expect(snapshot.models.filter(model => model.serverlessMode === 'spot')).toHaveLength(4)
    expect(source).not.toContain("id: 'auto'")
    expect(source).not.toContain("-spot'")
    expect(source).not.toContain("-flex'")
    expect(source).not.toContain("'deepseek-flash-latest'")
    expect(source).not.toContain("'deepseek-v4p1-flash'")
    expect(source).not.toContain("'deepseek-v4p1-flash-1017'")
    expect(source).not.toContain("'deepseek-v4p1-flash-1017-ultrafast'")
    expect(source).toContain("'deepseek-v4p1-flash-1214'")
    expect(source).toContain("'deepseek-v4p1-flash-1214-ultrafast'")
    expect(source).toContain("'glm-5p3-fast'")

    const base = snapshot.models.find(model => model.shortId === 'glm-5p3')!
    const withFlex: NexusSnapshot = {
      ...snapshot,
      count: snapshot.count + 1,
      models: [
        ...snapshot.models,
        {
          ...base,
          id: 'accounts/fireworks/routers/glm-5p3-flex',
          shortId: 'glm-5p3-flex',
          serverlessMode: 'flex',
        },
      ],
    }
    expect(renderFireworksNexus(withFlex)).toBe(source)
    const withFlexSuffixOnly: NexusSnapshot = {
      ...snapshot,
      count: snapshot.count + 1,
      models: [
        ...snapshot.models,
        { ...base, id: 'accounts/fireworks/routers/glm-5p3-flex', shortId: 'glm-5p3-flex' },
      ],
    }
    expect(renderFireworksNexus(withFlexSuffixOnly)).toBe(source)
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
          id: 'accounts/fireworks/routers/future-flex',
          shortId: 'future-flex',
          displayName: 'Future Flex',
          maxInputTokens: 1_048_576,
          maxOutputTokens: 131_072,
          vision: true,
          serverlessMode: 'flex',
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
