import { describe, expect, it } from 'vitest'
import { buildContext } from '@/lib/ai/context'
import type { Message } from '@/features/chat/chat.types'

const model = {
  id: 'test/model',
  name: 'Test',
  contextLength: 4096,
  maxCompletionTokens: 1024,
}
function user(id: string, content: string): Message {
  return { id, content, role: 'user', status: 'complete', createdAt: 1 }
}

describe('generation context', () => {
  it('includes completed turns and excludes failed, stopped, and current attempts', () => {
    const messages: Message[] = [
      user('first', 'Question one'),
      {
        id: 'failed',
        role: 'assistant',
        status: 'error',
        replyTo: 'first',
        content: 'Failed partial',
        createdAt: 2,
      },
      {
        id: 'answer',
        role: 'assistant',
        status: 'complete',
        replyTo: 'first',
        content: 'Answer one',
        createdAt: 3,
      },
      user('second', 'Question two'),
      {
        id: 'partial',
        role: 'assistant',
        status: 'stopped',
        replyTo: 'second',
        content: 'Do not resend this',
        createdAt: 4,
      },
    ]
    expect(buildContext(messages, 'second', model).messages).toEqual([
      { role: 'user', content: 'Question one' },
      { role: 'assistant', content: 'Answer one' },
      { role: 'user', content: 'Question two' },
    ])
  })
  it('retains the latest question and omits whole older turns when the budget is reached', () => {
    const result = buildContext(
      [user('old', 'x'.repeat(4000)), user('new', 'Keep this')],
      'new',
      model,
    )
    expect(result.messages).toEqual([{ role: 'user', content: 'Keep this' }])
    expect(result.omittedMessages).toBe(1)
    expect(() =>
      buildContext([user('large', 'x'.repeat(4000))], 'large', model),
    ).toThrow('too long')
  })
})
