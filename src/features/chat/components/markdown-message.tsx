import { memo } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import { CodeBlock } from '@/features/chat/components/code-block'

function safeLink(destination: string): string | undefined {
  try {
    const url = new URL(destination)
    if (['https:', 'http:', 'mailto:'].includes(url.protocol)) return url.href
  } catch {
    /* Incomplete streamed links remain text. */
  }
  return undefined
}

interface TextNode {
  value?: string
  children?: readonly TextNode[]
}

function textContent(node: TextNode): string {
  if (typeof node.value === 'string') return node.value
  return (node.children ?? []).map(textContent).join('')
}

const components: Components = {
  a({ href, children }) {
    const safeHref = href && safeLink(href)
    return safeHref ? (
      <a href={safeHref} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ) : (
      <>{children}</>
    )
  },
  // Model-provided images must not trigger remote requests.
  img({ src, alt }) {
    const href = src && safeLink(src)
    return href ? (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {alt}
      </a>
    ) : (
      <>{alt}</>
    )
  },
  pre({ node, children }) {
    const codeNode = node?.children.find(
      (child) => child.type === 'element' && child.tagName === 'code',
    )
    if (!codeNode || codeNode.type !== 'element') return <pre>{children}</pre>
    const classes = String(codeNode.properties.className ?? '').split(/[ ,]+/)
    const language = classes.includes('hljs')
      ? classes.find((name) => name.startsWith('language-'))?.slice(9)
      : ''
    // Markdown adds one terminal newline; leave all source whitespace intact.
    const code = textContent(codeNode).replace(/\n$/, '')
    return (
      <CodeBlock code={code} language={language}>
        {children}
      </CodeBlock>
    )
  },
  table({ children }) {
    return (
      <div
        className="markdown-table"
        tabIndex={0}
        role="region"
        aria-label="Response table"
      >
        <table>{children}</table>
      </div>
    )
  },
  input({ checked }) {
    return (
      <input
        type="checkbox"
        checked={checked}
        disabled
        aria-label="Task completed"
      />
    )
  },
}

export const MarkdownMessage = memo(function MarkdownMessage({
  content,
}: {
  content: string
}) {
  return (
    <div className="markdown-message">
      {content.length > 150_000 ? (
        <p>{content}</p>
      ) : (
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          rehypePlugins={[
            [rehypeHighlight, { detect: false, ignoreMissing: true }],
          ]}
          components={components}
          urlTransform={(url) => safeLink(url) ?? ''}
        >
          {content}
        </ReactMarkdown>
      )}
    </div>
  )
})
