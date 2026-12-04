import {
  act,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/app/routes'
import { useChatStore } from '@/features/chat/chat-store'
import { maxMessageLength } from '@/features/chat/models'
import {
  models,
  requestBody,
  requestURL,
  mockOpenRouter,
  testKey,
  modelResponse,
  jsonResponse,
  controlledStream,
  delta,
  done,
  streamResponse,
} from '@/test/fixtures/openrouter'
import { openRouterClient } from '@/lib/ai/openrouter'
import {
  generationService,
  useGenerationStore,
} from '@/features/chat/generation-store'
import { AppProviders } from '@/app/providers'
import { useUiStore } from '@/stores/ui-store'
import { chatDatabase } from '@/lib/db/database'
import { chatRepository } from '@/lib/db/chat-repository'

function renderRoute(path = '/') {
  return render(
    <AppProviders>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProviders>,
  )
}

async function settleStorage() {
  await act(async () => {
    await useChatStore.getState().flush()
    await generationService.waitForIdle()
    await useChatStore.getState().flush()
  })
}

async function chooseModel(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  await user.click(screen.getByRole('button', { name: 'AI model' }))
  await user.click(screen.getByRole('option', { name: new RegExp(name) }))
  await waitFor(() =>
    expect(
      screen.queryByRole('dialog', { name: 'Choose a model' }),
    ).not.toBeInTheDocument(),
  )
}

function messageInput() {
  return screen.getByRole('textbox', { name: 'Your message' })
}

describe('chat workspace', () => {
  it('starts with a welcome screen and disables empty messages', async () => {
    const user = userEvent.setup()
    renderRoute()
    expect(
      screen.getByRole('heading', {
        name: /Where will your curiosity take you/,
      }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    await user.type(messageInput(), '   ')
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  })

  it('fills and focuses the composer from a suggested prompt', async () => {
    const user = userEvent.setup()
    renderRoute()
    await user.click(screen.getByRole('button', { name: /Make something/ }))
    expect(messageInput()).toHaveValue(
      'Help me write a thoughtful introduction for my personal website.',
    )
    expect(messageInput()).toHaveFocus()
    expect(useChatStore.getState().conversations).toHaveLength(0)
  })

  it('creates a conversation and explains that a provider is needed for replies', async () => {
    const user = userEvent.setup()
    renderRoute()
    await user.type(messageInput(), '  A new idea  {Enter}')
    await settleStorage()
    expect(screen.getByRole('link', { name: 'A new idea' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(
      within(screen.getByRole('main')).getByText('A new idea', {
        selector: 'p',
      }),
    ).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Your messages are saved on this device.',
    )
    expect(messageInput()).toHaveValue('')
    expect(useChatStore.getState().conversations[0]?.messages).toHaveLength(1)
  })

  it('preserves separate histories, model preferences, and unfinished drafts', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', mockOpenRouter())
    await openRouterClient.connect(testKey)
    renderRoute()
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'AI model' })).toBeEnabled(),
    )
    await chooseModel(user, models[1].name)
    await user.type(messageInput(), 'First conversation{Enter}')
    await settleStorage()
    await user.type(messageInput(), 'An unfinished thought')
    await user.click(screen.getByRole('button', { name: 'New chat' }))
    await settleStorage()
    await chooseModel(user, models[2].name)
    await user.type(messageInput(), 'Second conversation{Enter}')
    await settleStorage()
    await user.click(screen.getByRole('link', { name: 'First conversation' }))
    await waitFor(() => expect(useGenerationStore.getState().active).toBeNull())
    expect(messageInput()).toHaveValue('An unfinished thought')
    expect(screen.getByRole('button', { name: 'AI model' })).toHaveTextContent(
      models[1].name,
    )
    expect(
      within(screen.getByRole('main')).queryByText('Second conversation', {
        selector: 'p',
      }),
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Second conversation' }))
    expect(messageInput()).toHaveValue('')
    expect(screen.getByRole('button', { name: 'AI model' })).toHaveTextContent(
      models[2].name,
    )
  })

  it('supports newlines without sending and blocks oversized messages', async () => {
    const user = userEvent.setup()
    renderRoute()
    await user.type(
      messageInput(),
      'First line{Shift>}{Enter}{/Shift}Second line',
    )
    expect(messageInput()).toHaveValue('First line\nSecond line')
    expect(useChatStore.getState().conversations).toHaveLength(0)
    await user.clear(messageInput())
    await user.paste('x'.repeat(maxMessageLength + 1))
    expect(messageInput()).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  })

  it('filters history and returns to a new chat after deleting the active conversation', async () => {
    const user = userEvent.setup()
    renderRoute()
    await user.type(messageInput(), 'My project plan{Enter}')
    await settleStorage()
    await user.type(
      screen.getByRole('textbox', { name: 'Search conversations' }),
      'unmatched',
    )
    expect(screen.getByText('No conversations found')).toBeInTheDocument()
    await user.clear(
      screen.getByRole('textbox', { name: 'Search conversations' }),
    )
    await user.click(
      screen.getByRole('button', {
        name: 'Delete conversation: My project plan',
      }),
    )
    await user.click(screen.getByRole('button', { name: 'Delete chat' }))
    await settleStorage()
    expect(
      screen.getByRole('heading', {
        name: /Where will your curiosity take you/,
      }),
    ).toBeInTheDocument()
    expect(useChatStore.getState().conversations).toHaveLength(0)
  })
  it('restores a renamed, pinned conversation and its draft after remounting', async () => {
    const user = userEvent.setup()
    const view = renderRoute()
    await user.type(messageInput(), 'Original conversation{Enter}')
    await settleStorage()
    const id = useChatStore.getState().conversations[0]?.id
    if (!id) throw new Error('Expected a saved conversation')
    await user.click(
      screen.getByRole('button', {
        name: 'Rename conversation: Original conversation',
      }),
    )
    const title = screen.getByRole('textbox', { name: 'Conversation title' })
    await user.clear(title)
    await user.type(title, 'Project notes')
    await user.click(screen.getByRole('button', { name: 'Save title' }))
    await settleStorage()
    await user.click(
      screen.getByRole('button', { name: 'Pin conversation: Project notes' }),
    )
    await user.type(messageInput(), 'A draft for tomorrow')
    await settleStorage()
    view.unmount()
    useChatStore.setState(useChatStore.getInitialState(), true)
    chatDatabase.close()
    await chatDatabase.open()
    renderRoute(`/chat/${id}`)
    expect(
      await screen.findByRole('textbox', { name: 'Your message' }),
    ).toHaveValue('A draft for tomorrow')
    expect(screen.getByRole('link', { name: 'Project notes' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(
      screen.getByRole('button', { name: 'Unpin conversation: Project notes' }),
    ).toHaveAttribute('aria-pressed', 'true')
    expect(
      within(screen.getByRole('main')).getByText('Original conversation', {
        selector: 'p',
      }),
    ).toBeInTheDocument()
  })

  it('creates and restores an empty chat without discarding the welcome draft', async () => {
    const user = userEvent.setup()
    renderRoute()
    await user.type(messageInput(), 'Welcome draft')
    await user.click(screen.getByRole('button', { name: 'New chat' }))
    await settleStorage()
    expect(useChatStore.getState().conversations).toHaveLength(1)
    expect(useChatStore.getState().conversations[0]?.messages).toHaveLength(0)
    expect(useChatStore.getState().drafts.new).toBe('Welcome draft')
    expect(messageInput()).toHaveValue('')
  })
})

describe('navigation and appearance', () => {
  it('collapses and expands the desktop sidebar', async () => {
    const user = userEvent.setup()
    renderRoute()
    await user.click(screen.getByRole('button', { name: 'Collapse sidebar' }))
    expect(useUiStore.getState().sidebarCollapsed).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Expand sidebar' }))
    expect(useUiStore.getState().sidebarCollapsed).toBe(false)
  })

  it('closes the mobile dialog after navigation', async () => {
    const user = userEvent.setup()
    renderRoute()
    await user.click(screen.getByRole('button', { name: 'Open sidebar' }))
    const dialog = screen.getByRole('dialog', { name: 'Navigation' })
    expect(dialog).toHaveAttribute('open')
    await user.click(within(dialog).getByRole('link', { name: 'Settings' }))
    expect(dialog).not.toHaveAttribute('open')
    expect(
      screen.getByRole('heading', { name: 'Settings', level: 1 }),
    ).toBeInTheDocument()
  })

  it('switches theme and persists the preference', async () => {
    const user = userEvent.setup()
    renderRoute()
    await user.click(
      screen.getByRole('button', { name: 'Switch to dark theme' }),
    )
    expect(document.documentElement).toHaveClass('dark')
    expect(localStorage.getItem('forma.theme')).toBe('dark')
    await user.click(screen.getByRole('link', { name: 'Settings' }))
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Color theme' }),
      'light',
    )
    expect(document.documentElement).not.toHaveClass('dark')
  })

  it('offers a recovery link for missing pages and conversations', async () => {
    const user = userEvent.setup()
    renderRoute('/chat/missing')
    expect(
      screen.getByRole('heading', { name: 'Page not found' }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Back to workspace' }))
    expect(
      screen.getByRole('heading', {
        name: /Where will your curiosity take you/,
      }),
    ).toBeInTheDocument()
  })
})

it('connects from Settings without retaining the entered key and renders a persisted AI response', async () => {
  const user = userEvent.setup()
  vi.stubGlobal('fetch', mockOpenRouter())
  const view = renderRoute('/settings')
  const input = screen.getByLabelText('OpenRouter API key')
  await user.type(input, testKey)
  await user.click(screen.getByRole('button', { name: 'Connect OpenRouter' }))
  await screen.findByRole('button', { name: 'Disconnect OpenRouter' })
  expect(view.container).not.toHaveTextContent(testKey)
  expect(JSON.stringify(localStorage)).not.toContain(testKey)
  view.unmount()
  renderRoute('/')
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'AI model' })).toBeEnabled(),
  )
  await user.type(messageInput(), 'Explain streaming')
  await user.click(screen.getByRole('button', { name: 'Send' }))
  await screen.findByText('A real streamed answer')
  await settleStorage()
  expect(
    (await chatDatabase.messages.toArray()).filter(
      (message) => message.role === 'assistant',
    ),
  ).toHaveLength(1)
})

it('edits and resends messages, regenerates replies and preserves the composer draft', async () => {
  const user = userEvent.setup()
  vi.stubGlobal('fetch', mockOpenRouter())
  await openRouterClient.connect(testKey)
  renderRoute()
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'AI model' })).toBeEnabled(),
  )
  await user.type(messageInput(), 'Original question')
  await user.click(screen.getByRole('button', { name: 'Send' }))
  await screen.findByText('A real streamed answer')
  await settleStorage()
  await user.type(messageInput(), 'Unsent composer draft')
  await user.click(screen.getByRole('button', { name: 'Edit message' }))
  await user.clear(screen.getByRole('textbox', { name: 'Edit message' }))
  await user.type(
    screen.getByRole('textbox', { name: 'Edit message' }),
    'Revised question',
  )
  await user.click(screen.getByRole('button', { name: 'Cancel edit' }))
  expect(screen.getByRole('button', { name: 'Edit message' })).toHaveFocus()
  expect(
    within(screen.getByRole('article', { name: 'Your message' })).getByText(
      'Original question',
    ),
  ).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Edit message' }))
  await user.clear(screen.getByRole('textbox', { name: 'Edit message' }))
  await user.type(
    screen.getByRole('textbox', { name: 'Edit message' }),
    'Revised question',
  )
  await user.click(screen.getByRole('button', { name: 'Save and resend' }))
  await settleStorage()
  expect(
    within(screen.getByRole('article', { name: 'Your message' })).getByText(
      'Revised question',
    ),
  ).toBeInTheDocument()
  expect(screen.queryByText('Original question')).not.toBeInTheDocument()
  expect(messageInput()).toHaveValue('Unsent composer draft')
  await user.click(screen.getByRole('button', { name: 'Regenerate response' }))
  await settleStorage()
  expect(screen.getAllByText('A real streamed answer')).toHaveLength(2)
  expect(
    (await chatDatabase.messages.toArray()).filter(
      (message) => message.role === 'user',
    ),
  ).toHaveLength(1)
})

it('keeps deletion reversible until confirmed and supports keyboard cancellation', async () => {
  const user = userEvent.setup()
  renderRoute()
  await user.type(messageInput(), 'Keep this chat{Enter}')
  await settleStorage()
  const deleteButton = () =>
    screen.getByRole('button', { name: 'Delete conversation: Keep this chat' })
  await user.click(deleteButton())
  expect(useChatStore.getState().conversations).toHaveLength(1)
  expect(screen.getByRole('button', { name: 'Cancel deletion' })).toHaveFocus()
  await user.keyboard('{Escape}')
  expect(
    screen.queryByRole('button', { name: 'Delete chat' }),
  ).not.toBeInTheDocument()
  expect(deleteButton()).toHaveFocus()
  await user.click(deleteButton())
  await user.click(screen.getByRole('button', { name: 'Cancel deletion' }))
  expect(useChatStore.getState().conversations).toHaveLength(1)
  await user.click(deleteButton())
  await user.click(screen.getByRole('button', { name: 'Delete chat' }))
  await settleStorage()
  expect(useChatStore.getState().conversations).toHaveLength(0)
})

it('cancels renaming without changing the title and toggles pinned state in both directions', async () => {
  const user = userEvent.setup()
  renderRoute()
  await user.type(messageInput(), 'Project notes{Enter}')
  await settleStorage()
  await user.click(
    screen.getByRole('button', { name: 'Rename conversation: Project notes' }),
  )
  await user.clear(screen.getByRole('textbox', { name: 'Conversation title' }))
  expect(screen.getByRole('button', { name: 'Save title' })).toBeDisabled()
  await user.type(
    screen.getByRole('textbox', { name: 'Conversation title' }),
    'Discarded title',
  )
  await user.keyboard('{Escape}')
  expect(
    screen.getByRole('link', { name: 'Project notes' }),
  ).toBeInTheDocument()
  await user.click(
    screen.getByRole('button', { name: 'Rename conversation: Project notes' }),
  )
  await user.click(screen.getByRole('button', { name: 'Cancel rename' }))
  await user.click(
    screen.getByRole('button', { name: 'Pin conversation: Project notes' }),
  )
  await settleStorage()
  await user.click(
    screen.getByRole('button', { name: 'Unpin conversation: Project notes' }),
  )
  await settleStorage()
  expect(
    screen.getByRole('button', { name: 'Pin conversation: Project notes' }),
  ).toHaveAttribute('aria-pressed', 'false')
})

it.each([
  [
    'Figure it out',
    'Explain a complex topic to me using a simple, everyday analogy.',
  ],
  [
    'Build an idea',
    'Help me break down a coding project into small, achievable steps.',
  ],
  [
    'Find a little focus',
    'Help me create a realistic plan for a productive week.',
  ],
])(
  'fills the composer from %s without sending or making a request',
  async (name, prompt) => {
    const user = userEvent.setup()
    const fetcher = mockOpenRouter()
    vi.stubGlobal('fetch', fetcher)
    renderRoute()
    await user.click(screen.getByRole('button', { name: new RegExp(name) }))
    expect(messageInput()).toHaveValue(prompt)
    expect(messageInput()).toHaveFocus()
    expect(fetcher).not.toHaveBeenCalled()
  },
)

it('provides a connection entry point, active Settings navigation and route titles', async () => {
  const user = userEvent.setup()
  renderRoute()
  await user.click(
    screen.getByRole('link', { name: 'Connect your OpenRouter key' }),
  )
  expect(document.title).toBe('Settings · Forma')
  expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  expect(
    screen.queryByRole('button', { name: 'AI model' }),
  ).not.toBeInTheDocument()
  expect(screen.getByRole('main')).toHaveFocus()
  const keysLink = screen.getByRole('link', {
    name: 'Manage your OpenRouter keys',
  })
  expect(keysLink).toHaveAttribute('rel', 'noreferrer noopener')
  await user.click(screen.getByRole('link', { name: 'Forma home' }))
  expect(document.title).toBe('Your AI workspace · Forma')
})

it('closes the drawer through its close button, Escape and backdrop', async () => {
  const user = userEvent.setup()
  renderRoute()
  await user.click(screen.getByRole('button', { name: 'Open sidebar' }))
  let dialog = screen.getByRole('dialog', { name: 'Navigation' })
  await user.click(
    within(dialog).getByRole('button', { name: 'Close sidebar' }),
  )
  expect(useUiStore.getState().mobileSidebarOpen).toBe(false)
  await user.click(screen.getByRole('button', { name: 'Open sidebar' }))
  dialog = screen.getByRole('dialog', { name: 'Navigation' })
  fireEvent(dialog, new Event('cancel', { bubbles: true }))
  expect(useUiStore.getState().mobileSidebarOpen).toBe(false)
  await user.click(screen.getByRole('button', { name: 'Open sidebar' }))
  await user.click(screen.getByRole('dialog', { name: 'Navigation' }))
  expect(useUiStore.getState().mobileSidebarOpen).toBe(false)
})

it('recovers model loading after a network failure and handles an empty catalog', async () => {
  const user = userEvent.setup()
  const fetcher = mockOpenRouter()
  vi.stubGlobal('fetch', fetcher)
  await openRouterClient.connect(testKey)
  fetcher.mockRejectedValueOnce(new Error('Network failure'))
  renderRoute()
  await screen.findByText(
    'Could not load models. Check your connection and refresh.',
  )
  expect(screen.getByRole('button', { name: 'AI model' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Refresh models' }))
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'AI model' })).toBeEnabled(),
  )
  await user.click(screen.getByRole('button', { name: 'AI model' }))
  expect(
    screen.getByRole('option', { name: new RegExp(models[1].name) }),
  ).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Close model picker' }))
  fetcher.mockResolvedValueOnce(jsonResponse({ data: [] }))
  await user.click(screen.getByRole('button', { name: 'Refresh models' }))
  await screen.findByText('No text models are available for this key.')
  expect(screen.getByRole('button', { name: 'AI model' })).toBeDisabled()
  fetcher.mockResolvedValueOnce(jsonResponse(modelResponse))
  await user.click(screen.getByRole('button', { name: 'Refresh models' }))
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'AI model' })).toBeEnabled(),
  )
})

it('explains an invalid key without displaying the provider response or retaining the input', async () => {
  const user = userEvent.setup()
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(() =>
      Promise.resolve(jsonResponse({ error: { message: testKey } }, 401)),
    ),
  )
  renderRoute('/settings')
  await user.type(screen.getByLabelText('OpenRouter API key'), testKey)
  await user.click(screen.getByRole('button', { name: 'Connect OpenRouter' }))
  await screen.findByRole('alert')
  expect(screen.getByRole('alert')).toHaveTextContent('Connect a valid key')
  expect(screen.getByRole('alert')).not.toHaveTextContent(testKey)
  expect(screen.getByLabelText('OpenRouter API key')).toHaveValue('')
  expect(screen.getByLabelText('OpenRouter API key')).toHaveAttribute(
    'aria-invalid',
    'true',
  )
})

it('cancels a pending connection without showing a stale failure', async () => {
  const user = userEvent.setup()
  let finish!: (response: Response) => void
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    ),
  )
  renderRoute('/settings')
  await user.type(screen.getByLabelText('OpenRouter API key'), testKey)
  await user.click(screen.getByRole('button', { name: 'Connect OpenRouter' }))
  expect(screen.getByLabelText('OpenRouter API key')).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Cancel connection' }))
  await act(async () => {
    finish(jsonResponse({ data: {} }))
    await Promise.resolve()
  })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(
    screen.getByRole('button', { name: 'Connect OpenRouter' }),
  ).toBeDisabled()
  expect(openRouterClient.getSnapshot().status).toBe('disconnected')
})

it('keeps drafts editable while blocking Send during a response owned by another tab', async () => {
  const id = await useChatStore
    .getState()
    .submitMessage('Waiting for a response')
  if (!id) throw new Error('Expected a conversation')
  await chatRepository.setModel(models[0].id, id)
  await chatRepository.beginGeneration(id, models[0].id, 'other-tab')
  await useChatStore.getState().refresh()
  const user = userEvent.setup()
  renderRoute(`/chat/${id}`)
  await user.type(messageInput(), 'My next question')
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  expect(messageInput()).toHaveValue('My next question')
  expect(
    screen.getByText('A response is running in another tab'),
  ).toBeInTheDocument()
})

it('stops a live response and allows an explicit retry without adding another user message', async () => {
  const user = userEvent.setup()
  const stream = controlledStream()
  const fetcher = mockOpenRouter(() => stream.response)
  vi.stubGlobal('fetch', fetcher)
  await openRouterClient.connect(testKey)
  renderRoute()
  await user.type(messageInput(), 'Test cancellation')
  await user.click(screen.getByRole('button', { name: 'Send' }))
  await screen.findByRole('button', { name: 'Stop generation' })
  await waitFor(() =>
    expect(useGenerationStore.getState().active?.phase).toBe('streaming'),
  )
  await act(async () => {
    stream.write(delta('A partial reply'))
    await Promise.resolve()
  })
  await user.click(screen.getByRole('button', { name: 'Stop generation' }))
  await settleStorage()
  expect(
    screen.getByText('Generation stopped. Partial text kept.'),
  ).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Retry response' })).toBeEnabled()
  fetcher.mockResolvedValueOnce(streamResponse(delta('Retried answer') + done))
  await user.click(screen.getByRole('button', { name: 'Retry response' }))
  await settleStorage()
  expect(screen.getByText('Retried answer')).toBeInTheDocument()
  expect(
    (await chatDatabase.messages.toArray()).filter(
      (message) => message.role === 'user',
    ),
  ).toHaveLength(1)
  expect(
    (await chatDatabase.messages.toArray()).filter(
      (message) => message.role === 'assistant',
    ),
  ).toHaveLength(2)
})

it('recovers from unavailable browser storage and does not expose raw database errors', async () => {
  useChatStore.setState({ hydrationStatus: 'idle' })
  vi.spyOn(
    chatRepository,
    'recoverInterruptedGenerations',
  ).mockRejectedValueOnce(new Error('Internal database detail'))
  renderRoute()
  expect(screen.getByText('Loading your conversations…')).toBeInTheDocument()
  await screen.findByRole('button', { name: 'Try again' })
  expect(screen.getByRole('alert')).not.toHaveTextContent(
    'Internal database detail',
  )
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  await screen.findByRole('heading', {
    name: /Where will your curiosity take you/,
  })
})

it('disconnects from Settings and clears the model catalog for the next chat', async () => {
  const user = userEvent.setup()
  vi.stubGlobal('fetch', mockOpenRouter())
  await openRouterClient.connect(testKey)
  await openRouterClient.listModels()
  renderRoute('/settings')
  await user.click(
    screen.getByRole('button', { name: 'Disconnect OpenRouter' }),
  )
  expect(screen.getByLabelText('OpenRouter API key')).toHaveValue('')
  expect(openRouterClient.getSnapshot().status).toBe('disconnected')
  expect(openRouterClient.getModel(models[0].id)).toBeUndefined()
  await user.click(screen.getByRole('link', { name: 'Forma home' }))
  expect(screen.getByRole('button', { name: 'AI model' })).toBeDisabled()
})

it('retries a failed draft save and dismisses other storage errors', async () => {
  const user = userEvent.setup()
  vi.spyOn(chatRepository, 'saveDraft').mockRejectedValueOnce(
    new DOMException('Quota exceeded', 'QuotaExceededError'),
  )
  renderRoute()
  await user.click(messageInput())
  await user.paste('An important unsent message')
  await settleStorage()
  expect(screen.getByRole('alert')).toHaveTextContent('storage is full')
  expect(messageInput()).toHaveValue('An important unsent message')
  await user.click(screen.getByRole('button', { name: 'Retry draft save' }))
  await settleStorage()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect((await chatDatabase.drafts.get('new'))?.content).toBe(
    'An important unsent message',
  )
  act(() =>
    useChatStore.setState({
      storageError: 'A previous change could not be saved.',
    }),
  )
  await user.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('allows deletion to be retried after a failed write without losing the chat', async () => {
  const user = userEvent.setup()
  renderRoute()
  await user.type(messageInput(), 'Retry deletion{Enter}')
  await settleStorage()
  vi.spyOn(chatRepository, 'deleteConversation').mockRejectedValueOnce(
    new Error('Private storage detail'),
  )
  await user.click(
    screen.getByRole('button', { name: 'Delete conversation: Retry deletion' }),
  )
  await user.click(screen.getByRole('button', { name: 'Delete chat' }))
  await settleStorage()
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Check browser storage permissions',
  )
  expect(screen.getByRole('alert')).not.toHaveTextContent(
    'Private storage detail',
  )
  expect(useChatStore.getState().conversations).toHaveLength(1)
  await user.click(screen.getByRole('button', { name: 'Delete chat' }))
  await settleStorage()
  expect(useChatStore.getState().conversations).toHaveLength(0)
})

it('keeps a failed response save recoverable while navigating and retries storage without another AI request', async () => {
  const user = userEvent.setup()
  const fetcher = mockOpenRouter()
  vi.stubGlobal('fetch', fetcher)
  await openRouterClient.connect(testKey)
  vi.spyOn(chatRepository, 'finishGeneration').mockRejectedValueOnce(
    new Error('Storage unavailable'),
  )
  renderRoute()
  await waitFor(() =>
    expect(useChatStore.getState().preferredModelId).toBe(models[0].id),
  )
  await user.type(messageInput(), 'Keep this answer')
  await user.click(screen.getByRole('button', { name: 'Send' }))
  await settleStorage()
  expect(
    screen.getByRole('button', { name: 'Retry saving response' }),
  ).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Send' })).toHaveTextContent('Send')
  expect(screen.getByText('A real streamed answer')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'New chat' }))
  await user.click(await screen.findByRole('link', { name: 'View response' }))
  expect(screen.getByText('A real streamed answer')).toBeInTheDocument()
  await user.click(
    screen.getByRole('button', { name: 'Retry saving response' }),
  )
  await settleStorage()
  expect(
    screen.queryByRole('button', { name: 'Retry saving response' }),
  ).not.toBeInTheDocument()
  expect(
    screen.getByRole('button', { name: 'Regenerate response' }),
  ).toBeEnabled()
  expect(
    fetcher.mock.calls.filter(
      ([input]) =>
        typeof input === 'string' && input.endsWith('/chat/completions'),
    ),
  ).toHaveLength(1)
})

it('follows system appearance changes after selecting the System theme', async () => {
  const otherMedia = window.matchMedia('(min-width: 768px)')
  const systemMedia = Object.assign(new EventTarget(), {
    matches: false,
    media: '(prefers-color-scheme: dark)',
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
  })
  vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
    query === systemMedia.media
      ? (systemMedia as MediaQueryList)
      : { ...otherMedia, media: query },
  )
  const user = userEvent.setup()
  renderRoute('/settings')
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Color theme' }),
    'dark',
  )
  expect(document.documentElement).toHaveClass('dark')
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Color theme' }),
    'system',
  )
  expect(document.documentElement).not.toHaveClass('dark')
  act(() => {
    systemMedia.matches = true
    systemMedia.dispatchEvent(new Event('change'))
  })
  expect(document.documentElement).toHaveClass('dark')
})

it('streams with the selected model, restores saved AI replies and drafts, and switches models after reconnection', async () => {
  const user = userEvent.setup()
  const stream = controlledStream()
  let completion = () => stream.response
  const fetcher = mockOpenRouter(() => completion())
  vi.stubGlobal('fetch', fetcher)
  await openRouterClient.connect(testKey)
  const view = renderRoute()
  const selector = () => screen.getByRole('button', { name: 'AI model' })
  await waitFor(() => expect(selector()).toBeEnabled())
  await chooseModel(user, models[1].name)
  await user.type(messageInput(), 'First question{Enter}')
  await waitFor(() =>
    expect(useGenerationStore.getState().active?.phase).toBe('streaming'),
  )
  act(() => stream.write(delta('First')))
  await screen.findByText('First')
  expect(useGenerationStore.getState().active?.phase).toBe('streaming')
  act(() => stream.write(delta(' complete answer') + done))
  await settleStorage()
  await user.type(messageInput(), 'Draft kept')
  await settleStorage()
  const id = useChatStore.getState().conversations[0]!.id
  view.unmount()
  openRouterClient.disconnect()
  useChatStore.setState(useChatStore.getInitialState(), true)
  chatDatabase.close()
  await chatDatabase.open()
  renderRoute(`/chat/${id}`)
  await screen.findByText('First complete answer')
  expect(messageInput()).toHaveValue('Draft kept')
  expect(selector()).toHaveTextContent(models[1].id)
  expect(selector()).toBeDisabled()
  expect(openRouterClient.getSnapshot().status).toBe('disconnected')
  await user.click(screen.getByRole('button', { name: 'Switch to dark theme' }))
  expect(document.documentElement).toHaveClass('dark')
  await user.click(
    screen.getByRole('button', { name: 'Switch to light theme' }),
  )
  expect(document.documentElement).not.toHaveClass('dark')
  await user.click(screen.getByRole('link', { name: 'Settings' }))
  await user.type(screen.getByLabelText('OpenRouter API key'), testKey)
  await user.click(screen.getByRole('button', { name: 'Connect OpenRouter' }))
  await screen.findByRole('button', { name: 'Disconnect OpenRouter' })
  await user.click(screen.getByRole('link', { name: 'First question' }))
  await waitFor(() => expect(selector()).toBeEnabled())
  await chooseModel(user, models[2].name)
  completion = () => streamResponse(delta('Second answer') + done)
  await user.clear(messageInput())
  await user.type(messageInput(), 'Second question{Enter}')
  await screen.findByText('Second answer')
  await settleStorage()
  const requests = fetcher.mock.calls.filter(([input]) =>
    requestURL(input).endsWith('/chat/completions'),
  )
  expect(requests).toHaveLength(2)
  expect(requestBody(requests[0]?.[1]?.body)).toMatchObject({
    model: models[1].id,
  })
  expect(requestBody(requests[1]?.[1]?.body)).toMatchObject({
    model: models[2].id,
    messages: [
      { role: 'user', content: 'First question' },
      { role: 'assistant', content: 'First complete answer' },
      { role: 'user', content: 'Second question' },
    ],
  })
  expect(
    (await chatRepository.load()).conversations[0]!.messages.filter(
      (message) => message.role === 'assistant',
    ),
  ).toMatchObject([
    {
      content: 'First complete answer',
      modelId: models[1].id,
      status: 'complete',
    },
    { content: 'Second answer', modelId: models[2].id, status: 'complete' },
  ])
  const stored = JSON.stringify(
    await Promise.all(chatDatabase.tables.map((table) => table.toArray())),
  )
  expect(stored).not.toContain(testKey)
  expect(JSON.stringify(localStorage)).not.toContain(testKey)
  expect(JSON.stringify(sessionStorage)).not.toContain(testKey)
})

it('refreshes a remote conversation while a different conversation is generating locally', async () => {
  const localId = await useChatStore.getState().submitMessage('Local question')
  const remoteId = await useChatStore
    .getState()
    .submitMessage('Remote question')
  if (!localId || !remoteId) throw new Error('Expected saved conversations')
  await chatRepository.setModel(models[0].id, remoteId)
  await chatRepository.beginGeneration(remoteId, models[0].id, 'other-tab')
  await useChatStore.getState().refresh()
  useGenerationStore.setState({
    active: {
      conversationId: localId,
      messageId: null,
      phase: 'streaming',
      content: 'Local response',
    },
  })
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  try {
    renderRoute(`/chat/${remoteId}`)
    const recover = vi.spyOn(chatRepository, 'recoverInterruptedGenerations')
    await act(async () => {
      vi.advanceTimersByTime(5000)
      await useChatStore.getState().flush()
    })
    expect(recover).toHaveBeenCalledOnce()
    expect(
      screen.getByText('A response is running in another tab'),
    ).toBeInTheDocument()
  } finally {
    vi.useRealTimers()
  }
})

it('explains paid-model credit failures and lets the user explicitly retry with a free model', async () => {
  const user = userEvent.setup()
  const fetcher = mockOpenRouter(() =>
    jsonResponse({ error: { code: 402, message: testKey } }, 402),
  )
  vi.stubGlobal('fetch', fetcher)
  await openRouterClient.connect(testKey)
  renderRoute()
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'AI model' })).toBeEnabled(),
  )
  await chooseModel(user, models[1].name)
  expect(screen.getByText(/OpenRouter credits required/)).toBeInTheDocument()
  await user.type(messageInput(), 'A question for this model{Enter}')
  await screen.findByRole('alert')
  await settleStorage()
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Paid models require credits',
  )
  expect(screen.getByRole('alert')).toHaveTextContent('Choose a Free model')
  expect(screen.getByRole('alert')).not.toHaveTextContent(testKey)
  expect(
    fetcher.mock.calls.filter(([url]) =>
      requestURL(url).endsWith('/chat/completions'),
    ),
  ).toHaveLength(1)
  await chooseModel(user, models[0].name)
  fetcher.mockResolvedValueOnce(
    streamResponse(delta('Free model answer') + done),
  )
  await user.click(screen.getByRole('button', { name: 'Retry response' }))
  await screen.findByText('Free model answer')
  await settleStorage()
  expect(
    (await chatDatabase.messages.toArray()).filter(
      (message) => message.role === 'user',
    ),
  ).toHaveLength(1)
  expect(
    fetcher.mock.calls.filter(([url]) =>
      requestURL(url).endsWith('/chat/completions'),
    ),
  ).toHaveLength(2)
})
