import { describe, expect, it } from 'vitest'
import { CompletionStreamParser } from '@/lib/ai/sse'
import { delta, done } from '@/test/fixtures/openrouter'

describe('completion stream parsing', () => {
  it('handles split CRLF frames, comments, and repeated finish frames', () => {
    let text = ''
    const parser = new CompletionStreamParser((value) => {
      text += value
    })
    const frames =
      ': keepalive\n\n' +
      delta('Hello ') +
      delta('world') +
      'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":4,"completion_tokens":2,"total_tokens":6}}\n\n' +
      done
    for (const character of frames.replaceAll('\n', '\r\n'))
      parser.feed(character)
    expect(text).toBe('Hello world')
    expect(parser.result()).toEqual({
      finishReason: 'stop',
      usage: { promptTokens: 4, completionTokens: 2, totalTokens: 6 },
    })
  })

  it('accepts multi-line data and an empty choices usage frame', () => {
    let text = ''
    const parser = new CompletionStreamParser((value) => {
      text += value
    })
    parser.feed(
      'data: {"choices":\ndata: [{"delta":{"content":"Hello"}}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":1,"completion_tokens":1,"total_tokens":2}}\n\ndata: [DONE]\n\n',
    )
    expect(text).toBe('Hello')
    expect(parser.result().usage?.totalTokens).toBe(2)
  })

  it('reports truncation instead of completing a partial response', () => {
    const parser = new CompletionStreamParser(() => undefined)
    parser.feed(delta('Partial'), true)
    expect(() => parser.result()).toThrow('interrupted')
  })

  it('rejects malformed frames and empty responses', () => {
    const parser = new CompletionStreamParser(() => undefined)
    expect(() => parser.feed('data: {broken}\n\n')).toThrow('unreadable')
    const empty = new CompletionStreamParser(() => undefined)
    empty.feed('data: [DONE]\n\n')
    expect(() => empty.result()).toThrow('no text')
  })

  it('sanitizes top-level and choice-level provider errors', () => {
    for (const payload of [
      { error: { code: 402, message: 'private details' } },
      {
        choices: [
          {
            error: { code: 402, message: 'private details' },
            finish_reason: 'error',
          },
        ],
      },
    ]) {
      const parser = new CompletionStreamParser(() => undefined)
      expect(() => parser.feed(`data: ${JSON.stringify(payload)}\n\n`)).toThrow(
        'credits',
      )
    }
  })
})
