import { useGenerationStore } from '@/features/chat/generation-store'
import { useEffect, type PropsWithChildren } from 'react'
import { BrandMark } from '@/components/brand'
import { Button } from '@/components/ui/button'
import { useChatStore } from '@/features/chat/chat-store'

export function ChatStorageGate({ children }: PropsWithChildren) {
  const status = useChatStore((state) => state.hydrationStatus)
  const error = useChatStore((state) => state.storageError)
  const hydrate = useChatStore((state) => state.hydrate)
  const refresh = useChatStore((state) => state.refresh)

  useEffect(() => {
    void hydrate()
    const onFocus = () => {
      void refresh()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const state = useChatStore.getState()
      if (
        state.pendingWrites ||
        state.unsavedDrafts ||
        useGenerationStore.getState().active
      ) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [hydrate, refresh])

  if (status === 'idle' || status === 'loading')
    return (
      <main className="storage-gate" role="status">
        <div className="loading-mark" aria-hidden="true">
          <BrandMark />
        </div>
        <h1>Opening your workspace</h1>
        <p>Loading your conversations…</p>
      </main>
    )
  if (status === 'error')
    return (
      <main className="storage-gate" role="alert">
        <h1>Your conversations could not be opened</h1>
        <p>{error}</p>
        <p>
          Check that browser storage is enabled, then try again. Your stored
          data has not been cleared.
        </p>
        <Button
          onClick={() => {
            void hydrate()
          }}
        >
          Try again
        </Button>
      </main>
    )
  return children
}
