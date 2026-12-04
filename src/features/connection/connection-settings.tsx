import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { openRouterClient } from '@/lib/ai/openrouter'
import { useConnection } from '@/features/connection/use-connection'

export function ConnectionSettings() {
  const connection = useConnection()
  const [key, setKey] = useState('')

  async function connect() {
    const candidate = key
    setKey('')
    try {
      await openRouterClient.connect(candidate)
    } catch {
      // Connection errors are published by the client.
    }
  }

  return (
    <div className="connection-settings">
      <div className="connection-settings-heading">
        <h2>OpenRouter connection</h2>
        <span
          className="connection-badge"
          data-connected={connection.status === 'connected'}
          role="status"
        >
          {connection.status === 'connected'
            ? 'Connected'
            : connection.status === 'connecting'
              ? 'Connecting…'
              : 'Not connected'}
        </span>
      </div>
      <p>
        Use your own OpenRouter key. Your key determines model access; paid
        models use your OpenRouter credits. Your messages are sent to OpenRouter
        and the selected model provider when you send, retry, or regenerate.
      </p>
      {connection.status === 'connected' ? (
        <Button
          variant="outline"
          onClick={() => {
            openRouterClient.disconnect()
            setKey('')
          }}
        >
          Disconnect OpenRouter
        </Button>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void connect()
          }}
        >
          <label htmlFor="openrouter-key">OpenRouter API key</label>
          <input
            id="openrouter-key"
            type="password"
            value={key}
            onChange={(event) => setKey(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="none"
            disabled={connection.status === 'connecting'}
            placeholder="Paste your OpenRouter key"
            aria-describedby={
              connection.error ? 'key-privacy key-error' : 'key-privacy'
            }
            aria-invalid={!!connection.error}
          />
          <Button
            type="submit"
            disabled={!key.trim() || connection.status === 'connecting'}
          >
            {connection.status === 'connecting'
              ? 'Connecting…'
              : 'Connect OpenRouter'}
          </Button>
        </form>
      )}
      {connection.status === 'connecting' && (
        <button
          type="button"
          className="text-action"
          onClick={() => openRouterClient.disconnect()}
        >
          Cancel connection
        </button>
      )}
      {connection.error && (
        <p id="key-error" role="alert" className="connection-error">
          {connection.error}
        </p>
      )}
      <p id="key-privacy" className="connection-privacy">
        Your key stays in memory for this page session. It is never saved to
        browser storage, included in chat history, or displayed after
        connection. Reloading requires reconnection.
      </p>
      <a
        href="https://openrouter.ai/settings/keys"
        target="_blank"
        rel="noreferrer noopener"
        className="text-action"
      >
        Manage your OpenRouter keys
      </a>
    </div>
  )
}
