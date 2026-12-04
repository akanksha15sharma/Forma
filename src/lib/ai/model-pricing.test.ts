import { describe, expect, it } from 'vitest'
import {
  findFreeModel,
  modelPriceLabel,
  modelTier,
  parsePricing,
} from '@/lib/ai/model-pricing'
import { parseModels } from '@/lib/ai/openrouter'
import { modelResponse } from '@/test/fixtures/openrouter'
import { publicCatalogSample } from '@/test/fixtures/openrouter-public-catalog'

function model(pricing: unknown, id = 'test/model') {
  return {
    id,
    name: 'Test model',
    contextLength: 4096,
    maxCompletionTokens: 1024,
    pricing: parsePricing(pricing, id),
  }
}
describe('model pricing metadata', () => {
  it('converts per-token prices into clearly labelled USD rates', () => {
    const paid = model({
      prompt: '0.000001',
      completion: '0.000002',
      request: '0',
    })
    expect(modelTier(paid)).toBe('paid')
    expect(modelPriceLabel(paid)).toBe('$1 input · $2 output / 1M tokens')
    expect(
      modelPriceLabel(model({ prompt: '0', completion: '0', request: '0.01' })),
    ).toContain('$0.01 / request')
  })
  it('keeps explicit charges paid, including contradictory free-variant metadata', () => {
    expect(
      modelTier(model({ prompt: '0', completion: '0.000', request: '0e0' })),
    ).toBe('free')
    expect(
      modelTier(
        model(
          { prompt: '0.000001', completion: '0', request: '0' },
          'test/model:free',
        ),
      ),
    ).toBe('paid')
    expect(
      modelTier(
        model({
          prompt: '0',
          completion: '0',
          request: '0',
          internal_reasoning: '0.000001',
        }),
      ),
    ).toBe('paid')
  })
  it.each([
    undefined,
    null,
    {},
    { prompt: '-1', completion: '0', request: '0' },
    { prompt: '', completion: '0', request: '0' },
    { prompt: '1e-1000', completion: '0', request: '0' },
    { prompt: 'Infinity', completion: '0', request: '0' },
  ])('does not claim incomplete or invalid pricing is free: %j', (pricing) => {
    expect(modelTier(model(pricing))).toBe('unknown')
    expect(modelPriceLabel(model(pricing))).not.toContain('NaN')
  })
  it('does not round a positive price down to a free label', () => {
    const tiny = model({ prompt: '1e-15', completion: '1e-15', request: '0' })
    expect(modelTier(tiny)).toBe('paid')
    expect(modelPriceLabel(tiny)).toContain('$1.00e-9')
  })
  it('finds a verified free text model while excluding mixed-output generation models', () => {
    const models = parseModels({
      data: [
        { ...modelResponse.data[1], id: 'test/paid:free' },
        {
          ...modelResponse.data[0],
          id: 'test/mixed',
          architecture: {
            input_modalities: ['text'],
            output_modalities: ['text', 'image'],
          },
        },
        { ...modelResponse.data[0], id: 'test/free-text' },
      ],
    })
    expect(findFreeModel(models)?.id).toBe('test/free-text')
    expect(models.some((item) => item.id === 'test/mixed')).toBe(false)
    expect(findFreeModel([model({}, 'test/unknown')])).toBeUndefined()
  })
})

it('classifies the inspected public catalog correctly when optional fees are omitted', () => {
  const parsed = parseModels(publicCatalogSample)
  expect(parsed).toHaveLength(5)
  expect(
    parsed
      .filter((entry) => modelTier(entry) === 'free')
      .map((entry) => entry.id)
      .sort(),
  ).toEqual([
    'openrouter/free',
    'recursive/flint-v1.1:free',
    '~recursive/flint-latest:free',
  ])
  expect(findFreeModel(parsed)?.id).toBe('openrouter/free')
  expect(
    modelTier(parsed.find((entry) => entry.id === 'qwen/qwen4-35b-a3b')!),
  ).toBe('paid')
  expect(
    modelTier(parsed.find((entry) => entry.id === 'openrouter/bodybuilder')!),
  ).toBe('unknown')
  expect(modelPriceLabel(findFreeModel(parsed)!)).toBe(
    '$0 input · $0 output / 1M tokens',
  )
})

it.each([
  {},
  { request: null, internal_reasoning: null },
  { request: undefined, internal_reasoning: undefined },
])('treats omitted or null optional fees as not applicable: %j', (optional) => {
  const entry = model({ prompt: '0', completion: '0', ...optional })
  expect(entry.pricing).toEqual({
    prompt: 0,
    completion: 0,
    request: 0,
    reasoning: 0,
  })
  expect(modelTier(entry)).toBe('free')
  expect(modelPriceLabel(entry)).not.toContain('unknown')
})

it('uses official catalog variants when required prices are omitted, without trusting arbitrary names', () => {
  expect(modelTier(model({}, 'vendor/chat:free'))).toBe('free')
  expect(modelTier(model(undefined, 'openrouter/free'))).toBe('free')
  expect(modelTier(model({}, 'vendor/free-model'))).toBe('unknown')
  expect(
    modelTier(
      model({ prompt: 'invalid', completion: '0' }, 'vendor/chat:free'),
    ),
  ).toBe('unknown')
  expect(
    modelTier(model({ prompt: '-1', completion: '-1' }, 'vendor/chat:free')),
  ).toBe('unknown')
  expect(
    modelTier(
      model(
        { prompt: '0', completion: '0', request: 'invalid' },
        'vendor/chat:free',
      ),
    ),
  ).toBe('unknown')
})

it('prefers available official free routes and never invents an unavailable variant', () => {
  const zeroRate = model({ prompt: '0', completion: '0' }, 'vendor/zero-rate')
  const freeVariant = model(
    { prompt: '0', completion: '0' },
    'vendor/chat:free',
  )
  const router = model({ prompt: '0', completion: '0' }, 'openrouter/free')
  expect(findFreeModel([zeroRate, freeVariant])?.id).toBe(freeVariant.id)
  expect(findFreeModel([zeroRate, router, freeVariant])?.id).toBe(router.id)
  expect(findFreeModel([zeroRate])?.id).toBe(zeroRate.id)
  expect(
    findFreeModel([model({ prompt: '1', completion: '2' }, 'vendor/paid')]),
  ).toBeUndefined()
})
