import type { Message } from '@/features/chat/chat.types'
import type { AIModel, APIMessage } from '@/lib/ai/types'
import { AIError } from '@/lib/ai/errors'

export function buildContext(
  messages: Message[],
  userMessageId: string,
  model: AIModel,
) {
  const index = messages.findIndex(
    (message) => message.id === userMessageId && message.role === 'user',
  )
  const current = messages[index]
  if (!current)
    throw new AIError('context', 'The message to answer no longer exists.')
  const maxTokens = Math.min(
    2048,
    model.maxCompletionTokens,
    Math.floor(model.contextLength / 4),
  )
  let remaining = model.contextLength - maxTokens - 256
  const cost = (content: string) =>
    new TextEncoder().encode(content).length + 16
  if (cost(current.content) > remaining)
    throw new AIError(
      'context',
      'This message is too long for the selected model. Shorten it or choose a model with a larger context.',
    )
  const result: APIMessage[] = [{ role: 'user', content: current.content }]
  remaining -= cost(current.content)
  let omittedMessages = 0
  const users = messages
    .slice(0, index)
    .filter((message) => message.role === 'user')
  for (let position = users.length - 1; position >= 0; position--) {
    const user = users[position]
    if (!user) continue
    const assistant = messages
      .slice(0, index)
      .filter(
        (message) =>
          message.role === 'assistant' &&
          message.replyTo === user.id &&
          message.status === 'complete',
      )
      .at(-1)
    const needed =
      cost(user.content) + (assistant ? cost(assistant.content) : 0)
    if (needed > remaining) {
      omittedMessages = position + 1
      break
    }
    const turn: APIMessage[] = [{ role: 'user', content: user.content }]
    if (assistant) turn.push({ role: 'assistant', content: assistant.content })
    result.unshift(...turn)
    remaining -= needed
  }
  return { messages: result, maxTokens, omittedMessages }
}
