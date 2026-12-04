export type Theme = 'light' | 'dark' | 'system'

export function readTheme(): Theme {
  try {
    const value = localStorage.getItem('forma.theme')
    if (value === 'light' || value === 'dark') return value
  } catch {
    return 'system'
  }
  return 'system'
}

export function saveTheme(theme: Theme) {
  try {
    localStorage.setItem('forma.theme', theme)
  } catch {
    // Theme switching still works when browser storage is unavailable.
  }
}

export function applyTheme(theme: Theme) {
  const dark =
    theme === 'dark' ||
    (theme === 'system' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', dark ? '#19191f' : '#fcfcfe')
}
