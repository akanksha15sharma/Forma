import { useEffect, useId, useRef, useState } from 'react'
import { Icon } from '@/components/ui/icon'
import { useModels } from '@/features/connection/use-models'
import { useConnection } from '@/features/connection/use-connection'
import { useGenerationStore } from '@/features/chat/generation-store'
import { useChatStore } from '@/features/chat/chat-store'
import {
  findFreeModel,
  modelPriceLabel,
  modelTier,
} from '@/lib/ai/model-pricing'
import { openRouterClient } from '@/lib/ai/openrouter'
import { ModelPickerDialog } from '@/features/chat/components/model-picker-dialog'

type ModelSelectorProps = {
  value: string
  conversationId?: string
  onChange: (modelId: string) => Promise<boolean>
}

export function ModelSelector({
  value,
  conversationId,
  onChange,
}: ModelSelectorProps) {
  const connection = useConnection()
  const query = useModels()
  const active = useGenerationStore((state) => state.active)
  const applyDefaultModel = useChatStore((state) => state.applyDefaultModel)
  const models = query.data ?? []
  const selected = models.find((model) => model.id === value)
  const free = findFreeModel(models)
  const connected = connection.status === 'connected'
  const [open, setOpen] = useState(false)
  const dialogId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const defaultAttempt = useRef('')
  function close() {
    setOpen(false)
    triggerRef.current?.focus()
  }

  useEffect(() => {
    const unsubscribeConnection = openRouterClient.subscribe(() =>
      setOpen(false),
    )
    const unsubscribeGeneration = useGenerationStore.subscribe((state) => {
      if (state.active) setOpen(false)
    })
    return () => {
      unsubscribeConnection()
      unsubscribeGeneration()
    }
  }, [])

  useEffect(() => {
    if (value || !free || !connected || active) return
    const attempt = `${connection.epoch}:${conversationId ?? 'new'}:${free.id}`
    if (defaultAttempt.current === attempt) return
    defaultAttempt.current = attempt
    void applyDefaultModel(free.id, conversationId)
  }, [
    value,
    free,
    connected,
    active,
    connection.epoch,
    conversationId,
    applyDefaultModel,
  ])

  const label = !connected
    ? value || 'Connect to choose a model'
    : (selected?.name ??
      (query.isPending
        ? 'Loading models…'
        : value
          ? 'Model unavailable'
          : 'Choose a model'))
  const tier = selected ? modelTier(selected) : 'unknown'
  return (
    <div className="model-control" aria-busy={connected && query.isFetching}>
      <div className="model-trigger-row">
        <button
          ref={triggerRef}
          type="button"
          className="model-picker-trigger"
          aria-label="AI model"
          aria-describedby={
            connected && selected ? `${dialogId}-summary` : undefined
          }
          title={
            selected?.name ??
            (connected
              ? 'Choose an available text model'
              : 'Connect your key in Settings to load models')
          }
          aria-haspopup="dialog"
          aria-controls={open ? dialogId : undefined}
          aria-expanded={open}
          disabled={!connected || !models.length || !!active}
          onClick={() => setOpen(true)}
        >
          <Icon name="spark" />
          <span>{label}</span>
          {selected && (
            <span className={`model-price-badge ${tier}`}>
              {tier === 'free'
                ? 'Free'
                : tier === 'paid'
                  ? 'Paid'
                  : 'Price unknown'}
            </span>
          )}
          <Icon name="chevron" />
        </button>
        {connected && (
          <button
            type="button"
            className="model-refresh"
            onClick={() => {
              void query.refetch()
            }}
            disabled={query.isFetching || !!active}
            aria-label="Refresh models"
          >
            {query.isFetching ? 'Loading…' : 'Refresh'}
          </button>
        )}
      </div>
      {connected && selected && (
        <div className="model-selection-summary" id={`${dialogId}-summary`}>
          <span className="sr-only">
            {selected.name}.{' '}
            {tier === 'free'
              ? 'Free model.'
              : tier === 'paid'
                ? 'Paid model.'
                : 'Pricing unknown.'}{' '}
            Prices in USD.
          </span>
          <span>{modelPriceLabel(selected)}</span>
          {tier === 'paid' && (
            <span>
              OpenRouter credits required ·{' '}
              <a
                href="https://openrouter.ai/settings/credits"
                target="_blank"
                rel="noreferrer noopener"
              >
                Manage credits ↗
              </a>
            </span>
          )}
          {tier === 'unknown' && (
            <span>Check pricing on OpenRouter before sending.</span>
          )}
        </div>
      )}
      {connected && !value && query.isSuccess && models.length > 0 && !free && (
        <span className="model-error" role="status">
          No free text models are available for this key. Choose a model; paid
          models require credits.
        </span>
      )}
      {connected &&
        value &&
        query.isSuccess &&
        models.length > 0 &&
        !selected && (
          <span className="model-error" role="status">
            Your saved model is unavailable. Choose another model.
          </span>
        )}
      {connected && query.isError && (
        <span role="alert" className="model-error">
          Could not load models. Check your connection and refresh.
        </span>
      )}
      {connected && query.isSuccess && !models.length && (
        <span role="status" className="model-error">
          No text models are available for this key.
        </span>
      )}
      {open && connected && !active && (
        <ModelPickerDialog
          open
          dialogId={dialogId}
          models={models}
          value={value}
          onClose={close}
          onSelect={onChange}
        />
      )}
    </div>
  )
}
