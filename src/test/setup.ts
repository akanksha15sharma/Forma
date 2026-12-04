import 'fake-indexeddb/auto'
import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'
import { useChatStore } from '@/features/chat/chat-store'
import { useUiStore } from '@/stores/ui-store'
import { chatDatabase } from '@/lib/db/database'
import {
  generationService,
  useGenerationStore,
} from '@/features/chat/generation-store'
import { openRouterClient } from '@/lib/ai/openrouter'

beforeEach(async () => {
  await chatDatabase.transaction(
    'rw',
    [
      chatDatabase.conversations,
      chatDatabase.messages,
      chatDatabase.drafts,
      chatDatabase.preferences,
      chatDatabase.generations,
    ],
    async () => {
      await chatDatabase.conversations.clear()
      await chatDatabase.messages.clear()
      await chatDatabase.drafts.clear()
      await chatDatabase.preferences.clear()
      await chatDatabase.generations.clear()
    },
  )
  await useChatStore.getState().hydrate()
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
  Element.prototype.scrollIntoView = vi.fn()
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
})

afterEach(async () => {
  cleanup()
  openRouterClient.disconnect()
  generationService.stop()
  await generationService.waitForIdle()
  if (useGenerationStore.getState().active?.phase === 'save-error')
    await generationService.retrySave()
  useGenerationStore.setState({ active: null, error: null })
  vi.unstubAllGlobals()
  await useChatStore.getState().flush()
  useChatStore.setState(useChatStore.getInitialState(), true)
  useUiStore.setState(useUiStore.getInitialState(), true)
  localStorage.clear()
  document.documentElement.classList.remove('dark')
  document.documentElement.style.colorScheme = ''
})
