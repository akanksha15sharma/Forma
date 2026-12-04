import { AIError, providerError } from '@/lib/ai/errors'
import type { StreamResult, TokenUsage } from '@/lib/ai/types'

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export class CompletionStreamParser {
  private buffer = ''
  private data: string[] = []
  private dataLength = 0
  private textReceived = false
  done = false
  finishReason = 'stop'
  usage?: TokenUsage

  constructor(private readonly onDelta: (text: string) => void) {}

  feed(text: string, final = false) {
    if (this.done) return
    this.buffer += text
    if (this.buffer.length > 1_048_576)
      throw new AIError(
        'protocol',
        'The provider sent an oversized stream event.',
      )
    while (true) {
      const index = this.buffer.search(/[\r\n]/)
      if (index < 0) break
      if (
        this.buffer[index] === '\r' &&
        index === this.buffer.length - 1 &&
        !final
      )
        break
      const line = this.buffer.slice(0, index)
      const length =
        this.buffer[index] === '\r' && this.buffer[index + 1] === '\n' ? 2 : 1
      this.buffer = this.buffer.slice(index + length)
      this.line(line)
      if (this.done) return
    }
    if (final) {
      if (this.buffer) this.line(this.buffer)
      this.buffer = ''
      this.dispatch()
    }
  }

  private line(line: string) {
    if (!line) {
      this.dispatch()
      return
    }
    if (!line.startsWith('data:')) return
    const value = line.slice(5).replace(/^ /, '')
    this.dataLength += value.length
    if (this.dataLength > 1_048_576)
      throw new AIError(
        'protocol',
        'The provider sent an oversized stream event.',
      )
    this.data.push(value)
  }

  private dispatch() {
    if (!this.data.length) return
    const payload = this.data.join('\n')
    this.data = []
    this.dataLength = 0
    if (payload.trim() === '[DONE]') {
      this.done = true
      return
    }
    let event: unknown
    try {
      event = JSON.parse(payload)
    } catch {
      throw new AIError(
        'protocol',
        'The response stream was unreadable. Your partial response has been kept.',
      )
    }
    if (!record(event))
      throw new AIError('protocol', 'The response stream was unreadable.')
    if (event.error)
      throw providerError(
        record(event.error) && typeof event.error.code === 'number'
          ? event.error.code
          : 502,
      )
    if (record(event.usage)) {
      const {
        prompt_tokens: prompt,
        completion_tokens: completion,
        total_tokens: total,
      } = event.usage
      if (
        [prompt, completion, total].every(
          (value) =>
            typeof value === 'number' && Number.isFinite(value) && value >= 0,
        )
      )
        this.usage = {
          promptTokens: prompt as number,
          completionTokens: completion as number,
          totalTokens: total as number,
        }
    }
    if (!Array.isArray(event.choices) || !event.choices.length) return
    const choice: unknown = event.choices[0]
    if (!record(choice))
      throw new AIError('protocol', 'The response stream was unreadable.')
    if (choice.error || choice.finish_reason === 'error')
      throw providerError(
        record(choice.error) && typeof choice.error.code === 'number'
          ? choice.error.code
          : 502,
      )
    if (choice.finish_reason === 'content_filter')
      throw new AIError(
        'blocked',
        'The provider could not return this response under its content policy.',
      )
    if (typeof choice.finish_reason === 'string')
      this.finishReason = choice.finish_reason
    if (
      record(choice.delta) &&
      typeof choice.delta.content === 'string' &&
      choice.delta.content
    ) {
      this.textReceived = true
      this.onDelta(choice.delta.content)
    }
  }

  result(): StreamResult {
    if (!this.done)
      throw new AIError(
        'network',
        'The response stream was interrupted. Your partial response has been kept.',
      )
    if (!this.textReceived)
      throw new AIError(
        'provider',
        'The model returned no text. Choose another model or retry.',
      )
    return {
      finishReason: this.finishReason,
      ...(this.usage ? { usage: this.usage } : {}),
    }
  }
}
