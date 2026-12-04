import { describe, expect, it, vi } from 'vitest'
import { createOpenRouterClient, parseModels } from '@/lib/ai/openrouter'
import {
  requestURL,
  controlledStream,
  delta,
  done,
  jsonResponse,
  mockOpenRouter,
  modelResponse,
  models,
  testKey,
} from '@/test/fixtures/openrouter'

describe('memory-only OpenRouter connection', () => {
  it('validates the key and exposes only non-secret connection metadata', async () => {
    const fetcher = mockOpenRouter()
    const client = createOpenRouterClient(fetcher)
    await client.connect(testKey)
    expect(client.getSnapshot().status).toBe('connected')
    expect(JSON.stringify(client.getSnapshot())).not.toContain(testKey)
    const request = fetcher.mock.calls[0]
    expect(request?.[0]).toBe('https://openrouter.ai/api/v1/key')
    expect(request?.[1]).toMatchObject({
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      headers: { Authorization: `Bearer ${testKey}` },
    })
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    client.disconnect()
    await expect(client.listModels()).rejects.toMatchObject({ kind: 'auth' })
    expect(createOpenRouterClient(fetcher).getSnapshot().status).toBe(
      'disconnected',
    )
  })

  it('does not resurrect a key after disconnecting during validation', async () => {
    let resolve: (value: Response) => void = () => undefined
    const client = createOpenRouterClient(
      () =>
        new Promise<Response>((done) => {
          resolve = done
        }),
    )
    const connection = client.connect(testKey)
    client.disconnect()
    resolve(jsonResponse({ data: {} }))
    await expect(connection).rejects.toMatchObject({ kind: 'aborted' })
    expect(client.getSnapshot().status).toBe('disconnected')
  })

  it.each([401, 402, 403, 429, 503])(
    'returns a safe message for HTTP %s without reflecting credentials',
    async (status) => {
      const client = createOpenRouterClient(() =>
        Promise.resolve(jsonResponse({ error: { message: testKey } }, status)),
      )
      await expect(client.connect(testKey)).rejects.not.toThrow(testKey)
      expect(client.getSnapshot().status).toBe('disconnected')
      expect(client.getSnapshot().error).not.toContain(testKey)
    },
  )

  it('filters unsupported modalities and loads the account-filtered catalog', async () => {
    const fetcher = mockOpenRouter()
    const client = createOpenRouterClient(fetcher)
    await client.connect(testKey)
    expect(await client.listModels()).toHaveLength(3)
    expect(fetcher.mock.calls[1]?.[0]).toBe(
      'https://openrouter.ai/api/v1/models/user',
    )
    expect(
      parseModels({
        data: [
          ...modelResponse.data,
          {
            id: 'test/image',
            name: 'Image only',
            architecture: {
              input_modalities: ['text'],
              output_modalities: ['image'],
            },
          },
          modelResponse.data[0],
        ],
      }),
    ).toHaveLength(3)
    client.disconnect()
  })

  it('decodes UTF-8 characters split across network chunks', async () => {
    const bytes = new TextEncoder().encode(delta('Hello 🌏 नमस्ते') + done)
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const byte of bytes) controller.enqueue(new Uint8Array([byte]))
          controller.close()
        },
      }),
      { headers: { 'Content-Type': 'text/event-stream' } },
    )
    const client = createOpenRouterClient(mockOpenRouter(() => response))
    await client.connect(testKey)
    let text = ''
    await client.stream({
      model: models[0].id,
      messages: [{ role: 'user', content: 'Hello' }],
      maxTokens: 100,
      signal: new AbortController().signal,
      onDelta: (value) => {
        text += value
      },
    })
    expect(text).toBe('Hello 🌏 नमस्ते')
    client.disconnect()
  })

  it('aborts an in-flight reader on disconnect', async () => {
    const stream = controlledStream()
    const client = createOpenRouterClient(mockOpenRouter(() => stream.response))
    await client.connect(testKey)
    const received = vi.fn()
    const result = client.stream({
      model: models[0].id,
      messages: [{ role: 'user', content: 'Hello' }],
      maxTokens: 100,
      signal: new AbortController().signal,
      onDelta: received,
    })
    stream.write(delta('Partial'))
    await vi.waitFor(() => expect(received).toHaveBeenCalledWith('Partial'))
    client.disconnect()
    await expect(result).rejects.toMatchObject({ kind: 'aborted' })
    expect(stream.isCancelled()).toBe(true)
  })

  it('reports idle timeouts without automatically retrying', async () => {
    const stream = controlledStream()
    const fetcher = mockOpenRouter(() => stream.response)
    const client = createOpenRouterClient(fetcher)
    await client.connect(testKey)
    vi.useFakeTimers()
    try {
      const result = client.stream({
        model: models[0].id,
        messages: [{ role: 'user', content: 'Hello' }],
        maxTokens: 100,
        signal: new AbortController().signal,
        onDelta: () => undefined,
      })
      const assertion = expect(result).rejects.toMatchObject({
        kind: 'timeout',
      })
      await vi.advanceTimersByTimeAsync(45_001)
      await assertion
      expect(
        fetcher.mock.calls.filter(([url]) =>
          requestURL(url).endsWith('/chat/completions'),
        ),
      ).toHaveLength(1)
    } finally {
      client.disconnect()
      vi.useRealTimers()
    }
  })
})

it('handles JSON errors returned instead of an SSE stream without exposing the provider body', async () => {
  const fetcher = mockOpenRouter(() =>
    jsonResponse({ error: { code: 401, message: testKey } }),
  )
  const client = createOpenRouterClient(fetcher)
  await client.connect(testKey)
  await expect(
    client.stream({
      model: models[0].id,
      messages: [{ role: 'user', content: 'Hello' }],
      maxTokens: 100,
      signal: new AbortController().signal,
      onDelta: () => undefined,
    }),
  ).rejects.toMatchObject({ kind: 'auth' })
  expect(client.getSnapshot().status).toBe('disconnected')
  expect(client.getSnapshot().error).not.toContain(testKey)
})

it('cancels an unsupported response body before reporting a protocol error', async () => {
  const cancel = vi.fn()
  const response = new Response(new ReadableStream<Uint8Array>({ cancel }), {
    headers: { 'Content-Type': 'text/plain' },
  })
  const client = createOpenRouterClient(mockOpenRouter(() => response))
  await client.connect(testKey)
  try {
    await expect(
      client.stream({
        model: models[0].id,
        messages: [{ role: 'user', content: 'Hello' }],
        maxTokens: 100,
        signal: new AbortController().signal,
        onDelta: () => undefined,
      }),
    ).rejects.toMatchObject({ kind: 'protocol' })
    expect(cancel).toHaveBeenCalledOnce()
  } finally {
    client.disconnect()
  }
})
