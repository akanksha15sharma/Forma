import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatDatabase } from '@/lib/db/database'
import { publicCatalogSample } from '@/test/fixtures/openrouter-public-catalog'
import { ChatRepository } from '@/lib/db/chat-repository'
import {
  createOpenRouterClient,
  type OpenRouterClient,
} from '@/lib/ai/openrouter'
import {
  createGenerationService,
  type GenerationState,
} from '@/lib/ai/generation-service'
import {
  models,
  modelResponse,
  jsonResponse,
  requestURL,
  requestBody,
  controlledStream,
  delta,
  done,
  mockOpenRouter,
  streamResponse,
  testKey,
} from '@/test/fixtures/openrouter'

let database: ChatDatabase
let repository: ChatRepository
let client: OpenRouterClient
let service: ReturnType<typeof createGenerationService>
let state: GenerationState
let fetcher: ReturnType<typeof mockOpenRouter>
let completion: () => Response
let id: string

beforeEach(async () => {
  database = new ChatDatabase(`forma-generation-${crypto.randomUUID()}`)
  repository = new ChatRepository(database)
  id = await repository.appendMessage('A question')
  await repository.setModel(models[0].id, id)
  completion = () => streamResponse()
  fetcher = mockOpenRouter(() => completion())
  client = createOpenRouterClient(fetcher)
  await client.connect(testKey)
  state = { active: null, error: null }
  service = createGenerationService(
    repository,
    client,
    (next) => {
      state = next
    },
    () => Promise.resolve(),
  )
})
afterEach(async () => {
  client.disconnect()
  service.stop()
  await service.waitForIdle()
  await database.delete()
})

function assistant() {
  return database.messages
    .where('conversationId')
    .equals(id)
    .filter((message) => message.role === 'assistant')
    .sortBy('position')
}

describe('persisted AI generation', () => {
  it('streams and saves a complete assistant response without storing the credential', async () => {
    expect(service.start(id)).toBe(true)
    expect(service.start(id)).toBe(false)
    await service.waitForIdle()
    expect(await assistant()).toMatchObject([
      {
        role: 'assistant',
        status: 'complete',
        content: 'A real streamed answer',
      },
    ])
    expect(state.active).toBeNull()
    const body = fetcher.mock.calls.find(([url]) =>
      requestURL(url).endsWith('/chat/completions'),
    )?.[1]?.body
    expect(requestBody(body)).toMatchObject({
      stream: true,
      messages: [{ role: 'user', content: 'A question' }],
    })
    const stored = JSON.stringify(
      await Promise.all(database.tables.map((table) => table.toArray())),
    )
    expect(stored).not.toContain(testKey)
    expect(await database.generations.count()).toBe(0)
  })

  it('checkpoints partial text and saves it as stopped when cancelled', async () => {
    const stream = controlledStream()
    completion = () => stream.response
    service.start(id)
    await vi.waitFor(() => expect(state.active?.phase).toBe('streaming'))
    stream.write(delta('Keep this partial'))
    await vi.waitFor(async () =>
      expect((await assistant())[0]?.content).toBe('Keep this partial'),
    )
    service.stop()
    await service.waitForIdle()
    expect(await assistant()).toMatchObject([
      { status: 'stopped', content: 'Keep this partial' },
    ])
    expect(stream.isCancelled()).toBe(true)
  })

  it('keeps a failed attempt and retries without duplicating the user message or failed context', async () => {
    completion = () =>
      streamResponse(
        delta('Partial') +
          `data: ${JSON.stringify({ error: { code: 503, message: testKey } })}\n\n`,
      )
    service.start(id)
    await service.waitForIdle()
    expect((await assistant())[0]).toMatchObject({
      status: 'error',
      content: 'Partial',
    })
    expect((await assistant())[0]?.error).not.toContain(testKey)
    completion = () => streamResponse(delta('Retry worked') + done)
    service.start(id)
    await service.waitForIdle()
    expect(await assistant()).toMatchObject([
      { status: 'error', content: 'Partial' },
      { status: 'complete', content: 'Retry worked' },
    ])
    const conversation = (await repository.load()).conversations[0]
    expect(
      conversation?.messages.filter((message) => message.role === 'user'),
    ).toHaveLength(1)
    const requests = fetcher.mock.calls.filter(([url]) =>
      requestURL(url).endsWith('/chat/completions'),
    )
    expect(requests).toHaveLength(2)
    expect(requestBody(requests[1]?.[1]?.body)).toMatchObject({
      messages: [{ role: 'user', content: 'A question' }],
    })
  })

  it('does not automatically retry a truncated stream', async () => {
    completion = () => streamResponse(delta('Interrupted'))
    service.start(id)
    await service.waitForIdle()
    expect((await assistant())[0]).toMatchObject({
      status: 'error',
      content: 'Interrupted',
    })
    expect(
      fetcher.mock.calls.filter(([url]) =>
        requestURL(url).endsWith('/chat/completions'),
      ),
    ).toHaveLength(1)
  })

  it('does not recreate a deleted conversation when a late stream finishes', async () => {
    const stream = controlledStream()
    completion = () => stream.response
    service.start(id)
    await vi.waitFor(() => expect(state.active?.phase).toBe('streaming'))
    await repository.deleteConversation(id)
    stream.write(delta('Late output') + done)
    stream.close()
    await service.waitForIdle()
    expect(await database.conversations.count()).toBe(0)
    expect(await database.messages.count()).toBe(0)
    expect(state.active).toBeNull()
  })

  it('retains a response in memory after a storage failure and retries saving without another API call', async () => {
    vi.spyOn(repository, 'finishGeneration').mockRejectedValueOnce(
      new Error('Storage unavailable'),
    )
    service.start(id)
    await service.waitForIdle()
    expect(state.active).toMatchObject({
      phase: 'save-error',
      content: 'A real streamed answer',
    })
    await service.retrySave()
    expect((await assistant())[0]?.status).toBe('complete')
    expect(state.active).toBeNull()
    expect(
      fetcher.mock.calls.filter(([url]) =>
        requestURL(url).endsWith('/chat/completions'),
      ),
    ).toHaveLength(1)
  })

  it('rejects a second tab while a valid generation lease exists', async () => {
    await repository.beginGeneration(id, models[0].id, 'other-owner')
    service.start(id)
    await service.waitForIdle()
    expect(state.error?.message).toContain('already running')
    expect(
      fetcher.mock.calls.filter(([url]) =>
        requestURL(url).endsWith('/chat/completions'),
      ),
    ).toHaveLength(0)
  })
})

it('regenerates a completed response and uses the newest successful attempt in later context', async () => {
  service.start(id)
  await service.waitForIdle()
  const userId = (await repository.load()).conversations[0]!.messages[0]!.id
  completion = () => streamResponse(delta('A better answer') + done)
  service.start(id, userId, { mode: 'regenerate' })
  await service.waitForIdle()
  expect(await assistant()).toMatchObject([
    { content: 'A real streamed answer', status: 'complete' },
    { content: 'A better answer', status: 'complete' },
  ])
  await repository.appendMessage('Follow up', id)
  service.start(id)
  await service.waitForIdle()
  const requests = fetcher.mock.calls.filter(([url]) =>
    requestURL(url).endsWith('/chat/completions'),
  )
  expect(requestBody(requests[2]?.[1]?.body)).toMatchObject({
    messages: [
      { role: 'user', content: 'A question' },
      { role: 'assistant', content: 'A better answer' },
      { role: 'user', content: 'Follow up' },
    ],
  })
})

it('edits an earlier user message atomically and resends only its revised context', async () => {
  service.start(id)
  await service.waitForIdle()
  await repository.appendMessage('Later question', id)
  const userId = (await repository.load()).conversations[0]!.messages[0]!.id
  completion = () => streamResponse(delta('Revised response') + done)
  service.start(id, userId, { mode: 'edit', content: '  Revised question  ' })
  await service.waitForIdle()
  const saved = (await repository.load()).conversations[0]!
  expect(saved.messages).toMatchObject([
    { id: userId, content: 'Revised question' },
    { role: 'assistant', content: 'Revised response', status: 'complete' },
  ])
  const requests = fetcher.mock.calls.filter(([url]) =>
    requestURL(url).endsWith('/chat/completions'),
  )
  expect(requestBody(requests[1]?.[1]?.body)).toMatchObject({
    messages: [{ role: 'user', content: 'Revised question' }],
  })
  expect(saved.title).toBe('Revised question')
})

it('rolls back an edit if reserving its assistant fails and never calls the provider', async () => {
  service.start(id)
  await service.waitForIdle()
  await repository.appendMessage('Keep this later message', id)
  const before = await repository.load()
  const userId = before.conversations[0]!.messages[0]!.id
  vi.spyOn(database.generations, 'put').mockRejectedValueOnce(
    new Error('Storage unavailable'),
  )
  service.start(id, userId, { mode: 'edit', content: 'Must roll back' })
  await service.waitForIdle()
  expect((await repository.load()).conversations).toEqual(before.conversations)
  expect(
    fetcher.mock.calls.filter(([url]) =>
      requestURL(url).endsWith('/chat/completions'),
    ),
  ).toHaveLength(1)
})

it('releases the page after another tab takes ownership instead of getting stuck retrying a save', async () => {
  const stream = controlledStream()
  completion = () => stream.response
  service.start(id)
  await vi.waitFor(() => expect(state.active?.phase).toBe('streaming'))
  stream.write(delta('Saved text'))
  await vi.waitFor(async () =>
    expect((await assistant())[0]?.content).toBe('Saved text'),
  )
  const messageId = state.active!.messageId!
  await database.messages.update(messageId, { status: 'interrupted' })
  await database.generations.delete(id)
  stream.write(done)
  await service.waitForIdle()
  expect(state.active).toBeNull()
  expect(state.error?.message).toContain('Another tab changed')
  expect((await assistant())[0]).toMatchObject({
    status: 'interrupted',
    content: 'Saved text',
  })
  const otherId = await repository.appendMessage('Another conversation')
  completion = () => streamResponse()
  expect(service.start(otherId)).toBe(true)
  await service.waitForIdle()
  expect(state.active).toBeNull()
})

it('resolves an unspecified model to a verified free catalog entry before requesting inference', async () => {
  await database.conversations.update(id, { modelId: '' })
  service.start(id)
  await service.waitForIdle()
  const requests = fetcher.mock.calls.filter(([url]) =>
    requestURL(url).endsWith('/chat/completions'),
  )
  expect(requests).toHaveLength(1)
  expect(requestBody(requests[0]?.[1]?.body)).toMatchObject({
    model: models[0].id,
  })
  expect((await repository.load()).conversations[0]?.modelId).toBe(models[0].id)
})

it('never chooses a paid model automatically when no free model is available', async () => {
  await database.conversations.update(id, { modelId: '' })
  fetcher.mockResolvedValueOnce(
    jsonResponse({ data: modelResponse.data.slice(1) }),
  )
  service.start(id)
  await service.waitForIdle()
  expect(state.error?.message).toContain('No free text models are available')
  expect(
    fetcher.mock.calls.filter(([url]) =>
      requestURL(url).endsWith('/chat/completions'),
    ),
  ).toHaveLength(0)
  expect(await assistant()).toHaveLength(0)
  await repository.setModel(models[1].id, id)
  service.start(id)
  await service.waitForIdle()
  expect((await assistant())[0]).toMatchObject({
    status: 'complete',
    modelId: models[1].id,
  })
})

it('uses the available free router from real catalog metadata with no optional fee fields', async () => {
  await database.conversations.update(id, { modelId: '' })
  fetcher.mockResolvedValueOnce(jsonResponse(publicCatalogSample))
  service.start(id)
  await service.waitForIdle()
  const requests = fetcher.mock.calls.filter(([url]) =>
    requestURL(url).endsWith('/chat/completions'),
  )
  expect(requests).toHaveLength(1)
  expect(requestBody(requests[0]?.[1]?.body)).toMatchObject({
    model: 'openrouter/free',
  })
  expect((await assistant())[0]).toMatchObject({
    status: 'complete',
    modelId: 'openrouter/free',
  })
  expect((await repository.load()).conversations[0]?.modelId).toBe(
    'openrouter/free',
  )
})
