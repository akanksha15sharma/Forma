import { useState } from 'react'
import { Link } from 'react-router'
import {
  generationService,
  useGenerationStore,
} from '@/features/chat/generation-store'

export function GenerationStatus({
  currentConversationId,
}: {
  currentConversationId?: string
}) {
  const [saving, setSaving] = useState(false)
  const active = useGenerationStore((state) => state.active)
  const error = useGenerationStore((state) => state.error)
  if (active?.phase === 'save-error')
    return (
      <div className="storage-error" role="alert">
        <span>
          The response could not be saved. Keep this tab open and retry saving.
        </span>
        {active.conversationId !== currentConversationId && (
          <Link to={`/chat/${active.conversationId}`}>View response</Link>
        )}
        <button
          type="button"
          disabled={saving}
          onClick={() => {
            setSaving(true)
            void generationService.retrySave().finally(() => setSaving(false))
          }}
        >
          {saving ? 'Saving response…' : 'Retry saving response'}
        </button>
      </div>
    )
  if (active && active.conversationId !== currentConversationId)
    return (
      <div className="generation-banner">
        <Link to={`/chat/${active.conversationId}`}>
          A response is running in another conversation
        </Link>
        <button
          type="button"
          disabled={active.phase === 'stopping'}
          onClick={() => generationService.stop()}
        >
          {active.phase === 'stopping' ? 'Stopping…' : 'Stop generation'}
        </button>
      </div>
    )
  if (error && error.conversationId === currentConversationId)
    return (
      <div className="storage-error" role="alert">
        <span>{error.message}</span>
        {error.kind &&
          ['auth', 'credits', 'forbidden', 'model'].includes(error.kind) && (
            <Link to="/settings">Connection settings</Link>
          )}
      </div>
    )
  return null
}
