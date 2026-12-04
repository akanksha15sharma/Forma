import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { MarkdownMessage } from '@/features/chat/components/markdown-message'
import { CopyButton } from '@/features/chat/components/copy-button'
import { MessageList } from '@/features/chat/components/message-list'
import type { Conversation } from '@/features/chat/chat.types'
import { useGenerationStore } from '@/features/chat/generation-store'
import { MemoryRouter } from 'react-router'

const conversation: Conversation = {
  id: 'chat',
  title: 'Test',
  modelId: 'test/model',
  pinned: false,
  createdAt: 1,
  updatedAt: 1,
  messages: [
    {
      id: 'question',
      role: 'user',
      status: 'complete',
      content: 'Question',
      createdAt: 1,
    },
    {
      id: 'answer',
      role: 'assistant',
      status: 'streaming',
      content: '',
      replyTo: 'question',
      createdAt: 2,
    },
  ],
}

describe('message rendering', () => {
  it('renders headings, emphasis, lists, quotes, tables and inline code', () => {
    render(
      <MarkdownMessage
        content={
          '# A useful answer\n\n**Bold** and *emphasis* with `inline()` and ~~removed~~.\n\n- First\n- Second\n  - Nested\n\n> A quotation\n\n| Name | Value |\n| --- | --- |\n| Count | 3 |\n\n1. Step one\n2. Step two\n\n- [x] Done'
        }
      />,
    )
    expect(
      screen.getByRole('heading', { name: 'A useful answer' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Bold').tagName).toBe('STRONG')
    expect(screen.getByText('emphasis').tagName).toBe('EM')
    expect(screen.getByText('inline()').tagName).toBe('CODE')
    expect(screen.getByText('removed').tagName).toBe('DEL')
    expect(
      screen.getByText('A quotation').closest('blockquote'),
    ).toBeInTheDocument()
    expect(screen.getByRole('table')).toHaveTextContent('Count3')
    expect(screen.getAllByRole('list')).toHaveLength(4)
    expect(screen.getByRole('checkbox')).toBeChecked()
  })

  it('escapes HTML, blocks unsafe links and avoids loading remote images', () => {
    const { container } = render(
      <MarkdownMessage
        content={
          '<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[Bad](javascript:alert) [Good](https://example.com) ![Remote image](https://example.com/tracker.png)'
        }
      />,
    )
    expect(container.querySelector('script, img')).toBeNull()
    expect(screen.getByText('Bad').closest('a')).toBeNull()
    expect(screen.getByRole('link', { name: 'Good' })).toHaveAttribute(
      'href',
      'https://example.com/',
    )
    expect(screen.getByRole('link', { name: 'Good' })).toHaveAttribute(
      'rel',
      'noopener noreferrer',
    )
  })

  it('highlights fenced code and copies the source rather than rendered tokens', async () => {
    const user = userEvent.setup()
    const source = 'const greeting = "Hello";\nconsole.log(greeting)'
    const { container } = render(
      <MarkdownMessage content={`\`\`\`ts\n${source}\n\`\`\``} />,
    )
    expect(container.querySelector('.hljs-keyword')).toHaveTextContent('const')
    expect(container.querySelector('.hljs-string')).toHaveTextContent('"Hello"')
    await user.click(screen.getByRole('button', { name: 'Copy code' }))
    expect(await navigator.clipboard.readText()).toBe(source)
    expect(screen.getByRole('button', { name: 'Copy code' })).toHaveTextContent(
      'Copied',
    )
  })

  it('handles unfinished streaming fences and unknown languages without crashing', () => {
    const { rerender } = render(
      <MarkdownMessage content={'```unknown\n<script>not executable'} />,
    )
    expect(screen.getByLabelText('Plain text code')).toHaveTextContent(
      '<script>not executable',
    )
    rerender(
      <MarkdownMessage content={'```python\nreturn 42\n```\n\nFinished.'} />,
    )
    expect(screen.getByLabelText('python code')).toHaveTextContent('return 42')
    expect(screen.getByText('Finished.')).toBeInTheDocument()
  })

  it('copies original message Markdown and reports denied clipboard access', async () => {
    const user = userEvent.setup()
    render(<CopyButton text="**Original**" label="Copy message" />)
    await user.click(screen.getByRole('button', { name: 'Copy message' }))
    expect(await navigator.clipboard.readText()).toBe('**Original**')
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(
      new Error('Denied'),
    )
    await user.click(screen.getByRole('button', { name: 'Copy message' }))
    expect(screen.getByRole('status')).toHaveTextContent('Copy failed')
  })

  it('follows streaming until the reader scrolls up and resumes after jumping to latest', () => {
    const { container } = render(
      <MemoryRouter>
        <div className="chat-scroll-area">
          <MessageList conversation={conversation} />
        </div>
      </MemoryRouter>,
    )
    const area = container.querySelector('.chat-scroll-area')!
    Object.defineProperties(area, {
      scrollHeight: { value: 2000, configurable: true },
      clientHeight: { value: 500, configurable: true },
      scrollTop: { value: 100, writable: true, configurable: true },
    })
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView')
    scroll.mockClear()
    fireEvent.scroll(area)
    expect(
      screen.getByRole('button', { name: /Jump to latest/ }),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Jump to latest/ }))
    expect(scroll).toHaveBeenCalled()
    scroll.mockClear()
    fireEvent.scroll(area)
    act(() =>
      useGenerationStore.setState({
        active: {
          conversationId: 'chat',
          messageId: 'answer',
          phase: 'streaming',
          content: 'New streamed text',
        },
      }),
    )
    expect(
      within(screen.getByRole('article', { name: 'AI response' })).getByText(
        'New streamed text',
      ),
    ).toBeInTheDocument()
    expect(scroll).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /Jump to latest/ }))
    expect(scroll).toHaveBeenCalled()
  })
})

it('keeps hostile and oversized Markdown readable without interpreting it as markup', () => {
  const hostile = '['.repeat(12_000)
  const view = render(<MarkdownMessage content={hostile} />)
  expect(view.container.textContent).toBe(hostile)
  const oversized = '*'.repeat(160_000)
  view.rerender(<MarkdownMessage content={oversized} />)
  expect(view.container.textContent).toBe(oversized)
})

it('renders balanced URL parentheses and escaped Markdown as text', () => {
  render(
    <MarkdownMessage
      content={
        '[Reference](https://example.com/wiki/Function_(math)) and \\*literal\\* with <https://example.org>'
      }
    />,
  )
  expect(screen.getByRole('link', { name: 'Reference' })).toHaveAttribute(
    'href',
    'https://example.com/wiki/Function_(math)',
  )
  expect(
    screen.getByRole('link', { name: 'https://example.org' }),
  ).toBeInTheDocument()
  expect(screen.getByText(/\*literal\*/)).toBeInTheDocument()
})

it('supports GFM autolinks, aligned tables and literal raw HTML', () => {
  const { container } = render(
    <MarkdownMessage
      content={
        'Visit https://example.com\n\n| Left | Right |\n| :--- | ---: |\n| a | b |\n\n<div onclick="alert(1)">literal</div>'
      }
    />,
  )
  expect(
    screen.getByRole('link', { name: 'https://example.com' }),
  ).toHaveAttribute('rel', 'noopener noreferrer')
  expect(screen.getByRole('columnheader', { name: 'Right' })).toHaveStyle({
    textAlign: 'right',
  })
  expect(container.querySelector('[onclick]')).toBeNull()
  expect(container.textContent).toContain(
    '<div onclick="alert(1)">literal</div>',
  )
})

it('copies updated streaming code with source whitespace and no highlighting markup', async () => {
  const user = userEvent.setup()
  const view = render(<MarkdownMessage content={'```js\nconst value ='} />)
  expect(screen.getByLabelText('javascript code')).toHaveTextContent(
    'const value =',
  )
  const source = 'const value = "<script>";\n\n'
  view.rerender(<MarkdownMessage content={`\`\`\`js\n${source}\`\`\``} />)
  await user.click(screen.getByRole('button', { name: 'Copy code' }))
  expect(await navigator.clipboard.readText()).toBe(source.slice(0, -1))
  expect(view.container.querySelector('script')).toBeNull()
})

it('blocks relative, data and encoded script links and images', () => {
  const { container } = render(
    <MarkdownMessage
      content={
        '[Relative](/private) [Data](data:text/html,bad) [Script](jav&#x61;script:alert) ![Tracker](data:image/svg+xml,bad)'
      }
    />,
  )
  expect(container.querySelector('a, img, script')).toBeNull()
  expect(container).toHaveTextContent('Relative Data Script Tracker')
})
