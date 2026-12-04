import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createChatStore } from '@/features/chat/chat-store'
import { maxMessageLength } from '@/features/chat/models'
import { models } from '@/test/fixtures/openrouter'
import { ChatDatabase } from '@/lib/db/database'
import { ChatRepository } from '@/lib/db/chat-repository'

let database: ChatDatabase
let repository: ChatRepository
let store: ReturnType<typeof createChatStore>

beforeEach(async () => {
  database = new ChatDatabase(`forma-store-test-${crypto.randomUUID()}`)
  repository = new ChatRepository(database)
  store = createChatStore(repository)
  await store.getState().hydrate()
})
afterEach(async () => {
  await store.getState().flush()
  await database.delete()
})

describe('persistent conversation state', () => {
  it('rejects invalid submissions without creating records', async () => {
    expect(await store.getState().submitMessage(' ')).toBeNull()
    expect(
      await store.getState().submitMessage('x'.repeat(maxMessageLength + 1)),
    ).toBeNull()
    expect(
      await store.getState().submitMessage('A thought', 'missing'),
    ).toBeNull()
    expect(await database.messages.count()).toBe(0)
    expect(store.getState().conversations).toHaveLength(0)
  })

  it('restores messages, drafts, pins, titles, and model preferences in a fresh store', async () => {
    const id = await store.getState().submitMessage('First thought')
    if (!id) throw new Error('Expected conversation ID')
    await store.getState().renameConversation(id, 'Research notes')
    await store.getState().togglePinned(id)
    await store.getState().setModel(models[1].id, id)
    store.getState().setDraft(id, 'Unfinished thought')
    store.getState().setDraft('new', 'Another idea')
    await store.getState().flush()
    database.close()
    await database.open()
    const reloaded = createChatStore(new ChatRepository(database))
    await reloaded.getState().hydrate()
    expect(reloaded.getState().conversations[0]).toMatchObject({
      id,
      title: 'Research notes',
      pinned: true,
      modelId: models[1].id,
      messages: [{ content: 'First thought' }],
    })
    expect(reloaded.getState().drafts).toEqual({
      [id]: 'Unfinished thought',
      new: 'Another idea',
    })
    expect(reloaded.getState().preferredModelId).toBe(models[1].id)
  })

  it('does not overwrite a newer draft when an earlier send commits', async () => {
    const id = await store.getState().submitMessage('A first message')
    if (!id) throw new Error('Expected conversation ID')
    store.getState().setDraft(id, 'Send this')
    const sent = store.getState().submitMessage('Send this', id)
    store.getState().setDraft(id, 'Keep typing while saving')
    await sent
    await store.getState().flush()
    expect(store.getState().drafts[id]).toBe('Keep typing while saving')
    expect((await database.drafts.get(id))?.content).toBe(
      'Keep typing while saving',
    )
    expect(store.getState().conversations[0]?.messages).toHaveLength(2)
  })

  it('prevents duplicate submissions while a save is in flight', async () => {
    const first = store.getState().submitMessage('Only once')
    const second = store.getState().submitMessage('Only once')
    expect(await first).not.toBeNull()
    expect(await second).toBeNull()
    expect(await database.messages.count()).toBe(1)
  })

  it('retains the draft and previous history when a message write fails', async () => {
    store.getState().setDraft('new', 'Do not lose this')
    await store.getState().flush()
    vi.spyOn(repository, 'appendMessage').mockRejectedValueOnce(
      new DOMException('Storage is full', 'QuotaExceededError'),
    )
    expect(await store.getState().submitMessage('Do not lose this')).toBeNull()
    expect(store.getState().drafts.new).toBe('Do not lose this')
    expect(store.getState().storageError).toContain('storage is full')
    expect(await database.messages.count()).toBe(0)
  })

  it('retries the latest failed draft without losing its text', async () => {
    const save = vi
      .spyOn(repository, 'saveDraft')
      .mockRejectedValueOnce(new Error('Storage unavailable'))
    store.getState().setDraft('new', 'Still here')
    await store.getState().flush()
    expect(store.getState().unsavedDrafts).toBe(1)
    expect(store.getState().drafts.new).toBe('Still here')
    save.mockRestore()
    await store.getState().retryDrafts()
    expect((await database.drafts.get('new'))?.content).toBe('Still here')
    expect(store.getState().storageError).toBeNull()
  })

  it('reports hydration failures and allows a retry without clearing saved data', async () => {
    await repository.createConversation()
    const reloaded = createChatStore(repository)
    vi.spyOn(repository, 'load').mockRejectedValueOnce(
      new Error('Storage unavailable'),
    )
    expect(await reloaded.getState().hydrate()).toBe(false)
    expect(reloaded.getState().hydrationStatus).toBe('error')
    expect(await reloaded.getState().hydrate()).toBe(true)
    expect(reloaded.getState().conversations).toHaveLength(1)
  })

  it('does not report a committed write as failed when refreshing its snapshot fails', async () => {
    vi.spyOn(repository, 'load').mockRejectedValueOnce(new Error('Read failed'))
    const id = await store.getState().submitMessage('Already saved')
    expect(id).not.toBeNull()
    expect(await database.messages.count()).toBe(1)
    expect(store.getState().hydrationStatus).toBe('error')
    await store.getState().hydrate()
    expect(store.getState().conversations[0]?.id).toBe(id)
  })

  it('keeps the preference unchanged for an unknown model', async () => {
    const model = store.getState().preferredModelId
    expect(await store.getState().setModel('unknown')).toBe(false)
    expect(store.getState().preferredModelId).toBe(model)
  })
})
