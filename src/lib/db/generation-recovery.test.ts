import Dexie from 'dexie'
import { expect, it } from 'vitest'
import { ChatDatabase } from '@/lib/db/database'
import { ChatRepository } from '@/lib/db/chat-repository'
import { models } from '@/test/fixtures/openrouter'

it('migrates existing messages without losing their content', async () => {
  const name = `forma-migration-${crypto.randomUUID()}`
  const legacy = new Dexie(name)
  legacy.version(1).stores({
    conversations: '&id, updatedAt',
    messages: '&id, conversationId, [conversationId+position]',
    drafts: '&id',
    preferences: '&id',
  })
  await legacy.table('messages').add({
    id: 'message',
    conversationId: 'chat',
    position: 0,
    content: 'Existing message',
    createdAt: 1,
  })
  legacy.close()
  const database = new ChatDatabase(name)
  try {
    expect(await database.messages.get('message')).toMatchObject({
      content: 'Existing message',
      role: 'user',
      status: 'complete',
    })
  } finally {
    await database.delete()
  }
})

it('keeps a live lease and recovers an expired response with its partial text', async () => {
  const database = new ChatDatabase(`forma-recovery-${crypto.randomUUID()}`)
  const repository = new ChatRepository(database)
  try {
    const id = await repository.appendMessage('Question')
    await repository.setModel(models[0].id, id)
    const { messageId } = await repository.beginGeneration(
      id,
      models[0].id,
      'owner',
    )
    await repository.checkpointGeneration(
      id,
      messageId,
      'owner',
      'Partial answer',
    )
    await repository.recoverInterruptedGenerations()
    expect((await database.messages.get(messageId))?.status).toBe('streaming')
    await database.generations.update(id, { expiresAt: Date.now() - 1 })
    await repository.recoverInterruptedGenerations()
    expect(
      (await repository.load()).conversations[0]?.messages.at(-1),
    ).toMatchObject({ status: 'interrupted', content: 'Partial answer' })
    expect(await database.generations.count()).toBe(0)
    expect(
      await repository.checkpointGeneration(
        id,
        messageId,
        'owner',
        'Late write',
      ),
    ).toBe(false)
  } finally {
    await database.delete()
  }
})
