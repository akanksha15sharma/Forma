import { create } from 'zustand'
import type { Conversation } from '@/features/chat/chat.types'
import {
  defaultModelId,
  maxMessageLength,
  isModelId,
} from '@/features/chat/models'
import {
  ChatOperationError,
  type ChatRepository,
  chatRepository,
  newChatDraftId,
  type ChatSnapshot,
} from '@/lib/db/chat-repository'

type ChatState = {
  conversations: Conversation[]
  drafts: Record<string, string>
  preferredModelId: string
  hydrationStatus: 'idle' | 'loading' | 'ready' | 'error'
  submitting: boolean
  pendingWrites: number
  unsavedDrafts: number
  storageError: string | null
  hydrate: () => Promise<boolean>
  refresh: () => Promise<void>
  retryDrafts: () => Promise<void>
  clearStorageError: () => void
  createConversation: () => Promise<string | null>
  setDraft: (conversationId: string, value: string) => void
  applyDefaultModel: (
    modelId: string,
    conversationId?: string,
  ) => Promise<boolean>
  setModel: (modelId: string, conversationId?: string) => Promise<boolean>
  submitMessage: (
    content: string,
    conversationId?: string,
  ) => Promise<string | null>
  renameConversation: (
    conversationId: string,
    title: string,
  ) => Promise<boolean>
  togglePinned: (conversationId: string) => Promise<boolean>
  deleteConversation: (conversationId: string) => Promise<boolean>
  flush: () => Promise<void>
}

type PendingDraft = { value: string; version: number }

function storageMessage(error: unknown) {
  if (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    error.name === 'QuotaExceededError'
  )
    return 'Device storage is full. Your change was not saved. Free some space and try again.'
  if (error instanceof ChatOperationError) return error.message
  return 'Your change could not be saved. Check browser storage permissions and try again.'
}

export function createChatStore(repository: ChatRepository = chatRepository) {
  let queue: Promise<unknown> = Promise.resolve()
  let hydration: Promise<boolean> | null = null
  let appliedRevision = -1
  let draftVersion = 0
  const pendingDrafts = new Map<string, PendingDraft>()

  return create<ChatState>((set, get) => {
    function applySnapshot(snapshot: ChatSnapshot) {
      if (snapshot.revision < appliedRevision) return
      appliedRevision = snapshot.revision
      const drafts = { ...snapshot.drafts }
      // A completed read must not replace input that is still being saved.
      for (const [id, pending] of pendingDrafts) drafts[id] = pending.value
      set({
        conversations: snapshot.conversations,
        drafts,
        preferredModelId: snapshot.preferredModelId,
        unsavedDrafts: pendingDrafts.size,
      })
    }

    function enqueue<T>(
      operation: () => Promise<T>,
      reload = true,
    ): Promise<T | null> {
      if (get().hydrationStatus !== 'ready') return Promise.resolve(null)
      set((state) => ({ pendingWrites: state.pendingWrites + 1 }))
      const task = queue.then(async () => {
        try {
          const result = await operation()
          if (reload) {
            try {
              applySnapshot(await repository.load())
            } catch {
              set({
                hydrationStatus: 'error',
                storageError:
                  'Your saved conversations could not be refreshed. Try opening them again.',
              })
            }
          }
          set({ unsavedDrafts: pendingDrafts.size })
          if (!pendingDrafts.size && get().hydrationStatus === 'ready')
            set({ storageError: null })
          return result
        } catch (error) {
          set({
            storageError: storageMessage(error),
            unsavedDrafts: pendingDrafts.size,
          })
          return null
        } finally {
          set((state) => ({ pendingWrites: state.pendingWrites - 1 }))
        }
      })
      queue = task
      return task
    }

    function savePendingDraft(id: string, pending: PendingDraft) {
      return enqueue(async () => {
        await repository.saveDraft(id, pending.value)
        if (pendingDrafts.get(id)?.version === pending.version)
          pendingDrafts.delete(id)
        return true
      }, false)
    }

    return {
      conversations: [],
      drafts: {},
      preferredModelId: defaultModelId,
      hydrationStatus: 'idle',
      submitting: false,
      pendingWrites: 0,
      unsavedDrafts: 0,
      storageError: null,
      hydrate: () => {
        if (get().hydrationStatus === 'ready') return Promise.resolve(true)
        if (hydration) return hydration
        appliedRevision = -1
        set({ hydrationStatus: 'loading', storageError: null })
        hydration = queue
          .then(async () => {
            await repository.recoverInterruptedGenerations()
            return repository.load()
          })
          .then((snapshot) => {
            applySnapshot(snapshot)
            set({ hydrationStatus: 'ready' })
            return true
          })
          .catch((error: unknown) => {
            set({
              hydrationStatus: 'error',
              storageError: storageMessage(error),
            })
            return false
          })
          .finally(() => {
            hydration = null
          })
        return hydration
      },
      refresh: async () => {
        if (get().hydrationStatus !== 'ready') return
        await enqueue(async () => {
          await repository.recoverInterruptedGenerations()
          return true
        })
      },
      retryDrafts: async () => {
        for (const [id, draft] of pendingDrafts)
          await savePendingDraft(id, draft)
      },
      clearStorageError: () => set({ storageError: null }),
      createConversation: () =>
        get().hydrationStatus === 'ready'
          ? enqueue(() => repository.createConversation())
          : Promise.resolve(null),
      setDraft: (id, value) => {
        if (get().hydrationStatus !== 'ready') return
        const pending = { value, version: ++draftVersion }
        pendingDrafts.set(id, pending)
        set((state) => ({
          drafts: { ...state.drafts, [id]: value },
          unsavedDrafts: pendingDrafts.size,
        }))
        void savePendingDraft(id, pending)
      },
      applyDefaultModel: async (modelId, conversationId) =>
        (await enqueue(async () => {
          await repository.applyDefaultModel(modelId, conversationId)
          return true
        })) ?? false,
      setModel: async (modelId, conversationId) => {
        if (get().hydrationStatus !== 'ready' || !isModelId(modelId))
          return false
        return (
          (await enqueue(async () => {
            await repository.setModel(modelId, conversationId)
            return true
          })) ?? false
        )
      },
      submitMessage: (content, conversationId) => {
        if (
          get().hydrationStatus !== 'ready' ||
          get().submitting ||
          !content.trim() ||
          content.length > maxMessageLength
        )
          return Promise.resolve(null)
        set({ submitting: true })
        const draftId = conversationId ?? newChatDraftId
        const pendingAtSubmit = pendingDrafts.get(draftId)
        const submission = enqueue(async () => {
          const id = await repository.appendMessage(content, conversationId)
          if (pendingDrafts.get(draftId) === pendingAtSubmit)
            pendingDrafts.delete(draftId)
          return id
        }).finally(() => set({ submitting: false }))
        queue = submission
        return submission
      },
      renameConversation: async (id, title) =>
        (await enqueue(async () => {
          await repository.renameConversation(id, title)
          return true
        })) ?? false,
      togglePinned: async (id) =>
        (await enqueue(async () => {
          await repository.togglePinned(id)
          return true
        })) ?? false,
      deleteConversation: async (id) =>
        (await enqueue(async () => {
          await repository.deleteConversation(id)
          pendingDrafts.delete(id)
          return true
        })) ?? false,
      flush: async () => {
        await queue
      },
    }
  })
}

export const useChatStore = createChatStore()
