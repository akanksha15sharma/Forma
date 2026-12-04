import { GenerationStatus } from '@/features/chat/components/generation-status'
import { useEffect, useRef } from 'react'
import { Outlet, useLocation, useMatch } from 'react-router'
import { StorageStatus } from '@/features/chat/components/storage-status'
import { Sidebar } from '@/components/layout/sidebar'
import { Icon } from '@/components/ui/icon'
import { ModelSelector } from '@/features/chat/components/model-selector'
import { useChatStore } from '@/features/chat/chat-store'
import { useTheme } from '@/hooks/use-theme'
import { useUiStore } from '@/stores/ui-store'

export function AppLayout() {
  const sidebarCollapsed = useUiStore((state) => state.sidebarCollapsed)
  const mobileSidebarOpen = useUiStore((state) => state.mobileSidebarOpen)
  const openMobileSidebar = useUiStore((state) => state.openMobileSidebar)
  const closeMobileSidebar = useUiStore((state) => state.closeMobileSidebar)
  const { resolvedTheme, setTheme } = useTheme()
  const location = useLocation()
  const mainRef = useRef<HTMLElement>(null)
  const settings = !!useMatch('/settings')
  const dialogRef = useRef<HTMLDialogElement>(null)
  const activeId = useMatch('/chat/:conversationId')?.params.conversationId
  const conversation = useChatStore((state) =>
    state.conversations.find((item) => item.id === activeId),
  )
  const preferredModelId = useChatStore((state) => state.preferredModelId)
  const setModel = useChatStore((state) => state.setModel)

  useEffect(() => {
    if (document.activeElement?.tagName !== 'TEXTAREA') mainRef.current?.focus()
  }, [location.pathname])

  useEffect(() => {
    document.title = `${settings ? 'Settings' : (conversation?.title ?? 'Your AI workspace')} · Forma`
  }, [settings, conversation?.title])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (mobileSidebarOpen && !dialog.open) dialog.showModal()
    if (!mobileSidebarOpen && dialog.open) dialog.close()
  }, [mobileSidebarOpen])

  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)')
    const onChange = () => {
      if (media.matches) closeMobileSidebar()
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [closeMobileSidebar])

  return (
    <div
      className={sidebarCollapsed ? 'app-shell sidebar-collapsed' : 'app-shell'}
    >
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <aside className="desktop-sidebar" aria-label="Workspace sidebar">
        <Sidebar collapsed={sidebarCollapsed} activeId={activeId} />
      </aside>
      <dialog
        ref={dialogRef}
        className="mobile-sidebar"
        id="mobile-navigation"
        aria-label="Navigation"
        onCancel={closeMobileSidebar}
        onClose={closeMobileSidebar}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeMobileSidebar()
        }}
      >
        <Sidebar mobile activeId={activeId} />
      </dialog>
      <div className="workspace-main">
        <header className="workspace-header">
          <div className="header-leading">
            <button
              type="button"
              className="icon-button mobile-menu-button"
              aria-label="Open sidebar"
              aria-expanded={mobileSidebarOpen}
              aria-controls="mobile-navigation"
              onClick={openMobileSidebar}
            >
              <Icon name="panel" />
            </button>
            {settings ? (
              <span className="header-page-title">Settings</span>
            ) : (
              <ModelSelector
                key={activeId ?? 'new'}
                conversationId={activeId}
                value={conversation?.modelId ?? preferredModelId}
                onChange={(modelId) => setModel(modelId, activeId)}
              />
            )}
          </div>
          <div className="header-actions">
            <button
              type="button"
              className="icon-button theme-toggle"
              aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} theme`}
              title={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} theme`}
              onClick={() =>
                setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
              }
            >
              <Icon name={resolvedTheme === 'dark' ? 'sun' : 'moon'} />
            </button>
          </div>
        </header>
        <StorageStatus />
        <GenerationStatus currentConversationId={activeId} />
        <main
          ref={mainRef}
          id="main-content"
          tabIndex={-1}
          className="main-content"
        >
          <Outlet />
        </main>
      </div>
    </div>
  )
}
