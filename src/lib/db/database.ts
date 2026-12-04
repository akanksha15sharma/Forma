import Dexie, { type Table } from 'dexie'
import type { Conversation, Message } from '@/features/chat/chat.types'

export type ConversationRecord = Omit<Conversation, 'messages'> & {
  activityOrder: number
  messageCount: number
  titleEdited: boolean
}
export type MessageRecord = Message & {
  conversationId: string
  position: number
  generationId?: string
}
export type DraftRecord = { id: string; content: string; updatedAt: number }
export type ChatPreferences = {
  id: 'chat'
  preferredModelId: string
  revision: number
}

export type GenerationLease = {
  conversationId: string
  messageId: string
  ownerId: string
  expiresAt: number
}

export class ChatDatabase extends Dexie {
  conversations!: Table<ConversationRecord, string>
  messages!: Table<MessageRecord, string>
  drafts!: Table<DraftRecord, string>
  preferences!: Table<ChatPreferences, string>
  generations!: Table<GenerationLease, string>

  constructor(name = 'forma-chat') {
    super(name)
    this.version(1).stores({
      conversations: '&id, updatedAt',
      messages: '&id, conversationId, [conversationId+position]',
      drafts: '&id',
      preferences: '&id',
    })
    this.version(2)
      .stores({
        messages: '&id, conversationId, [conversationId+position], status',
        generations: '&conversationId, expiresAt',
      })
      .upgrade(async (transaction) => {
        await transaction
          .table<MessageRecord>('messages')
          .toCollection()
          .modify((message) => {
            message.role ??= 'user'
            message.status ??= 'complete'
          })
      })
  }
}

export const chatDatabase = new ChatDatabase()
