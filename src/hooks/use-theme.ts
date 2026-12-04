import { useEffect, useSyncExternalStore } from 'react'
import { useUiStore } from '@/stores/ui-store'
import { applyTheme } from '@/lib/preferences'

function subscribeToSystemTheme(onChange: () => void) {
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

function getSystemDarkMode() {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function useTheme() {
  const theme = useUiStore((state) => state.theme)
  const setTheme = useUiStore((state) => state.setTheme)
  const systemDark = useSyncExternalStore(
    subscribeToSystemTheme,
    getSystemDarkMode,
    () => false,
  )
  const resolvedTheme =
    theme === 'system' ? (systemDark ? 'dark' : 'light') : theme

  useEffect(() => {
    applyTheme(resolvedTheme)
  }, [resolvedTheme])

  return { resolvedTheme, setTheme }
}
