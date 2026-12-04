import { create } from 'zustand'
import {
  createGenerationService,
  type GenerationState,
} from '@/lib/ai/generation-service'
import { openRouterClient } from '@/lib/ai/openrouter'
import { chatRepository } from '@/lib/db/chat-repository'
import { useChatStore } from '@/features/chat/chat-store'

export const useGenerationStore = create<GenerationState>(() => ({
  active: null,
  error: null,
}))
export const generationService = createGenerationService(
  chatRepository,
  openRouterClient,
  (state) => useGenerationStore.setState(state),
  () => useChatStore.getState().refresh(),
)

useChatStore.subscribe((state, previous) => {
  for (const conversation of previous.conversations) {
    if (!state.conversations.some((item) => item.id === conversation.id))
      generationService.stop(conversation.id)
  }
})
