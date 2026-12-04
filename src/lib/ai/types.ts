export type ModelPricing = {
  prompt: number | null
  completion: number | null
  request: number | null
  reasoning: number | null
}
export type AIModel = {
  id: string
  name: string
  contextLength: number
  maxCompletionTokens: number
  pricing?: ModelPricing
}
export type APIMessage = { role: 'user' | 'assistant'; content: string }
export type TokenUsage = {
  promptTokens: number
  completionTokens: number
  totalTokens: number
}
export type StreamResult = { finishReason: string; usage?: TokenUsage }
export type ConnectionSnapshot = {
  status: 'disconnected' | 'connecting' | 'connected'
  epoch: number
  error: string | null
}
