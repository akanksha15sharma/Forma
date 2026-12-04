import { ConnectionSettings } from '@/features/connection/connection-settings'
import { Icon } from '@/components/ui/icon'
import { useUiStore } from '@/stores/ui-store'
import type { Theme } from '@/lib/preferences'

export function SettingsPage() {
  const theme = useUiStore((state) => state.theme)
  const setTheme = useUiStore((state) => state.setTheme)

  return (
    <section className="settings-page">
      <h1>Settings</h1>
      <p className="settings-intro">
        Manage your AI connection, appearance, and local chat history.
      </p>
      <div className="settings-card">
        <div className="settings-card-icon">
          <Icon name="sun" />
        </div>
        <div>
          <h2>Appearance</h2>
          <p>Choose your preferred color theme.</p>
        </div>
        <div className="settings-select">
          <select
            aria-label="Color theme"
            value={theme}
            onChange={(event) => setTheme(event.target.value as Theme)}
          >
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
          <Icon name="chevron" />
        </div>
      </div>
      <section className="settings-card connection-card">
        <ConnectionSettings />
      </section>
      <div className="settings-card">
        <div className="settings-card-icon">
          <Icon name="lock" />
        </div>
        <div>
          <h2>Conversation history</h2>
          <p>
            Conversations, messages, and drafts are saved in this browser on
            this device, including across reloads. They are not synced to an
            account. Clearing site data or browser storage removes them. Your
            theme preference is also saved locally.
          </p>
        </div>
      </div>
    </section>
  )
}
