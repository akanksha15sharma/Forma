import type { AIModel, ModelPricing } from '@/lib/ai/types'

export type ModelTier = 'free' | 'paid' | 'unknown'

const usdFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 0,
  maximumFractionDigits: 4,
})

function price(value: unknown): number | null {
  if (typeof value === 'number')
    return Number.isFinite(value) &&
      value >= 0 &&
      Number.isFinite(value * 1_000_000)
      ? value
      : null
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (/^(?:0+(?:\.0*)?|\.0+)(?:e[+-]?\d+)?$/i.test(text)) return 0
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return null
  const result = Number(text)
  return result > 0 && Number.isFinite(result * 1_000_000) ? result : null
}

export function isOfficialFreeModelId(id: string): boolean {
  return id === 'openrouter/free' || id.endsWith(':free')
}

export function parsePricing(value: unknown, modelId = ''): ModelPricing {
  const data =
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)
      : {}
  const requiredPrice = (amount: unknown) =>
    amount == null && isOfficialFreeModelId(modelId) ? 0 : price(amount)
  return {
    prompt: requiredPrice(data.prompt),
    completion: requiredPrice(data.completion),
    request: data.request == null ? 0 : price(data.request),
    reasoning:
      data.internal_reasoning == null ? 0 : price(data.internal_reasoning),
  }
}

export function modelTier(model: AIModel): ModelTier {
  const rates =
    model.pricing ??
    (isOfficialFreeModelId(model.id)
      ? parsePricing(undefined, model.id)
      : undefined)
  if (!rates) return 'unknown'
  const values = [
    rates.prompt,
    rates.completion,
    rates.request,
    rates.reasoning,
  ]
  if (values.some((value) => value !== null && value > 0)) return 'paid'
  if (values.every((value) => value === 0)) return 'free'
  return 'unknown'
}

export function findFreeModel(models: AIModel[]): AIModel | undefined {
  const free = models.filter((model) => modelTier(model) === 'free')
  return (
    free.find((model) => model.id === 'openrouter/free') ??
    free.find((model) => model.id.endsWith(':free')) ??
    free[0]
  )
}

function dollars(value: number): string {
  if (value === 0) return '$0'
  if (value < 0.0001) return `$${value.toExponential(2)}`
  return usdFormatter.format(value)
}

export function modelPriceLabel(model: AIModel): string {
  const rates =
    model.pricing ??
    (isOfficialFreeModelId(model.id)
      ? parsePricing(undefined, model.id)
      : undefined)
  if (!rates) return 'Pricing unavailable'
  const input =
    rates.prompt === null
      ? 'Unknown input price'
      : `${dollars(rates.prompt * 1_000_000)} input`
  const output =
    rates.completion === null
      ? 'unknown output price'
      : `${dollars(rates.completion * 1_000_000)} output`
  const extra = [
    rates.request === null
      ? 'request fee unknown'
      : rates.request > 0
        ? `${dollars(rates.request)} / request`
        : '',
    rates.reasoning === null
      ? 'reasoning price unknown'
      : rates.reasoning > 0
        ? `${dollars(rates.reasoning * 1_000_000)} reasoning / 1M tokens`
        : '',
  ].filter(Boolean)
  return `${input} · ${output} / 1M tokens${extra.length ? ` · ${extra.join(' · ')}` : ''}`
}
