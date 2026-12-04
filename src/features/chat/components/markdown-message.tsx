import { createElement, memo, type ReactNode } from 'react'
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

function inline(text: string, depth = 0): ReactNode {
  if (depth > 8 || text.length > 50_000) return text
  const children: ReactNode[] = []
  let cursor = 0
  let plainStart = 0
  function emit(node: ReactNode, end: number) {
    children.push(text.slice(plainStart, cursor), node)
    cursor = end
    plainStart = end
  }
  while (cursor < text.length) {
    const character = text.charAt(cursor)
    if (
      character === '\\' &&
      /[\\`*_[\]{}()#+.!>~-]/.test(text[cursor + 1] ?? '')
    ) {
      emit(text[cursor + 1], cursor + 2)
      continue
    }
    if (character === '`') {
      let runEnd = cursor + 1
      while (text[runEnd] === '`') runEnd++
      const marker = text.slice(cursor, runEnd)
      const end = text.indexOf(marker, runEnd)
      if (end >= 0) {
        emit(
          <code key={cursor}>
            {text.slice(runEnd, end).replace(/\n/g, ' ')}
          </code>,
          end + marker.length,
        )
        continue
      }
      cursor = runEnd
      continue
    }
    const image = text.startsWith('![', cursor)
    if (character === '[' || image) {
      const labelStart = cursor + (image ? 2 : 1)
      const labelEnd = text.indexOf(']', labelStart)
      if (labelEnd < 0) break
      if (text[labelEnd + 1] === '(') {
        let end = labelEnd + 2
        let nesting = 1
        while (end < text.length && end - labelEnd < 4096) {
          if (text[end] === '(') nesting++
          if (text[end] === ')' && --nesting === 0) break
          end++
        }
        if (nesting === 0) {
          const destination = text
            .slice(labelEnd + 2, end)
            .replace(/\s+"[^"\n]*"$/, '')
          const href = safeLink(destination)
          const label = text.slice(labelStart, labelEnd)
          emit(
            href ? (
              <a
                key={cursor}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {inline(label, depth + 1)}
              </a>
            ) : (
              label
            ),
            end + 1,
          )
          continue
        }
      }
      cursor = labelEnd + 1
      continue
    }
    if (
      character === '<' &&
      /^(?:https?:\/\/|mailto:)/.test(text.slice(cursor + 1, cursor + 10))
    ) {
      const end = text.indexOf('>', cursor + 1)
      if (end < 0) break
      const label = text.slice(cursor + 1, end)
      const href = safeLink(label)
      if (href) {
        emit(
          <a key={cursor} href={href} target="_blank" rel="noopener noreferrer">
            {label}
          </a>,
          end + 1,
        )
        continue
      }
    }
    if (
      character === '*' ||
      character === '_' ||
      text.startsWith('~~', cursor)
    ) {
      const marker = text.startsWith(character + character, cursor)
        ? character + character
        : character
      const start = cursor + marker.length
      const end = text.indexOf(marker, start)
      if (
        end > start &&
        !/\s/.test(text[start] ?? '') &&
        !/\s/.test(text[end - 1] ?? '')
      ) {
        emit(
          createElement(
            marker === '~~' ? 'del' : marker.length === 2 ? 'strong' : 'em',
            { key: cursor },
            inline(text.slice(start, end), depth + 1),
          ),
          end + marker.length,
        )
        continue
      }
      cursor = end >= 0 ? start : text.length
      continue
    }
    cursor++
  }
  children.push(text.slice(plainStart))
  return children
}
const listPattern = /^(\s*)([-+*]|\d+[.)])\s+(.*)$/
const fencePattern = /^ {0,3}(`{3,}|~{3,})([^\s]*)[^\n]*$/
const divider = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/
function cells(line: string) {
  return line
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, '|'))
}
function blocks(source: string, depth = 0): ReactNode[] {
  if (depth > 8) return [<p key="fallback">{source}</p>]
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const result: ReactNode[] = []
  let index = 0
  const boundary = (position: number) => {
    const line = lines[position] ?? ''
    return (
      !line.trim() ||
      fencePattern.test(line) ||
      /^ {0,3}#{1,6}\s/.test(line) ||
      /^\s*>/.test(line) ||
      listPattern.test(line) ||
      /^\s*(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/.test(line)
    )
  }
  while (index < lines.length) {
    const line = lines[index] ?? ''
    const key = index
    if (!line.trim()) {
      index++
      continue
    }
    const fence = line.match(fencePattern)
    if (fence) {
      index++
      const content: string[] = []
      const marker = fence[1] ?? '```'
      while (index < lines.length) {
        const next = lines[index] ?? ''
        const close = next.trim()
        if (
          close.length >= marker.length &&
          [...close].every((char) => char === marker[0])
        ) {
          index++
          break
        }
        content.push(next)
        index++
      }
      result.push(
        <CodeBlock key={key} code={content.join('\n')} language={fence[2]} />,
      )
      continue
    }
    const heading = line.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*$/)
    if (heading) {
      result.push(
        createElement(
          `h${heading[1]?.length ?? 2}`,
          { key },
          inline(heading[2] ?? ''),
        ),
      )
      index++
      continue
    }
    if (/^\s*(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/.test(line)) {
      result.push(<hr key={key} />)
      index++
      continue
    }
    if (/^\s*>/.test(line)) {
      const quote: string[] = []
      while (index < lines.length && /^\s*>/.test(lines[index] ?? '')) {
        quote.push((lines[index] ?? '').replace(/^\s*> ?/, ''))
        index++
      }
      result.push(
        <blockquote key={key}>
          {blocks(quote.join('\n'), depth + 1)}
        </blockquote>,
      )
      continue
    }
    if (line.includes('|') && divider.test(lines[index + 1] ?? '')) {
      const headers = cells(line)
      index += 2
      const rows: string[][] = []
      while (
        index < lines.length &&
        (lines[index] ?? '').includes('|') &&
        (lines[index] ?? '').trim()
      ) {
        rows.push(cells(lines[index] ?? ''))
        index++
      }
      result.push(
        <div
          key={key}
          className="markdown-table"
          tabIndex={0}
          role="region"
          aria-label="Response table"
        >
          <table>
            <thead>
              <tr>
                {headers.map((cell, column) => (
                  <th key={column}>{inline(cell)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {headers.map((_, column) => (
                    <td key={column}>{inline(row[column] ?? '')}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      continue
    }
    const firstItem = line.match(listPattern)
    if (firstItem) {
      const indent = firstItem[1]?.length ?? 0
      const ordered = /^\d/.test(firstItem[2] ?? '')
      const items: ReactNode[] = []
      while (index < lines.length) {
        const match = (lines[index] ?? '').match(listPattern)
        if (
          !match ||
          (match[1]?.length ?? 0) !== indent ||
          /^\d/.test(match[2] ?? '') !== ordered
        )
          break
        const content = [match[3] ?? '']
        index++
        while (
          index < lines.length &&
          (lines[index] ?? '').trim() &&
          /^\s+/.test(lines[index] ?? '') &&
          ((lines[index] ?? '').match(/^\s*/)?.[0].length ?? 0) > indent
        ) {
          content.push((lines[index] ?? '').slice(indent + 2))
          index++
        }
        const task = content[0]?.match(/^\[([ xX])\]\s+(.*)$/)
        if (task) content[0] = task[2] ?? ''
        items.push(
          <li key={items.length}>
            {task && (
              <input
                type="checkbox"
                checked={task[1]?.toLowerCase() === 'x'}
                disabled
                aria-label="Task completed"
              />
            )}
            {blocks(content.join('\n'), depth + 1)}
          </li>,
        )
      }
      result.push(
        ordered ? (
          <ol key={key} start={parseInt(firstItem[2] ?? '1', 10)}>
            {items}
          </ol>
        ) : (
          <ul key={key}>{items}</ul>
        ),
      )
      continue
    }
    if (/^\s*(?:=+|-+)\s*$/.test(lines[index + 1] ?? '')) {
      result.push(
        createElement(
          (lines[index + 1] ?? '').includes('=') ? 'h1' : 'h2',
          { key },
          inline(line),
        ),
      )
      index += 2
      continue
    }
    const paragraph = [line]
    index++
    while (
      index < lines.length &&
      !boundary(index) &&
      !divider.test(lines[index + 1] ?? '')
    ) {
      paragraph.push(lines[index] ?? '')
      index++
    }
    result.push(<p key={key}>{inline(paragraph.join('\n'))}</p>)
  }
  return result
}

export const MarkdownMessage = memo(function MarkdownMessage({
  content,
}: {
  content: string
}) {
  return (
    <div className="markdown-message">
      {content.length > 150_000 ? <p>{content}</p> : blocks(content)}
    </div>
  )
})
