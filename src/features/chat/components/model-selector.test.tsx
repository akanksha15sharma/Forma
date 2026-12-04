import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppProviders } from '@/app/providers'
import { ModelSelector } from '@/features/chat/components/model-selector'
import { useChatStore } from '@/features/chat/chat-store'
import { useGenerationStore } from '@/features/chat/generation-store'
import { openRouterClient } from '@/lib/ai/openrouter'
import { chatRepository } from '@/lib/db/chat-repository'
import { publicCatalogSample } from '@/test/fixtures/openrouter-public-catalog'
import {
  jsonResponse,
  modelResponse,
  models,
  mockOpenRouter,
  testKey,
} from '@/test/fixtures/openrouter'

let fetcher: ReturnType<typeof mockOpenRouter>
beforeEach(async () => {
  fetcher = mockOpenRouter()
  vi.stubGlobal('fetch', fetcher)
  await openRouterClient.connect(testKey)
})
function Harness() {
  const value = useChatStore((state) => state.preferredModelId)
  return (
    <AppProviders>
      <ModelSelector
        value={value}
        onChange={(id) => useChatStore.getState().setModel(id)}
      />
    </AppProviders>
  )
}
async function openPicker(user: ReturnType<typeof userEvent.setup>) {
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'AI model' })).toBeEnabled(),
  )
  await user.click(screen.getByRole('button', { name: 'AI model' }))
  return screen.getByRole('dialog', { name: 'Choose a model' })
}

describe('searchable model picker', () => {
  it('defaults to an available free model and searches names and provider IDs with price filters', async () => {
    const user = userEvent.setup()
    fetcher.mockResolvedValueOnce(
      jsonResponse({
        data: [
          ...modelResponse.data,
          {
            ...modelResponse.data[0],
            id: 'other/free',
            name: 'Other free model',
          },
          {
            ...modelResponse.data[1],
            id: 'other/unknown',
            name: 'Unknown price',
            pricing: {},
          },
        ],
      }),
    )
    render(<Harness />)
    await waitFor(() =>
      expect(useChatStore.getState().preferredModelId).toBe(models[0].id),
    )
    const dialog = await openPicker(user)
    const search = within(dialog).getByRole('combobox', {
      name: 'Search models',
    })
    expect(search).toHaveFocus()
    await user.type(search, 'WRITING')
    expect(within(dialog).getAllByRole('option')).toHaveLength(1)
    expect(within(dialog).getByRole('option')).toHaveTextContent(
      '$1 input · $2 output / 1M tokens',
    )
    await user.click(within(dialog).getByRole('button', { name: 'Free' }))
    expect(within(dialog).queryByRole('option')).not.toBeInTheDocument()
    expect(
      within(dialog).getByText('No models match your search and filter.'),
    ).toBeInTheDocument()
    await user.click(
      within(dialog).getByRole('button', { name: 'Clear model search' }),
    )
    expect(within(dialog).getAllByRole('option')).toHaveLength(2)
    await user.type(search, 'OTHER/FREE')
    expect(within(dialog).getByRole('option')).toHaveTextContent(
      'Other free model',
    )
    await user.click(
      within(dialog).getByRole('button', { name: 'Clear model search' }),
    )
    await user.click(within(dialog).getByRole('button', { name: 'Paid' }))
    expect(within(dialog).getAllByRole('option')).toHaveLength(2)
    expect(within(dialog).queryByText('Unknown price')).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'All' }))
    expect(within(dialog).getAllByRole('option')).toHaveLength(5)
    expect(within(dialog).getByText('Price unknown')).toBeInTheDocument()
  })

  it('supports arrow navigation and Enter selection with focus restored to the trigger', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await waitFor(() =>
      expect(useChatStore.getState().preferredModelId).toBe(models[0].id),
    )
    const dialog = await openPicker(user)
    await user.click(within(dialog).getByRole('button', { name: 'Paid' }))
    await user.keyboard('{ArrowDown}{Enter}')
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: 'AI model' })).toHaveTextContent(
      'Writing model',
    )
    expect(screen.getByRole('button', { name: 'AI model' })).toHaveFocus()
    expect(screen.getByText(/OpenRouter credits required/)).toBeInTheDocument()
    expect((await chatRepository.load()).preferredModelId).toBe(models[1].id)
    await openPicker(user)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'AI model' })).toHaveFocus()
  })

  it('preserves an explicit paid preference rather than replacing it with a free default', async () => {
    await useChatStore.getState().setModel(models[1].id)
    render(<Harness />)
    await screen.findByText('$1 input · $2 output / 1M tokens')
    expect(useChatStore.getState().preferredModelId).toBe(models[1].id)
    expect(
      screen.getByRole('link', { name: /Manage credits/ }),
    ).toHaveAttribute('href', 'https://openrouter.ai/settings/credits')
  })

  it('requires an explicit choice when the account catalog contains no free model', async () => {
    fetcher.mockResolvedValueOnce(
      jsonResponse({ data: modelResponse.data.slice(1) }),
    )
    const user = userEvent.setup()
    render(<Harness />)
    await screen.findByText(
      'No free text models are available for this key. Choose a model; paid models require credits.',
    )
    expect(useChatStore.getState().preferredModelId).toBe('')
    const dialog = await openPicker(user)
    await user.click(
      within(dialog).getByRole('option', { name: /Writing model/ }),
    )
    await waitFor(() =>
      expect(useChatStore.getState().preferredModelId).toBe(models[1].id),
    )
    expect(screen.getByText(/OpenRouter credits required/)).toBeInTheDocument()
  })

  it('keeps the picker open and preserves the current model if saving a choice fails', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await waitFor(() =>
      expect(useChatStore.getState().preferredModelId).toBe(models[0].id),
    )
    const dialog = await openPicker(user)
    vi.spyOn(chatRepository, 'setModel').mockRejectedValueOnce(
      new Error('Storage detail'),
    )
    await user.click(
      within(dialog).getByRole('option', { name: /Writing model/ }),
    )
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'The model selection could not be saved',
    )
    expect(within(dialog).getByRole('alert')).not.toHaveTextContent(
      'Storage detail',
    )
    expect(useChatStore.getState().preferredModelId).toBe(models[0].id)
    await user.click(
      within(dialog).getByRole('option', { name: /Writing model/ }),
    )
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    )
  })

  it('closes on a backdrop click, disconnect and generation start without reopening later', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    let dialog = await openPicker(user)
    fireEvent.click(dialog)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    dialog = await openPicker(user)
    expect(dialog).toBeInTheDocument()
    act(() => openRouterClient.disconnect())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'AI model' })).toBeDisabled()
    await act(async () => openRouterClient.connect(testKey))
    await openPicker(user)
    act(() =>
      useGenerationStore.setState({
        active: {
          conversationId: 'other',
          messageId: null,
          phase: 'preparing',
          content: '',
        },
      }),
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    act(() => useGenerationStore.setState({ active: null }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

it('shows real catalog free variants with omitted fees and selects an available free default', async () => {
  fetcher.mockResolvedValueOnce(jsonResponse(publicCatalogSample))
  const user = userEvent.setup()
  render(<Harness />)
  await waitFor(() =>
    expect(useChatStore.getState().preferredModelId).toBe('openrouter/free'),
  )
  expect(screen.getByRole('button', { name: 'AI model' })).toHaveTextContent(
    'Free Models Router',
  )
  expect(
    screen.getByText('$0 input · $0 output / 1M tokens'),
  ).toBeInTheDocument()
  expect(
    screen.queryByText(/No free text models are available/),
  ).not.toBeInTheDocument()
  const dialog = await openPicker(user)
  await user.click(within(dialog).getByRole('button', { name: 'Free' }))
  expect(within(dialog).getAllByRole('option')).toHaveLength(3)
  await user.click(within(dialog).getByRole('option', { name: /Flint Latest/ }))
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
  )
  expect((await chatRepository.load()).preferredModelId).toBe(
    '~recursive/flint-latest:free',
  )
})
