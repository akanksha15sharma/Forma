import { ChatStorageGate } from '@/features/chat/components/chat-storage-gate'
import { Route, Routes } from 'react-router'
import { AppLayout } from '@/components/layout/app-layout'
import { ChatPage } from '@/features/chat/pages/chat-page'
import { SettingsPage } from '@/features/settings/pages/settings-page'
import { NotFoundPage } from '@/app/not-found-page'

export function AppRoutes() {
  return (
    <ChatStorageGate>
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<ChatPage />} />
          <Route path="chat/:conversationId" element={<ChatPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </ChatStorageGate>
  )
}
