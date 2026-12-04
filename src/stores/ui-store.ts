import { create } from 'zustand'
import { readTheme, saveTheme, type Theme } from '@/lib/preferences'

type UiState = {
  sidebarCollapsed: boolean
  mobileSidebarOpen: boolean
  theme: Theme
  toggleSidebar: () => void
  openMobileSidebar: () => void
  closeMobileSidebar: () => void
  setTheme: (theme: Theme) => void
}

export const useUiStore = create<UiState>((set) => ({
  sidebarCollapsed: false,
  mobileSidebarOpen: false,
  theme: readTheme(),
  toggleSidebar: () =>
    set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  openMobileSidebar: () => set({ mobileSidebarOpen: true }),
  closeMobileSidebar: () => set({ mobileSidebarOpen: false }),
  setTheme: (theme) => {
    saveTheme(theme)
    set({ theme })
  },
}))
