import { findFreeModel, parsePricing } from '@/lib/ai/model-pricing'
import { AIError, providerError, safeAIError } from '@/lib/ai/errors'
import { isModelId } from '@/features/chat/models'
import { CompletionStreamParser } from '@/lib/ai/sse'
import type {
  AIModel,
  APIMessage,
  ConnectionSnapshot,
  StreamResult,
} from '@/lib/ai/types'

const baseURL = 'https://openrouter.ai/api/v1'
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function parseModels(value: unknown): AIModel[] {
  if (!record(value) || !Array.isArray(value.data))
    throw new AIError(
      'protocol',
      'OpenRouter returned an unreadable model list.',
    )
  const models: AIModel[] = []
  const seen = new Set<string>()
  for (const candidate of value.data as unknown[]) {
    if (
      !record(candidate) ||
      typeof candidate.id !== 'string' ||
      typeof candidate.name !== 'string' ||
      !isModelId(candidate.id) ||
      seen.has(candidate.id)
    )
      continue
    const architecture = candidate.architecture
    if (
      !record(architecture) ||
      !Array.isArray(architecture.input_modalities) ||
      !architecture.input_modalities.includes('text') ||
      !Array.isArray(architecture.output_modalities) ||
      !architecture.output_modalities.includes('text') ||
      !architecture.output_modalities.every((modality) => modality === 'text')
    )
      continue
    if (
      Array.isArray(candidate.endpoints) &&
      !candidate.endpoints.includes('/api/v1/chat/completions')
    )
      continue
    seen.add(candidate.id)
    const provider = candidate.top_provider
    models.push({
      id: candidate.id,
      name: candidate.name,
      pricing: parsePricing(candidate.pricing, candidate.id),
      contextLength:
        typeof candidate.context_length === 'number' &&
        Number.isFinite(candidate.context_length) &&
        candidate.context_length > 512
          ? candidate.context_length
          : 4096,
      maxCompletionTokens:
        record(provider) &&
        typeof provider.max_completion_tokens === 'number' &&
        Number.isFinite(provider.max_completion_tokens) &&
        provider.max_completion_tokens > 0
          ? provider.max_completion_tokens
          : 2048,
    })
  }
  return models.sort((first, second) => first.name.localeCompare(second.name))
}

export function createOpenRouterClient(
  fetcher: typeof fetch = (input, init) => fetch(input, init),
) {
  let apiKey: string | null = null
  let epoch = 0
  let snapshot: ConnectionSnapshot = {
    status: 'disconnected',
    epoch,
    error: null,
  }
  let catalog: AIModel[] = []
  const listeners = new Set<() => void>()
  const controllers = new Set<AbortController>()
  function publish(
    status: ConnectionSnapshot['status'],
    error: string | null = null,
  ) {
    snapshot = { status, epoch, error }
    listeners.forEach((listener) => listener())
  }
  function clear(error: string | null = null) {
    apiKey = null
    catalog = []
    epoch++
    for (const controller of controllers) controller.abort()
    controllers.clear()
    publish('disconnected', error)
  }
  function scope(signal?: AbortSignal, timeout = 20_000) {
    const controller = new AbortController()
    controllers.add(controller)
    let timedOut = false
    let timer: ReturnType<typeof setTimeout>
    const touch = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        timedOut = true
        controller.abort()
      }, timeout)
    }
    const abort = () => controller.abort()
    if (signal?.aborted) controller.abort()
    signal?.addEventListener('abort', abort, { once: true })
    touch()
    return {
      signal: controller.signal,
      touch,
      timeout: () => {
        timedOut = true
        controller.abort()
      },
      failure: (error: unknown) =>
        timedOut
          ? new AIError(
              'timeout',
              'OpenRouter stopped responding. Your partial response has been kept.',
            )
          : error instanceof AIError
            ? error
            : controller.signal.aborted
              ? new AIError('aborted', 'Generation stopped.')
              : safeAIError(error),
      close: () => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        controllers.delete(controller)
      },
    }
  }
  async function request(
    path: '/key' | '/models/user' | '/chat/completions',
    key: string,
    signal: AbortSignal,
    body?: object,
  ) {
    const requestEpoch = epoch
    const response = await fetcher(baseURL + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${key}`,
        ...(body
          ? { 'Content-Type': 'application/json', Accept: 'text/event-stream' }
          : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    })
    if (!response.ok) {
      if (
        response.status === 401 &&
        requestEpoch === epoch &&
        snapshot.status === 'connected'
      )
        clear(providerError(401).message)
      if (response.body) await response.body.cancel().catch(() => undefined)
      throw providerError(response.status)
    }
    return response
  }
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    disconnect: () => clear(),
    connect: async (candidate: string): Promise<void> => {
      clear()
      const key = candidate.trim()
      if (!key || key.length > 512 || /\s/.test(key)) {
        const error = new AIError('auth', 'Enter a valid OpenRouter API key.')
        publish('disconnected', error.message)
        throw error
      }
      const attempt = epoch
      publish('connecting')
      const operation = scope()
      try {
        const response = await request('/key', key, operation.signal)
        const data: unknown = await response.json()
        if (!record(data) || !record(data.data))
          throw new AIError(
            'protocol',
            'OpenRouter could not verify this key. Try connecting again.',
          )
        if (attempt !== epoch || operation.signal.aborted)
          throw new AIError('aborted', 'Connection cancelled.')
        apiKey = key
        publish('connected')
      } catch (error) {
        const safe = operation.failure(error)
        if (attempt === epoch) {
          apiKey = null
          publish('disconnected', safe.message)
        }
        throw safe
      } finally {
        operation.close()
      }
    },
    getDefaultModel: () => findFreeModel(catalog),
    getModel: (id: string) => catalog.find((model) => model.id === id),
    listModels: async (signal?: AbortSignal): Promise<AIModel[]> => {
      if (!apiKey) throw providerError(401)
      const operation = scope(signal)
      const requestEpoch = epoch
      try {
        const response = await request('/models/user', apiKey, operation.signal)
        const data: unknown = await response.json()
        const models = parseModels(data)
        if (requestEpoch !== epoch || operation.signal.aborted)
          throw new AIError('aborted', 'Model loading cancelled.')
        catalog = models
        return models
      } catch (error) {
        throw operation.failure(error)
      } finally {
        operation.close()
      }
    },
    stream: async ({
      model,
      messages,
      maxTokens,
      signal,
      onDelta,
    }: {
      model: string
      messages: APIMessage[]
      maxTokens: number
      signal: AbortSignal
      onDelta: (text: string) => void
    }): Promise<StreamResult> => {
      if (!apiKey) throw providerError(401)
      const operation = scope(signal, 45_000)
      const requestEpoch = epoch
      const totalTimer = setTimeout(operation.timeout, 300_000)
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
      const cancelReader = () => {
        if (reader) void reader.cancel().catch(() => undefined)
      }
      operation.signal.addEventListener('abort', cancelReader, { once: true })
      try {
        const response = await request(
          '/chat/completions',
          apiKey,
          operation.signal,
          { model, messages, stream: true, max_tokens: maxTokens },
        )
        const contentType = response.headers.get('content-type') ?? ''
        if (contentType.includes('application/json')) {
          const data: unknown = await response.json().catch(() => null)
          if (record(data) && record(data.error))
            throw providerError(
              typeof data.error.code === 'number' ? data.error.code : 502,
            )
        }
        if (!contentType.includes('text/event-stream') || !response.body) {
          if (response.body) await response.body.cancel().catch(() => undefined)
          throw new AIError(
            'protocol',
            'The provider did not return a response stream. Try another model.',
          )
        }
        reader = response.body.getReader()
        if (operation.signal.aborted)
          throw new AIError('aborted', 'Generation stopped.')
        const decoder = new TextDecoder()
        const parser = new CompletionStreamParser(onDelta)
        while (!parser.done) {
          const { done, value } = await reader.read()
          if (operation.signal.aborted)
            throw new AIError('aborted', 'Generation stopped.')
          if (done) {
            parser.feed(decoder.decode(), true)
            break
          }
          operation.touch()
          parser.feed(decoder.decode(value, { stream: true }))
        }
        return parser.result()
      } catch (error) {
        const failure = operation.failure(error)
        if (failure.kind === 'auth' && requestEpoch === epoch)
          clear(failure.message)
        throw failure
      } finally {
        clearTimeout(totalTimer)
        operation.signal.removeEventListener('abort', cancelReader)
        if (reader) {
          await reader.cancel().catch(() => undefined)
          reader.releaseLock()
        }
        operation.close()
      }
    },
  }
}

export type OpenRouterClient = ReturnType<typeof createOpenRouterClient>
export const openRouterClient = createOpenRouterClient()
