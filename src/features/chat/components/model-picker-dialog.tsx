import { useEffect, useId, useRef, useState } from 'react'
import { Icon } from '@/components/ui/icon'
import type { AIModel } from '@/lib/ai/types'
import {
  modelPriceLabel,
  modelTier,
  type ModelTier,
} from '@/lib/ai/model-pricing'

type Props = {
  open: boolean
  dialogId: string
  models: AIModel[]
  value: string
  onClose: () => void
  onSelect: (id: string) => Promise<boolean>
}
type Filter = 'all' | Exclude<ModelTier, 'unknown'>

export function ModelPickerDialog({
  open,
  dialogId,
  models,
  value,
  onClose,
  onSelect,
}: Props) {
  const id = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(
      0,
      models.findIndex((model) => model.id === value),
    ),
  )
  const [saving, setSaving] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const query = search.trim().toLocaleLowerCase()
  const filtered = models.filter(
    (model) =>
      (filter === 'all' || modelTier(model) === filter) &&
      `${model.name} ${model.id}`.toLocaleLowerCase().includes(query),
  )
  const active = filtered[Math.min(activeIndex, filtered.length - 1)]
  const optionId = (modelId: string) =>
    `${id}-option-${encodeURIComponent(modelId)}`
  const activeId = active ? optionId(active.id) : undefined

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.showModal()
      inputRef.current?.focus()
    }
    if (!open && dialog.open) dialog.close()
  }, [open])

  useEffect(() => {
    if (open && activeId)
      document
        .getElementById(activeId)
        ?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }, [open, activeId])

  function dismiss() {
    dialogRef.current?.close()
    onClose()
  }

  async function select(modelId: string) {
    if (saving) return
    if (modelId === value) {
      dismiss()
      return
    }
    setSaving(modelId)
    setError(null)
    try {
      if (await onSelect(modelId)) dismiss()
      else setError('The model selection could not be saved. Try again.')
    } catch {
      setError('The model selection could not be saved. Try again.')
    } finally {
      setSaving(null)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      id={dialogId}
      className="model-picker-dialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-pricing-note`}
      onCancel={(event) => {
        event.preventDefault()
        dismiss()
      }}
      onClose={onClose}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          dismiss()
        }
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss()
      }}
    >
      <div className="model-picker-heading">
        <div>
          <h2 id={`${id}-title`}>Choose a model</h2>
          <p>Find a text model available to your account.</p>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Close model picker"
          onClick={dismiss}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="model-picker-search">
        <Icon name="search" />
        <input
          ref={inputRef}
          autoFocus
          aria-label="Search models"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={`${id}-results`}
          aria-activedescendant={activeId}
          aria-describedby={`${id}-keyboard`}
          placeholder="Search by model or provider…"
          value={search}
          autoComplete="off"
          spellCheck={false}
          disabled={!!saving}
          onChange={(event) => {
            setSearch(event.target.value)
            setActiveIndex(0)
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || saving) return
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              if (filtered.length)
                setActiveIndex(
                  (index) =>
                    (Math.min(index, filtered.length - 1) +
                      (event.key === 'ArrowDown' ? 1 : -1) +
                      filtered.length) %
                    filtered.length,
                )
            }
            if (event.key === 'Enter') {
              event.preventDefault()
              if (active) void select(active.id)
            }
          }}
        />
        {search && (
          <button
            type="button"
            className="icon-button"
            aria-label="Clear model search"
            disabled={!!saving}
            onClick={() => {
              setSearch('')
              setActiveIndex(0)
              inputRef.current?.focus()
            }}
          >
            <Icon name="close" />
          </button>
        )}
      </div>
      <div
        className="model-price-filters"
        role="group"
        aria-label="Filter models by price"
      >
        {(['all', 'free', 'paid'] as const).map((tier) => (
          <button
            key={tier}
            type="button"
            aria-pressed={filter === tier}
            disabled={!!saving}
            onClick={() => {
              setFilter(tier)
              setActiveIndex(0)
              inputRef.current?.focus()
            }}
          >
            {tier === 'all' ? 'All' : tier === 'free' ? 'Free' : 'Paid'}{' '}
            <span aria-hidden="true">
              {tier === 'all'
                ? models.length
                : models.filter((model) => modelTier(model) === tier).length}
            </span>
          </button>
        ))}
        <span className="model-result-count" role="status">
          {filtered.length} {filtered.length === 1 ? 'model' : 'models'}
        </span>
      </div>
      <div
        className="model-picker-results"
        id={`${id}-results`}
        role="listbox"
        aria-label="Available models"
        aria-busy={!!saving}
      >
        {filtered.map((model, index) => {
          const tier = modelTier(model)
          return (
            <div
              key={model.id}
              id={optionId(model.id)}
              role="option"
              aria-selected={model.id === value}
              aria-disabled={!!saving}
              data-active={active?.id === model.id}
              className="model-picker-option"
              onMouseEnter={() => {
                if (!saving) setActiveIndex(index)
              }}
              onClick={() => {
                void select(model.id)
              }}
            >
              <div className="model-option-title">
                <span>{model.name}</span>
                <span className={`model-price-badge ${tier}`}>
                  {tier === 'free'
                    ? 'Free'
                    : tier === 'paid'
                      ? 'Paid'
                      : 'Price unknown'}
                </span>
                {model.id === value && <Icon name="check" />}
              </div>
              <span className="model-option-id">{model.id}</span>
              <span className="model-option-price">
                {modelPriceLabel(model)}
              </span>
              {saving === model.id && (
                <span role="status">Saving selection…</span>
              )}
            </div>
          )
        })}
      </div>
      {!filtered.length && (
        <div className="model-picker-empty">
          <p>No models match your search and filter.</p>
          <span>Try a different name, clear the search, or choose All.</span>
        </div>
      )}
      {error && (
        <p className="model-picker-error" role="alert">
          {error}
        </p>
      )}
      <div className="model-picker-footer">
        <p id={`${id}-pricing-note`}>
          Listed rates are in USD. Paid models require OpenRouter credits. Free
          models still have account and rate limits. Final costs can vary by
          provider.
        </p>
        <div>
          <span id={`${id}-keyboard`}>
            ↑ ↓ to browse · Enter to select · Esc to close
          </span>
          <a
            href="https://openrouter.ai/settings/credits"
            target="_blank"
            rel="noreferrer noopener"
          >
            Manage credits ↗
          </a>
        </div>
      </div>
    </dialog>
  )
}
