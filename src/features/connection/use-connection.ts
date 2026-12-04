import { useSyncExternalStore } from 'react'
import { openRouterClient } from '@/lib/ai/openrouter'

export function useConnection() {
  return useSyncExternalStore(
    openRouterClient.subscribe,
    openRouterClient.getSnapshot,
    openRouterClient.getSnapshot,
  )
}
