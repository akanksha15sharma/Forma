import type {
  Conversation,
  GenerationOptions,
  Message,
  MessageStatus,
} from '@/features/chat/chat.types'
import {
  defaultModelId,
  maxMessageLength,
  isModelId,
} from '@/features/chat/models'
import {
  type ChatDatabase,
  chatDatabase,
  type ChatPreferences,
  type ConversationRecord,
  type MessageRecord,
} from '@/lib/db/database'

export class ChatOperationError extends Error {}

export const generationLeaseMs = 45_000

export const maxConversationTitleLength = 80
export const newChatDraftId = 'new'
export type ChatSnapshot = {
  conversations: Conversation[]
  drafts: Record<string, string>
  preferredModelId: string
  revision: number
}

export class ChatRepository {
  constructor(readonly database: ChatDatabase = chatDatabase) {}

  async load(): Promise<ChatSnapshot> {
    const db = this.database
    return db.transaction(
      'r',
      [
        db.conversations,
        db.messages,
        db.drafts,
        db.preferences,
        db.generations,
      ],
      async () => {
        const records = await db.conversations.toArray()
        const messages = await db.messages.toArray()
        const drafts = await db.drafts.toArray()
        const preferences = await db.preferences.get('chat')
        const grouped = new Map<string, typeof messages>()
        for (const message of messages) {
          const group = grouped.get(message.conversationId) ?? []
          group.push(message)
          grouped.set(message.conversationId, group)
        }
        const conversations = records
          .sort(
            (first, second) =>
              Number(second.pinned) - Number(first.pinned) ||
              (second.activityOrder ?? 0) - (first.activityOrder ?? 0) ||
              second.updatedAt - first.updatedAt ||
              second.createdAt - first.createdAt ||
              first.id.localeCompare(second.id),
          )
          .map((conversation) => ({
            id: conversation.id,
            title: conversation.title,
            modelId: conversation.modelId,
            pinned: conversation.pinned,
            createdAt: conversation.createdAt,
            updatedAt: conversation.updatedAt,
            messages: (grouped.get(conversation.id) ?? [])
              .sort((first, second) => first.position - second.position)
              .map((message) => ({
                id: message.id,
                content: message.content,
                createdAt: message.createdAt,
                role: message.role,
                status: message.status,
                ...(message.replyTo ? { replyTo: message.replyTo } : {}),
                ...(message.modelId ? { modelId: message.modelId } : {}),
                ...(message.error ? { error: message.error } : {}),
                ...(message.finishReason
                  ? { finishReason: message.finishReason }
                  : {}),
                ...(message.usage ? { usage: message.usage } : {}),
                ...(message.contextTruncated ? { contextTruncated: true } : {}),
              })),
          }))
        return {
          conversations,
          drafts: Object.fromEntries(
            drafts.map((draft) => [draft.id, draft.content]),
          ),
          preferredModelId: preferences?.preferredModelId ?? defaultModelId,
          revision: preferences?.revision ?? 0,
        }
      },
    )
  }

  private async write<T>(
    operation: (preferences: ChatPreferences) => Promise<T>,
  ): Promise<T> {
    const db = this.database
    return db.transaction(
      'rw',
      [
        db.conversations,
        db.messages,
        db.drafts,
        db.preferences,
        db.generations,
      ],
      async () => {
        const preferences = (await db.preferences.get('chat')) ?? {
          id: 'chat' as const,
          preferredModelId: defaultModelId,
          revision: 0,
        }
        const result = await operation(preferences)
        await db.preferences.put({
          ...preferences,
          revision: preferences.revision + 1,
        })
        return result
      },
    )
  }

  private makeConversation(
    modelId: string,
    activityOrder: number,
  ): ConversationRecord {
    const now = Date.now()
    return {
      id: crypto.randomUUID(),
      title: 'New chat',
      modelId,
      pinned: false,
      activityOrder,
      messageCount: 0,
      titleEdited: false,
      createdAt: now,
      updatedAt: now,
    }
  }

  async createConversation(): Promise<string> {
    return this.write(async (preferences) => {
      const conversation = this.makeConversation(
        preferences.preferredModelId,
        preferences.revision + 1,
      )
      await this.database.conversations.add(conversation)
      return conversation.id
    })
  }

  async appendMessage(
    content: string,
    conversationId?: string,
  ): Promise<string> {
    const trimmed = content.trim()
    if (!trimmed || content.length > maxMessageLength)
      throw new Error('Enter a message within the character limit.')
    return this.write(async (preferences) => {
      const conversation = conversationId
        ? await this.database.conversations.get(conversationId)
        : this.makeConversation(
            preferences.preferredModelId,
            preferences.revision + 1,
          )
      if (!conversation) throw new Error('This conversation no longer exists.')
      const lease = await this.database.generations.get(conversation.id)
      if (lease && lease.expiresAt > Date.now())
        throw new ChatOperationError(
          'A response is already running for this conversation. Wait for it to finish before sending.',
        )
      const now = Math.max(Date.now(), conversation.updatedAt + 1)
      await this.database.messages.add({
        id: crypto.randomUUID(),
        conversationId: conversation.id,
        content: trimmed,
        role: 'user',
        status: 'complete',
        position: conversation.messageCount,
        createdAt: now,
      })
      await this.database.conversations.put({
        ...conversation,
        title:
          conversation.messageCount === 0 && !conversation.titleEdited
            ? trimmed.replace(/\s+/g, ' ').slice(0, 64)
            : conversation.title,
        activityOrder: preferences.revision + 1,
        messageCount: conversation.messageCount + 1,
        updatedAt: now,
      })
      await this.database.drafts.delete(conversationId ?? newChatDraftId)
      return conversation.id
    })
  }

  async recoverInterruptedGenerations(): Promise<void> {
    await this.write(async () => {
      const messages = await this.database.messages
        .where('status')
        .equals('streaming')
        .toArray()
      for (const message of messages) {
        const lease = await this.database.generations.get(
          message.conversationId,
        )
        if (lease?.messageId === message.id && lease.expiresAt > Date.now())
          continue
        await this.database.messages.update(message.id, {
          status: 'interrupted',
          error: 'This response was interrupted. Retry when ready.',
        })
        if (lease?.messageId === message.id)
          await this.database.generations.delete(message.conversationId)
      }
    })
  }

  async beginGeneration(
    conversationId: string,
    modelId: string,
    ownerId: string,
    userMessageId?: string,
    options?: GenerationOptions,
  ) {
    return this.write(async (preferences) => {
      const conversation = await this.database.conversations.get(conversationId)
      if (!conversation)
        throw new ChatOperationError('This conversation no longer exists.')
      if (conversation.modelId !== modelId)
        throw new ChatOperationError(
          'The model changed while preparing the response. Try again.',
        )
      const lease = await this.database.generations.get(conversationId)
      if (lease && lease.expiresAt > Date.now())
        throw new ChatOperationError(
          'A response is already running for this conversation.',
        )
      if (lease)
        await this.database.messages.update(lease.messageId, {
          status: 'interrupted',
          error: 'This response was interrupted. Retry when ready.',
        })
      let messages = (
        await this.database.messages
          .where('conversationId')
          .equals(conversationId)
          .toArray()
      ).sort((first, second) => first.position - second.position)
      let user =
        options?.mode === 'edit'
          ? messages.find(
              (message) =>
                message.id === userMessageId && message.role === 'user',
            )
          : messages.filter((message) => message.role === 'user').at(-1)
      if (!user || (userMessageId && user.id !== userMessageId))
        throw new ChatOperationError('Only the latest message can be retried.')
      if (options?.mode === 'edit') {
        const content = options.content.trim()
        if (!content || options.content.length > maxMessageLength)
          throw new ChatOperationError(
            'Enter a message within the character limit.',
          )
        const editedPosition = user.position
        await this.database.messages.bulkDelete(
          messages
            .filter((message) => message.position > editedPosition)
            .map((message) => message.id),
        )
        await this.database.messages.update(user.id, { content })
        user = { ...user, content }
        const edited = user
        messages = messages
          .filter((message) => message.position <= edited.position)
          .map((message) => (message.id === edited.id ? edited : message))
        conversation.messageCount = user.position + 1
        if (user.position === 0 && !conversation.titleEdited) {
          conversation.title = content.replace(/\s+/g, ' ').slice(0, 64)
          await this.database.conversations.update(conversationId, {
            title: conversation.title,
          })
        }
      }
      if (
        options?.mode !== 'regenerate' &&
        messages
          .filter(
            (message) =>
              message.role === 'assistant' && message.replyTo === user.id,
          )
          .at(-1)?.status === 'complete'
      )
        throw new ChatOperationError('This message already has a response.')
      const message: MessageRecord = {
        id: crypto.randomUUID(),
        conversationId,
        position: conversation.messageCount,
        content: '',
        role: 'assistant',
        status: 'streaming',
        replyTo: user.id,
        modelId,
        generationId: ownerId,
        createdAt: Date.now(),
      }
      await this.database.messages.add(message)
      await this.database.generations.put({
        conversationId,
        messageId: message.id,
        ownerId,
        expiresAt: Date.now() + generationLeaseMs,
      })
      await this.database.conversations.update(conversationId, {
        messageCount: conversation.messageCount + 1,
        activityOrder: preferences.revision + 1,
        updatedAt: Date.now(),
      })
      return { messageId: message.id, userMessageId: user.id, messages }
    })
  }

  async checkpointGeneration(
    conversationId: string,
    messageId: string,
    ownerId: string,
    content: string,
  ): Promise<boolean> {
    return this.write(async () => {
      const lease = await this.database.generations.get(conversationId)
      const message = await this.database.messages.get(messageId)
      if (
        !lease ||
        lease.ownerId !== ownerId ||
        lease.messageId !== messageId ||
        !message ||
        message.status !== 'streaming'
      )
        return false
      await this.database.messages.update(messageId, { content })
      await this.database.generations.update(conversationId, {
        expiresAt: Date.now() + generationLeaseMs,
      })
      return true
    })
  }

  async finishGeneration(
    conversationId: string,
    messageId: string,
    ownerId: string,
    result: Pick<Message, 'content'> & {
      status: Exclude<MessageStatus, 'streaming'>
      error?: string
      finishReason?: string
      usage?: Message['usage']
      contextTruncated?: boolean
    },
  ): Promise<boolean> {
    return this.write(async () => {
      const lease = await this.database.generations.get(conversationId)
      const message = await this.database.messages.get(messageId)
      if (
        !lease ||
        lease.ownerId !== ownerId ||
        lease.messageId !== messageId ||
        !message ||
        message.status !== 'streaming'
      )
        return false
      await this.database.messages.update(messageId, result)
      await this.database.generations.delete(conversationId)
      return true
    })
  }

  async saveDraft(id: string, content: string): Promise<void> {
    await this.write(async () => {
      if (id !== newChatDraftId && !(await this.database.conversations.get(id)))
        return
      if (content)
        await this.database.drafts.put({ id, content, updatedAt: Date.now() })
      else await this.database.drafts.delete(id)
    })
  }

  async applyDefaultModel(
    modelId: string,
    conversationId?: string,
  ): Promise<string> {
    if (!isModelId(modelId))
      throw new ChatOperationError('Choose an available model.')
    return this.write(async (preferences) => {
      if (conversationId) {
        const conversation =
          await this.database.conversations.get(conversationId)
        if (!conversation)
          throw new ChatOperationError('This conversation no longer exists.')
        if (conversation.modelId) return conversation.modelId
        await this.database.conversations.update(conversationId, { modelId })
        if (!preferences.preferredModelId)
          preferences.preferredModelId = modelId
        return modelId
      }
      if (!preferences.preferredModelId) preferences.preferredModelId = modelId
      return preferences.preferredModelId
    })
  }

  async setModel(modelId: string, conversationId?: string): Promise<void> {
    if (!isModelId(modelId)) throw new Error('Choose an available model.')
    await this.write(async (preferences) => {
      if (conversationId) {
        const conversation =
          await this.database.conversations.get(conversationId)
        if (!conversation)
          throw new Error('This conversation no longer exists.')
        await this.database.conversations.update(conversationId, { modelId })
      }
      preferences.preferredModelId = modelId
    })
  }

  async renameConversation(id: string, title: string): Promise<void> {
    const trimmed = title.trim().replace(/\s+/g, ' ')
    if (!trimmed || trimmed.length > maxConversationTitleLength)
      throw new Error(
        `Use a title between 1 and ${maxConversationTitleLength} characters.`,
      )
    await this.write(async () => {
      if (
        !(await this.database.conversations.update(id, {
          title: trimmed,
          titleEdited: true,
        }))
      )
        throw new Error('This conversation no longer exists.')
    })
  }

  async togglePinned(id: string): Promise<void> {
    await this.write(async () => {
      const conversation = await this.database.conversations.get(id)
      if (!conversation) throw new Error('This conversation no longer exists.')
      await this.database.conversations.update(id, {
        pinned: !conversation.pinned,
      })
    })
  }

  async deleteConversation(id: string): Promise<void> {
    await this.write(async () => {
      await this.database.messages.where('conversationId').equals(id).delete()
      await this.database.drafts.delete(id)
      await this.database.generations.delete(id)
      await this.database.conversations.delete(id)
    })
  }
}

export const chatRepository = new ChatRepository()
