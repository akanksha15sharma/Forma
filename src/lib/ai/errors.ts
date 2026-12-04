export type AIErrorKind =
  | 'auth'
  | 'credits'
  | 'forbidden'
  | 'rate-limit'
  | 'model'
  | 'timeout'
  | 'network'
  | 'provider'
  | 'protocol'
  | 'blocked'
  | 'aborted'
  | 'context'
  | 'storage'

export class AIError extends Error {
  constructor(
    readonly kind: AIErrorKind,
    message: string,
  ) {
    super(message)
    this.name = 'AIError'
  }
}

export function providerError(status: number): AIError {
  switch (status) {
    case 401:
      return new AIError(
        'auth',
        'The API key was not accepted. Connect a valid key in Settings.',
      )
    case 402:
      return new AIError(
        'credits',
        'Paid models require credits. Add credits or check your key spending limit. Choose a Free model to try another response; account restrictions may still apply.',
      )
    case 403:
      return new AIError(
        'forbidden',
        'This key is not permitted to use the selected model. Check your OpenRouter account settings.',
      )
    case 404:
      return new AIError(
        'model',
        'This model is unavailable. Refresh the model list and choose another model.',
      )
    case 429:
      return new AIError(
        'rate-limit',
        'OpenRouter is rate limiting requests. Wait a little, then retry.',
      )
    case 408:
    case 504:
      return new AIError(
        'timeout',
        'The provider timed out. Your partial response has been kept; retry when ready.',
      )
    case 400:
    case 413:
      return new AIError(
        'context',
        'The request was rejected. Choose another model or shorten the conversation.',
      )
    default:
      return new AIError(
        'provider',
        'The AI provider could not complete this response. Retry or choose another model.',
      )
  }
}

export function safeAIError(error: unknown): AIError {
  return error instanceof AIError
    ? error
    : new AIError(
        'network',
        'Could not reach OpenRouter. Check your connection and try again.',
      )
}
