import { openRouterClient } from '@/lib/ai/openrouter'
import {
  generationService,
  useGenerationStore,
} from '@/features/chat/generation-store'
import { useEffect, useRef } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { NotFoundPage } from '@/app/not-found-page'
import { MessageComposer } from '@/features/chat/components/message-composer'
import { MessageList } from '@/features/chat/components/message-list'
import { WelcomeScreen } from '@/features/chat/components/welcome-screen'
import { useChatStore } from '@/features/chat/chat-store'

export function ChatPage() {
  const { conversationId } = useParams()
  const conversation = useChatStore((state) =>
    state.conversations.find((item) => item.id === conversationId),
  )
  const draft = useChatStore(
    (state) => state.drafts[conversationId ?? 'new'] ?? '',
  )
  const setDraft = useChatStore((state) => state.setDraft)
  const submitMessage = useChatStore((state) => state.submitMessage)
  const submitting = useChatStore((state) => state.submitting)
  const active = useGenerationStore((state) => state.active)
  const pendingWrites = useChatStore((state) => state.pendingWrites)
  const unsavedDrafts = useChatStore((state) => state.unsavedDrafts)
  const navigate = useNavigate()
  const location = useLocation()
  const activeLocation = useRef<string | null>(location.key)
  const pageRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    activeLocation.current = location.key
    return () => {
      activeLocation.current = null
    }
  }, [location.key])

  const hasRemoteStream =
    conversation?.messages.some((message) => message.status === 'streaming') &&
    active?.conversationId !== conversationId
  useEffect(() => {
    if (!hasRemoteStream) return
    const timer = setInterval(() => {
      void useChatStore.getState().refresh()
    }, 5000)
    return () => clearInterval(timer)
  }, [hasRemoteStream])

  if (conversationId && !conversation) return <NotFoundPage />

  async function send() {
    const locationKey = location.key
    if (active || hasRemoteStream) return
    const id = await submitMessage(draft, conversationId)
    if (id && id !== conversationId && activeLocation.current === locationKey)
      void navigate(`/chat/${id}`)
    if (id && openRouterClient.getSnapshot().status === 'connected')
      generationService.start(id)
  }

  const hasMessages = !!conversation?.messages.length
  return (
    <div
      className={hasMessages ? 'chat-page has-conversation' : 'chat-page'}
      ref={pageRef}
    >
      <div className="chat-scroll-area">
        {conversation && hasMessages ? (
          <MessageList key={conversation.id} conversation={conversation} />
        ) : (
          <WelcomeScreen
            onSelectPrompt={(prompt) => {
              setDraft(conversationId ?? 'new', prompt)
              pageRef.current?.querySelector('textarea')?.focus()
            }}
          />
        )}
      </div>
      <MessageComposer
        value={draft}
        onChange={(value) => setDraft(conversationId ?? 'new', value)}
        onSend={() => {
          void send()
        }}
        submitting={submitting}
        blocked={!!active || !!hasRemoteStream}
        stopping={active?.phase === 'stopping'}
        statusMessage={
          hasRemoteStream
            ? 'A response is running in another tab'
            : active?.phase === 'save-error'
              ? 'Retry saving the response above'
              : active && active.conversationId !== conversationId
                ? 'Finish the current response before sending'
                : undefined
        }
        generating={
          !!active &&
          active.conversationId === conversationId &&
          active.phase !== 'save-error'
        }
        onStop={() => generationService.stop()}
        saveStatus={
          pendingWrites
            ? 'Saving…'
            : unsavedDrafts
              ? 'Draft not saved'
              : 'Saved on this device'
        }
      />
    </div>
  )
}
