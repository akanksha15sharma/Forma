import type { TokenUsage } from '@/lib/ai/types'

export type MessageStatus =
  'complete' | 'streaming' | 'stopped' | 'error' | 'interrupted'

export type Message = {
  id: string
  content: string
  role: 'user' | 'assistant'
  status: MessageStatus
  replyTo?: string
  modelId?: string
  error?: string
  finishReason?: string
  usage?: TokenUsage
  contextTruncated?: boolean
  createdAt: number
}

export type Conversation = {
  id: string
  title: string
  modelId: string
  pinned: boolean
  messages: Message[]
  createdAt: number
  updatedAt: number
}

export type GenerationOptions =
  { mode: 'retry' | 'regenerate' } | { mode: 'edit'; content: string }
