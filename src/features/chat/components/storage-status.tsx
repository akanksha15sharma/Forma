import { useChatStore } from '@/features/chat/chat-store'

export function StorageStatus() {
  const error = useChatStore((state) => state.storageError)
  const unsavedDrafts = useChatStore((state) => state.unsavedDrafts)
  const retryDrafts = useChatStore((state) => state.retryDrafts)
  const clearStorageError = useChatStore((state) => state.clearStorageError)
  if (!error) return null
  return (
    <div className="storage-error" role="alert">
      <span>{error}</span>
      {unsavedDrafts > 0 ? (
        <button
          type="button"
          onClick={() => {
            void retryDrafts()
          }}
        >
          Retry draft save
        </button>
      ) : (
        <button type="button" onClick={clearStorageError}>
          Dismiss
        </button>
      )}
    </div>
  )
}
