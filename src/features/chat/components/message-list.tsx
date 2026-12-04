import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { BrandMark } from '@/components/brand'
import type { Conversation } from '@/features/chat/chat.types'
import {
  generationService,
  useGenerationStore,
} from '@/features/chat/generation-store'
import { useConnection } from '@/features/connection/use-connection'
import { CopyButton } from '@/features/chat/components/copy-button'
import { MarkdownMessage } from '@/features/chat/components/markdown-message'
import { useStreamScroll } from '@/features/chat/use-stream-scroll'
import { maxMessageLength } from '@/features/chat/models'

export function MessageList({ conversation }: { conversation: Conversation }) {
  const active = useGenerationStore((state) => state.active)
  const connection = useConnection()
  const [editing, setEditing] = useState<{
    id: string
    content: string
    submitted?: boolean
  } | null>(null)
  const latestUser = conversation.messages
    .filter((message) => message.role === 'user')
    .at(-1)
  const latestAssistant = conversation.messages
    .filter(
      (message) =>
        message.role === 'assistant' && message.replyTo === latestUser?.id,
    )
    .at(-1)
  const canRetry =
    latestUser &&
    latestAssistant?.status !== 'complete' &&
    latestAssistant?.status !== 'streaming'
  const visibleContent =
    active?.conversationId === conversation.id ? active.content : ''

  const { threadRef, bottomRef, showJump, scrollToLatest } = useStreamScroll(
    visibleContent,
    conversation.messages.length,
    latestUser?.id,
  )
  const busy =
    !!active ||
    conversation.messages.some((message) => message.status === 'streaming')
  const connected = connection.status === 'connected'
  const visibleEditingId =
    editing &&
    conversation.messages.some(
      (message) =>
        message.id === editing.id &&
        (!editing.submitted || message.content !== editing.content.trim()),
    )
      ? editing.id
      : null
  const previousEditor = useRef<string | null>(null)
  useEffect(() => {
    if (previousEditor.current && !visibleEditingId) {
      document
        .getElementById(
          active ? 'message-input' : `edit-action-${previousEditor.current}`,
        )
        ?.focus()
    }
    previousEditor.current = visibleEditingId
  }, [visibleEditingId, active])

  return (
    <section
      className="conversation-thread"
      aria-label="Conversation"
      ref={threadRef}
    >
      <h1 className="sr-only">{conversation.title}</h1>
      {conversation.messages.map((message) => {
        const generating = active?.messageId === message.id
        const content = generating ? active.content : message.content
        const isEditing =
          editing?.id === message.id &&
          (!editing.submitted || message.content !== editing.content.trim())
        return (
          <article
            className={
              message.role === 'user' ? 'user-message' : 'assistant-message'
            }
            key={message.id}
            aria-label={
              message.role === 'user' ? 'Your message' : 'AI response'
            }
          >
            <div className="message-label">
              {message.role === 'user' ? (
                'You'
              ) : (
                <>
                  <BrandMark className="size-5" />
                  Forma
                  <span className="response-model" title={message.modelId}>
                    {message.modelId}
                  </span>
                </>
              )}
            </div>
            {isEditing && editing ? (
              <form
                className="message-editor"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (
                    !connected ||
                    busy ||
                    !editing.content.trim() ||
                    editing.content.length > maxMessageLength
                  )
                    return
                  if (
                    generationService.start(conversation.id, message.id, {
                      mode: 'edit',
                      content: editing.content,
                    })
                  ) {
                    setEditing({ ...editing, submitted: true })
                    scrollToLatest()
                  }
                }}
              >
                <label htmlFor={`edit-${message.id}`}>Edit message</label>
                <textarea
                  id={`edit-${message.id}`}
                  autoFocus
                  disabled={busy}
                  aria-invalid={editing.content.length > maxMessageLength}
                  value={editing.content}
                  onChange={(event) =>
                    setEditing({ id: message.id, content: event.target.value })
                  }
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') setEditing(null)
                  }}
                  aria-describedby={`edit-hint-${message.id}${editing.content.length > maxMessageLength ? ` edit-error-${message.id}` : ''}`}
                />
                <p id={`edit-hint-${message.id}`}>
                  Saving replaces this message and removes all later messages
                  and replies.
                </p>
                {editing.content.length > maxMessageLength && (
                  <p id={`edit-error-${message.id}`} role="alert">
                    Use {maxMessageLength.toLocaleString()} characters or fewer.
                  </p>
                )}
                <div className="message-actions">
                  <button
                    type="button"
                    className="message-action"
                    onClick={() => setEditing(null)}
                  >
                    Cancel edit
                  </button>
                  <button
                    type="submit"
                    className="message-action primary-action"
                    disabled={
                      busy ||
                      !connected ||
                      !editing.content.trim() ||
                      editing.content.length > maxMessageLength
                    }
                  >
                    Save and resend
                  </button>
                </div>
              </form>
            ) : message.role === 'assistant' && content ? (
              <MarkdownMessage content={content} />
            ) : (
              <p>
                {content ||
                  (message.status === 'streaming'
                    ? 'Thinking…'
                    : 'No text was returned.')}
              </p>
            )}
            <div className="message-actions">
              <CopyButton text={content} label="Copy message" />
              {message.role === 'user' && !isEditing && (
                <button
                  type="button"
                  className="message-action"
                  id={`edit-action-${message.id}`}
                  disabled={busy || !connected}
                  title={
                    !connected
                      ? 'Connect OpenRouter in Settings to edit and resend'
                      : 'Edit and resend this message'
                  }
                  onClick={() =>
                    setEditing({ id: message.id, content: message.content })
                  }
                >
                  Edit message
                </button>
              )}
              {message.id === latestAssistant?.id &&
                message.status === 'complete' && (
                  <button
                    type="button"
                    className="message-action"
                    disabled={busy || !connected}
                    onClick={() => {
                      scrollToLatest()
                      generationService.start(
                        conversation.id,
                        message.replyTo,
                        { mode: 'regenerate' },
                      )
                    }}
                  >
                    Regenerate response
                  </button>
                )}
            </div>
            {message.role === 'assistant' && (
              <div
                className="response-status"
                role={message.status === 'error' ? 'alert' : undefined}
              >
                {message.status === 'streaming' ? (
                  <span role="status">
                    {generating
                      ? active.phase === 'save-error'
                        ? 'Response not saved. Retry saving it above.'
                        : active.phase === 'stopping'
                          ? 'Finishing response…'
                          : 'Generating…'
                      : 'A response is running in another tab. This chat will update automatically.'}
                  </span>
                ) : message.status !== 'complete' ? (
                  <span>
                    {message.status === 'stopped'
                      ? 'Generation stopped. Partial text kept.'
                      : (message.error ?? 'This response was interrupted.')}
                  </span>
                ) : message.finishReason === 'length' ? (
                  <span>Response reached the output limit.</span>
                ) : null}
                {message.contextTruncated && (
                  <span>
                    Older messages were left out to fit the model’s context.
                  </span>
                )}
              </div>
            )}
          </article>
        )
      })}
      {active?.conversationId === conversation.id &&
        active.phase === 'preparing' && (
          <p className="response-status" role="status">
            Preparing your response…
          </p>
        )}
      {canRetry && (
        <button
          type="button"
          className="retry-response"
          disabled={busy || !connected}
          onClick={() =>
            generationService.start(conversation.id, latestUser.id)
          }
        >
          {latestAssistant ? 'Retry response' : 'Generate response'}
        </button>
      )}
      {connection.status !== 'connected' && (
        <div className="connection-notice" role="status">
          <BrandMark className="size-7" />
          <div>
            <h2>Connect your AI account.</h2>
            <p>
              Your messages are saved on this device.{' '}
              <Link to="/settings">Visit Settings</Link> to connect your
              OpenRouter key and receive AI responses.
            </p>
          </div>
        </div>
      )}
      {showJump && (
        <button
          type="button"
          className="jump-to-latest"
          onClick={scrollToLatest}
        >
          Jump to latest ↓
        </button>
      )}
      <div ref={bottomRef} />
    </section>
  )
}
