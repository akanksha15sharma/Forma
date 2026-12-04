import { vi } from 'vitest'

export const models = [
  { id: 'test/free', name: 'Everyday model' },
  { id: 'test/writing', name: 'Writing model' },
  { id: 'test/fast', name: 'Fast model' },
] as const

export const modelResponse = {
  data: models.map((model, index) => ({
    ...model,
    context_length: 32_768,
    pricing: {
      prompt: index === 0 ? '0' : '0.000001',
      completion: index === 0 ? '0' : '0.000002',
      request: '0',
    },
    architecture: { input_modalities: ['text'], output_modalities: ['text'] },
    top_provider: { max_completion_tokens: 4096 },
  })),
}
export const testKey = 'sk-or-test-credential-not-real'
export function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
export function delta(text: string) {
  return `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })}\n\n`
}
export const done =
  'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'
export function streamResponse(text = delta('A real streamed answer') + done) {
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(text))
        controller.close()
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream' } },
  )
}
export function controlledStream() {
  let streamController: ReadableStreamDefaultController<Uint8Array>
  let cancelled = false
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        streamController = controller
      },
      cancel() {
        cancelled = true
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream' } },
  )
  return {
    response,
    write: (text: string) =>
      streamController.enqueue(new TextEncoder().encode(text)),
    close: () => streamController.close(),
    isCancelled: () => cancelled,
  }
}
export function requestURL(input: RequestInfo | URL): string {
  return typeof input === 'string'
    ? input
    : input instanceof URL
      ? input.href
      : input.url
}
export function requestBody(body: BodyInit | null | undefined): unknown {
  if (typeof body !== 'string') throw new Error('Expected a JSON request body')
  return JSON.parse(body) as unknown
}
export function mockOpenRouter(
  completion: () => Response = () => streamResponse(),
) {
  const fetcher = vi.fn<typeof fetch>((input) => {
    const url = requestURL(input)
    if (url.endsWith('/key'))
      return Promise.resolve(jsonResponse({ data: { limit_remaining: 10 } }))
    if (url.endsWith('/models/user'))
      return Promise.resolve(jsonResponse(modelResponse))
    if (url.endsWith('/chat/completions')) return Promise.resolve(completion())
    return Promise.reject(new Error('Unexpected request'))
  })
  return fetcher
}
