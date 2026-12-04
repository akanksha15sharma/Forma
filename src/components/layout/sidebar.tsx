import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'
import { BrandMark } from '@/components/brand'
import { Icon } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { ConversationHistory } from '@/features/chat/components/conversation-history'
import { useChatStore } from '@/features/chat/chat-store'
import { useUiStore } from '@/stores/ui-store'

export function Sidebar({
  collapsed = false,
  mobile = false,
  activeId,
}: {
  collapsed?: boolean
  mobile?: boolean
  activeId?: string
}) {
  const navigate = useNavigate()
  const location = useLocation()
  const activeLocation = useRef<string | null>(location.key)
  useEffect(() => {
    activeLocation.current = location.key
    return () => {
      activeLocation.current = null
    }
  }, [location.key])
  const toggleSidebar = useUiStore((state) => state.toggleSidebar)
  const closeMobileSidebar = useUiStore((state) => state.closeMobileSidebar)
  const createConversation = useChatStore((state) => state.createConversation)
  const [creating, setCreating] = useState(false)

  async function startChat() {
    if (creating) return
    setCreating(true)
    const locationKey = location.key
    const id = await createConversation()
    setCreating(false)
    if (id && activeLocation.current === locationKey) {
      closeMobileSidebar()
      void navigate(`/chat/${id}`)
    }
  }

  return (
    <div
      className={collapsed ? 'sidebar-content is-collapsed' : 'sidebar-content'}
    >
      <div className="sidebar-brand-row">
        <Link
          to="/"
          aria-label="Forma home"
          className="brand"
          onClick={closeMobileSidebar}
        >
          <BrandMark />
          <span>
            forma<span className="brand-period">.</span>
          </span>
        </Link>
        <button
          type="button"
          className="icon-button sidebar-toggle"
          onClick={mobile ? closeMobileSidebar : toggleSidebar}
          aria-label={mobile ? 'Close sidebar' : 'Collapse sidebar'}
          title={mobile ? 'Close sidebar' : 'Collapse sidebar'}
        >
          <Icon name={mobile ? 'close' : 'panel'} />
        </button>
      </div>
      {collapsed && (
        <button
          type="button"
          className="icon-button expand-sidebar"
          onClick={toggleSidebar}
          aria-label="Expand sidebar"
          title="Expand sidebar"
        >
          <Icon name="panel" />
        </button>
      )}
      <Button
        variant="outline"
        className="new-chat-button"
        aria-label="New chat"
        title={collapsed ? 'New chat' : undefined}
        disabled={creating}
        onClick={() => {
          void startChat()
        }}
      >
        <Icon name="plus" />
        <span>{creating ? 'Creating…' : 'New chat'}</span>
      </Button>
      <ConversationHistory
        collapsed={collapsed}
        onNavigate={closeMobileSidebar}
        activeId={activeId}
      />
      <div className="sidebar-bottom">
        <NavLink
          to="/settings"
          className={({ isActive }) =>
            isActive ? 'settings-link active' : 'settings-link'
          }
          aria-label="Settings"
          onClick={closeMobileSidebar}
          title={collapsed ? 'Settings' : undefined}
        >
          <Icon name="settings" />
          <span>Settings</span>
        </NavLink>
        {!collapsed && (
          <p className="sidebar-storage">
            <Icon name="lock" /> Chats saved on this device
          </p>
        )}
      </div>
    </div>
  )
}
