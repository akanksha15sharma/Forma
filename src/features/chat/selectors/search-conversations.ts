import type { Conversation } from '@/features/chat/chat.types'

export function searchConversations(
  conversations: Conversation[],
  search: string,
) {
  const query = search.normalize('NFKC').trim().toLocaleLowerCase()
  if (!query) return conversations
  return conversations.filter((conversation) =>
    `${conversation.title} ${conversation.messages.map((message) => message.content).join(' ')}`
      .normalize('NFKC')
      .toLocaleLowerCase()
      .includes(query),
  )
}
