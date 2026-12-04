import {
  ChatOperationError,
  type ChatRepository,
} from '@/lib/db/chat-repository'
import type {
  GenerationOptions,
  Message,
  MessageStatus,
} from '@/features/chat/chat.types'
import type { OpenRouterClient } from '@/lib/ai/openrouter'
import { AIError, safeAIError, type AIErrorKind } from '@/lib/ai/errors'
import { buildContext } from '@/lib/ai/context'
import type { StreamResult } from '@/lib/ai/types'

type TerminalResult = {
  content: string
  status: Exclude<MessageStatus, 'streaming'>
  error?: string
  finishReason?: string
  usage?: Message['usage']
  contextTruncated?: boolean
}
export type ActiveGeneration = {
  conversationId: string
  messageId: string | null
  phase: 'preparing' | 'streaming' | 'stopping' | 'save-error'
  content: string
}
export type GenerationState = {
  active: ActiveGeneration | null
  error: { conversationId: string; message: string; kind?: AIErrorKind } | null
}

type Job = {
  conversationId: string
  messageId: string | null
  ownerId: string
  controller: AbortController
  content: string
  saveQueue: Promise<void>
  savingCheckpoint: boolean
  saveFailed: boolean
  lostLease: boolean
  lastSavedContent: string
  lastSavedAt: number
  interval?: ReturnType<typeof setInterval>
  paint?: ReturnType<typeof setTimeout>
  terminal?: TerminalResult
}

export function createGenerationService(
  repository: ChatRepository,
  client: OpenRouterClient,
  publish: (state: GenerationState) => void,
  refresh: () => Promise<void>,
) {
  let job: Job | null = null
  let task: Promise<void> = Promise.resolve()
  let saving = false
  function state(phase: ActiveGeneration['phase']) {
    if (job)
      publish({
        active: {
          conversationId: job.conversationId,
          messageId: job.messageId,
          phase,
          content: job.content,
        },
        error: null,
      })
  }
  function checkpoint(current: Job) {
    const messageId = current.messageId
    if (
      !messageId ||
      current.saveFailed ||
      current.lostLease ||
      current.savingCheckpoint
    )
      return
    current.savingCheckpoint = true
    const content = current.content
    current.lastSavedContent = content
    current.lastSavedAt = Date.now()
    current.saveQueue = current.saveQueue.then(async () => {
      try {
        const saved = await repository.checkpointGeneration(
          current.conversationId,
          messageId,
          current.ownerId,
          content,
        )
        if (!saved) {
          current.lostLease = true
          current.controller.abort()
        }
      } catch {
        current.saveFailed = true
        current.controller.abort()
      } finally {
        current.savingCheckpoint = false
      }
    })
  }
  function cleanTimers(current: Job) {
    clearInterval(current.interval)
    clearTimeout(current.paint)
  }
  async function persist(current: Job) {
    if (!current.messageId || !current.terminal) return true
    try {
      const saved = await repository.finishGeneration(
        current.conversationId,
        current.messageId,
        current.ownerId,
        current.terminal,
      )
      if (
        !saved &&
        (await repository.database.conversations.get(current.conversationId))
      ) {
        const lease = await repository.database.generations.get(
          current.conversationId,
        )
        const message = await repository.database.messages.get(
          current.messageId,
        )
        if (
          lease?.ownerId === current.ownerId &&
          message?.status === 'streaming'
        )
          return false
        current.lostLease = true
      }
      await refresh()
      return true
    } catch {
      return false
    }
  }
  async function run(
    current: Job,
    userMessageId?: string,
    options?: GenerationOptions,
  ) {
    let omittedMessages = 0
    let result: StreamResult | undefined
    let failure: AIError | undefined
    try {
      if (client.getSnapshot().status !== 'connected')
        throw new AIError(
          'auth',
          'Connect your OpenRouter key in Settings to receive a response.',
        )
      const snapshot = await repository.load().catch(() => {
        throw new AIError(
          'storage',
          'Your chat could not be opened. Check browser storage permissions and try again.',
        )
      })
      const conversation = snapshot.conversations.find(
        (item) => item.id === current.conversationId,
      )
      if (!conversation)
        throw new AIError('context', 'This conversation no longer exists.')
      if (!client.getModel(conversation.modelId))
        await client.listModels(current.controller.signal)
      let model = client.getModel(conversation.modelId)
      if (!conversation.modelId) {
        const free = client.getDefaultModel()
        if (!free)
          throw new AIError(
            'model',
            'No free text models are available for this key. Choose a model before sending a response. Paid models require OpenRouter credits.',
          )
        const selectedId = await repository
          .applyDefaultModel(free.id, conversation.id)
          .catch(() => {
            throw new AIError(
              'storage',
              'Your model selection could not be saved. Check browser storage permissions and try again.',
            )
          })
        model = client.getModel(selectedId)
      }
      if (!model)
        throw new AIError(
          'model',
          'The saved model is unavailable for this key. Choose another model and retry.',
        )
      current.controller.signal.throwIfAborted()
      const reserved = await repository
        .beginGeneration(
          conversation.id,
          model.id,
          current.ownerId,
          userMessageId,
          options,
        )
        .catch((error: unknown) => {
          if (error instanceof ChatOperationError) throw error
          throw new AIError(
            'storage',
            'Your change could not be saved. Check browser storage permissions and try again.',
          )
        })
      current.messageId = reserved.messageId
      await refresh()
      const context = buildContext(
        reserved.messages,
        reserved.userMessageId,
        model,
      )
      omittedMessages = context.omittedMessages
      state('streaming')
      current.interval = setInterval(() => {
        if (
          current.content !== current.lastSavedContent ||
          Date.now() - current.lastSavedAt > 10_000
        )
          checkpoint(current)
      }, 250)
      result = await client.stream({
        model: model.id,
        messages: context.messages,
        maxTokens: context.maxTokens,
        signal: current.controller.signal,
        onDelta: (delta) => {
          current.content += delta
          if (current.content.length > 1_048_576)
            throw new AIError(
              'protocol',
              'The response exceeded the local size limit. Your partial response has been kept.',
            )
          if (!current.paint)
            current.paint = setTimeout(() => {
              current.paint = undefined
              if (job === current)
                state(
                  current.controller.signal.aborted ? 'stopping' : 'streaming',
                )
            }, 32)
        },
      })
    } catch (error) {
      failure =
        current.controller.signal.aborted &&
        !(error instanceof AIError && error.kind !== 'aborted')
          ? new AIError('aborted', 'Generation stopped.')
          : error instanceof ChatOperationError
            ? new AIError('context', error.message)
            : safeAIError(error)
    } finally {
      cleanTimers(current)
      await current.saveQueue
      if (current.saveFailed)
        failure = new AIError(
          'provider',
          'The response could not be saved on this device. Retry saving it before starting another response.',
        )
      if (current.lostLease)
        failure = new AIError(
          'provider',
          'This response was interrupted or changed in another tab.',
        )
      current.terminal = {
        content: current.content,
        status: failure
          ? failure.kind === 'aborted'
            ? 'stopped'
            : 'error'
          : 'complete',
        ...(failure && failure.kind !== 'aborted'
          ? { error: failure.message }
          : {}),
        ...(result
          ? {
              finishReason: result.finishReason,
              ...(result.usage ? { usage: result.usage } : {}),
            }
          : {}),
        ...(omittedMessages ? { contextTruncated: true } : {}),
      }
      if (job === current) state('stopping')
      if (!(await persist(current))) {
        if (job === current) state('save-error')
      } else if (job === current) {
        job = null
        publish({
          active: null,
          error: current.lostLease
            ? {
                conversationId: current.conversationId,
                message:
                  'Another tab changed this response. The last saved text has been kept. You can start another response.',
              }
            : failure && !current.messageId && failure.kind !== 'aborted'
              ? {
                  conversationId: current.conversationId,
                  message: failure.message,
                  kind: failure.kind,
                }
              : null,
        })
      }
    }
  }
  return {
    start: (
      conversationId: string,
      userMessageId?: string,
      options?: GenerationOptions,
    ): boolean => {
      if (job) return false
      const current: Job = {
        conversationId,
        messageId: null,
        ownerId: crypto.randomUUID(),
        controller: new AbortController(),
        content: '',
        saveQueue: Promise.resolve(),
        savingCheckpoint: false,
        saveFailed: false,
        lostLease: false,
        lastSavedContent: '',
        lastSavedAt: Date.now(),
      }
      job = current
      state('preparing')
      task = run(current, userMessageId, options)
      return true
    },
    stop: (conversationId?: string) => {
      if (job && (!conversationId || job.conversationId === conversationId)) {
        job.controller.abort()
        if (!job.terminal) state('stopping')
      }
    },
    retrySave: () => {
      const current = job
      if (!current?.terminal || saving) return task
      saving = true
      task = (async () => {
        try {
          const saved = await persist(current)
          if (job !== current) return
          if (saved) {
            job = null
            publish({ active: null, error: null })
          } else state('save-error')
        } finally {
          saving = false
        }
      })()
      return task
    },
    waitForIdle: async () => {
      await task
    },
    isActive: (conversationId: string) =>
      job?.conversationId === conversationId,
  }
}
