import { useEffect, useId, useRef, useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router'
import { Icon } from '@/components/ui/icon'
import { useChatStore } from '@/features/chat/chat-store'
import { searchConversations } from '@/features/chat/selectors/search-conversations'
import { maxConversationTitleLength } from '@/lib/db/chat-repository'

export function ConversationHistory({
  collapsed,
  onNavigate,
  activeId,
}: {
  collapsed: boolean
  onNavigate: () => void
  activeId?: string
}) {
  const conversations = useChatStore((state) => state.conversations)
  const deleteConversation = useChatStore((state) => state.deleteConversation)
  const renameConversation = useChatStore((state) => state.renameConversation)
  const togglePinned = useChatStore((state) => state.togglePinned)
  const [search, setSearch] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const navigate = useNavigate()
  const location = useLocation()
  const activeLocation = useRef<string | null>(location.key)
  useEffect(() => {
    activeLocation.current = location.key
    return () => {
      activeLocation.current = null
    }
  }, [location.key])
  const renameInputId = useId()
  const previousAction = useRef<{
    id: string
    action: 'rename' | 'delete'
  } | null>(null)
  useEffect(() => {
    const previous = previousAction.current
    if (previous && !editingId && !deletingId)
      document
        .getElementById(`${renameInputId}-${previous.action}-${previous.id}`)
        ?.focus()
    previousAction.current = editingId
      ? { id: editingId, action: 'rename' }
      : deletingId
        ? { id: deletingId, action: 'delete' }
        : null
  }, [editingId, deletingId, renameInputId])

  const matching = searchConversations(conversations, search)

  async function remove(id: string) {
    if (busyId) return
    setBusyId(id)
    const locationKey = location.key
    const removed = await deleteConversation(id)
    setBusyId(null)
    if (removed) {
      setDeletingId(null)
      if (activeId === id && activeLocation.current === locationKey)
        void navigate('/')
      onNavigate()
    }
  }

  async function rename(id: string) {
    if (
      busyId ||
      !title.trim() ||
      title.trim().length > maxConversationTitleLength
    )
      return
    setBusyId(id)
    const saved = await renameConversation(id, title)
    setBusyId(null)
    if (saved) setEditingId(null)
  }

  async function pin(id: string) {
    if (busyId) return
    setBusyId(id)
    await togglePinned(id)
    setBusyId(null)
  }

  if (collapsed)
    return (
      <div className="collapsed-history">
        <Icon name="message" />
        <span className="sr-only">
          Expand the sidebar to view conversations
        </span>
      </div>
    )

  return (
    <div className="conversation-history">
      <label className="history-search">
        <Icon name="search" />
        <input
          aria-label="Search conversations"
          placeholder="Search conversations"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      <div className="history-heading">
        <h2>Conversations</h2>
        <span>{conversations.length}</span>
      </div>
      <nav
        aria-label="Conversation history"
        aria-busy={!!busyId}
        className="history-list"
      >
        {matching.map((conversation) => (
          <div className="history-item" key={conversation.id}>
            {editingId === conversation.id ? (
              <form
                className="rename-form"
                onSubmit={(event) => {
                  event.preventDefault()
                  void rename(conversation.id)
                }}
              >
                <label
                  className="sr-only"
                  htmlFor={`${renameInputId}-${conversation.id}`}
                >
                  Conversation title
                </label>
                <input
                  id={`${renameInputId}-${conversation.id}`}
                  autoFocus
                  aria-label="Conversation title"
                  disabled={!!busyId}
                  value={title}
                  maxLength={maxConversationTitleLength}
                  onChange={(event) => setTitle(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape' && !busyId) setEditingId(null)
                  }}
                />
                <button
                  type="submit"
                  aria-label="Save title"
                  disabled={!!busyId || !title.trim()}
                >
                  <Icon name="check" />
                </button>
                <button
                  type="button"
                  aria-label="Cancel rename"
                  disabled={!!busyId}
                  onClick={() => setEditingId(null)}
                >
                  <Icon name="close" />
                </button>
              </form>
            ) : (
              <>
                <NavLink
                  to={`/chat/${conversation.id}`}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    isActive ? 'history-link active' : 'history-link'
                  }
                >
                  <Icon name={conversation.pinned ? 'pin' : 'message'} />
                  <span>{conversation.title}</span>
                </NavLink>
                {deletingId === conversation.id ? (
                  <div
                    className="delete-confirmation"
                    role="group"
                    aria-label={`Confirm deletion: ${conversation.title}`}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape' && !busyId) setDeletingId(null)
                    }}
                  >
                    <p>
                      Delete this chat and its messages? This cannot be undone.
                    </p>
                    <div>
                      <button
                        type="button"
                        autoFocus
                        disabled={!!busyId}
                        onClick={() => setDeletingId(null)}
                      >
                        Cancel deletion
                      </button>
                      <button
                        type="button"
                        className="destructive-action"
                        disabled={!!busyId}
                        onClick={() => {
                          void remove(conversation.id)
                        }}
                      >
                        {busyId === conversation.id
                          ? 'Deleting…'
                          : 'Delete chat'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="conversation-actions">
                    <button
                      type="button"
                      aria-label={`${conversation.pinned ? 'Unpin' : 'Pin'} conversation: ${conversation.title}`}
                      aria-pressed={conversation.pinned}
                      disabled={!!busyId}
                      onClick={() => {
                        void pin(conversation.id)
                      }}
                    >
                      <Icon name="pin" />
                    </button>
                    <button
                      type="button"
                      id={`${renameInputId}-rename-${conversation.id}`}
                      aria-label={`Rename conversation: ${conversation.title}`}
                      disabled={!!busyId}
                      onClick={() => {
                        setDeletingId(null)
                        setEditingId(conversation.id)
                        setTitle(conversation.title)
                      }}
                    >
                      <Icon name="write" />
                    </button>
                    <button
                      type="button"
                      id={`${renameInputId}-delete-${conversation.id}`}
                      aria-label={`Delete conversation: ${conversation.title}`}
                      disabled={!!busyId}
                      onClick={() => {
                        setDeletingId(conversation.id)
                      }}
                    >
                      <Icon name="trash" />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        ))}
      </nav>
      {!matching.length && (
        <div className="history-empty">
          <Icon name={search ? 'search' : 'message'} />
          <p>{search ? 'No conversations found' : 'No conversations yet'}</p>
          <span>
            {search
              ? 'Search titles or message text.'
              : 'Start a new chat to save a conversation.'}
          </span>
        </div>
      )}
    </div>
  )
}
