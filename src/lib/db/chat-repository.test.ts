import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatDatabase } from '@/lib/db/database'
import { ChatRepository } from '@/lib/db/chat-repository'
import { models } from '@/test/fixtures/openrouter'
import { searchConversations } from '@/features/chat/selectors/search-conversations'

let database: ChatDatabase
let repository: ChatRepository
beforeEach(() => {
  database = new ChatDatabase(`forma-repository-test-${crypto.randomUUID()}`)
  repository = new ChatRepository(database)
})
afterEach(async () => {
  await database.delete()
})

describe('chat repository', () => {
  it('creates an empty chat and preserves a custom title when its first message is sent', async () => {
    const id = await repository.createConversation()
    await repository.renameConversation(id, '  Reading notes  ')
    await repository.appendMessage('The first message', id)
    const snapshot = await repository.load()
    expect(snapshot.conversations[0]).toMatchObject({
      title: 'Reading notes',
      messages: [{ content: 'The first message' }],
    })
  })

  it('orders pinned chats first and searches titles and persisted message content', async () => {
    const first = await repository.appendMessage('Research the architecture')
    await repository.renameConversation(first, 'Notes')
    await repository.appendMessage('Another conversation')
    await repository.togglePinned(first)
    const snapshot = await repository.load()
    expect(snapshot.conversations[0]?.id).toBe(first)
    expect(
      searchConversations(snapshot.conversations, 'ARCHITECTURE').map(
        (item) => item.id,
      ),
    ).toEqual([first])
    expect(searchConversations(snapshot.conversations, 'notes')).toHaveLength(1)
    expect(searchConversations(snapshot.conversations, 'missing')).toHaveLength(
      0,
    )
    expect(searchConversations(snapshot.conversations, ' ')).toHaveLength(2)
  })

  it('removes a conversation, its messages, and its draft in one transaction', async () => {
    const first = await repository.appendMessage('Remove this')
    const second = await repository.appendMessage('Keep this')
    await repository.saveDraft(first, 'Unsent')
    await repository.deleteConversation(first)
    await repository.saveDraft(first, 'Stale write after deletion')
    expect(await database.conversations.get(first)).toBeUndefined()
    expect(
      await database.messages.where('conversationId').equals(first).count(),
    ).toBe(0)
    expect(await database.drafts.get(first)).toBeUndefined()
    expect(
      (await repository.load()).conversations.map((item) => item.id),
    ).toEqual([second])
  })

  it('rolls back the message and conversation if clearing the draft fails', async () => {
    await repository.saveDraft('new', 'Keep this draft')
    const revision = (await repository.load()).revision
    vi.spyOn(database.drafts, 'delete').mockRejectedValueOnce(
      new Error('Draft write failed'),
    )
    await expect(repository.appendMessage('Keep this draft')).rejects.toThrow(
      'Draft write failed',
    )
    expect(await database.conversations.count()).toBe(0)
    expect(await database.messages.count()).toBe(0)
    expect((await database.drafts.get('new'))?.content).toBe('Keep this draft')
    expect((await repository.load()).revision).toBe(revision)
  })

  it('serializes concurrent appends through database transactions without losing messages', async () => {
    const id = await repository.createConversation()
    const otherDatabase = new ChatDatabase(database.name)
    try {
      const other = new ChatRepository(otherDatabase)
      await Promise.all([
        repository.appendMessage('First', id),
        other.appendMessage('Second', id),
      ])
      const snapshot = await repository.load()
      expect(
        snapshot.conversations[0]?.messages.map((message) => message.content),
      ).toEqual(['First', 'Second'])
      expect((await database.conversations.get(id))?.messageCount).toBe(2)
    } finally {
      otherDatabase.close()
    }
  })

  it('rejects empty and oversized titles without changing the stored title', async () => {
    const id = await repository.createConversation()
    await expect(repository.renameConversation(id, '  ')).rejects.toThrow(
      'Use a title',
    )
    await expect(
      repository.renameConversation(id, 'x'.repeat(81)),
    ).rejects.toThrow('Use a title')
    expect((await database.conversations.get(id))?.title).toBe('New chat')
  })
})

it('rejects new messages during a live response without clearing the draft', async () => {
  const id = await repository.appendMessage('Original question')
  await repository.saveDraft(id, 'Keep my next question')
  const modelId = models[0].id
  await repository.setModel(modelId, id)
  await repository.beginGeneration(id, modelId, 'another-tab')
  await expect(repository.appendMessage('Too soon', id)).rejects.toThrow(
    'already running',
  )
  expect((await repository.load()).drafts[id]).toBe('Keep my next question')
  expect(
    (await repository.load()).conversations[0]!.messages.filter(
      (message) => message.role === 'user',
    ),
  ).toHaveLength(1)
})

it.each([true, false])(
  'never overwrites a manual choice when default selection races with it: manual first = %s',
  async (manualFirst) => {
    const id = await repository.appendMessage('Keep my question')
    await repository.saveDraft(id, 'Keep my draft')
    const manual = () => repository.setModel(models[1].id, id)
    const automatic = () => repository.applyDefaultModel(models[0].id, id)
    await Promise.all(
      manualFirst ? [manual(), automatic()] : [automatic(), manual()],
    )
    const snapshot = await repository.load()
    expect(snapshot.conversations[0]?.modelId).toBe(models[1].id)
    expect(snapshot.preferredModelId).toBe(models[1].id)
    expect(snapshot.drafts[id]).toBe('Keep my draft')
    expect(snapshot.conversations[0]?.messages[0]?.content).toBe(
      'Keep my question',
    )
  },
)
