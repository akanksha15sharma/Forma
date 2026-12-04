import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { maxMessageLength } from '@/features/chat/models'

type MessageComposerProps = {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  submitting: boolean
  blocked?: boolean
  stopping?: boolean
  statusMessage?: string
  saveStatus: string
  generating: boolean
  onStop: () => void
}

export function MessageComposer({
  value,
  onChange,
  onSend,
  submitting,
  blocked = false,
  stopping = false,
  statusMessage,
  saveStatus,
  generating,
  onStop,
}: MessageComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const tooLong = value.length > maxMessageLength
  const canSend = value.trim().length > 0 && !tooLong && !submitting && !blocked

  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return
    textarea.style.height = 'auto'
    textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`
  }, [value])

  return (
    <div className="composer-wrap">
      <form
        className="message-composer"
        onSubmit={(event) => {
          event.preventDefault()
          if (canSend) onSend()
        }}
      >
        <label htmlFor="message-input" className="sr-only">
          Your message
        </label>
        <textarea
          id="message-input"
          ref={textareaRef}
          rows={2}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="What’s on your mind?"
          aria-describedby="composer-hint composer-limit"
          aria-invalid={tooLong}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault()
              if (canSend) onSend()
            }
          }}
        />
        <div className="composer-toolbar">
          <span className="composer-context">
            {statusMessage ??
              (tooLong ? 'Shorten your message to send' : 'Enter to send')}
          </span>
          <div className="composer-actions">
            <span
              id="composer-limit"
              className={
                tooLong ? 'character-count over-limit' : 'character-count'
              }
              aria-live="polite"
            >
              {value.length > 10_000
                ? `${value.length.toLocaleString()} / ${maxMessageLength.toLocaleString()}`
                : ''}
            </span>
            {generating ? (
              <Button
                type="button"
                variant="outline"
                className="stop-button"
                onClick={onStop}
                disabled={stopping}
              >
                {stopping ? 'Stopping…' : 'Stop generation'}
              </Button>
            ) : (
              <Button type="submit" className="send-button" disabled={!canSend}>
                {submitting ? 'Saving…' : 'Send'}
              </Button>
            )}
          </div>
        </div>
      </form>
      <div className="composer-footnote" id="composer-hint">
        <span>{saveStatus}.</span>
        <span className="keyboard-hint">Shift + Enter for a new line</span>
      </div>
    </div>
  )
}
