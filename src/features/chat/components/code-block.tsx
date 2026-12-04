import { memo, type ReactNode } from 'react'
import { CopyButton } from '@/features/chat/components/copy-button'

const languages: Record<string, string> = {
  js: 'javascript',
  javascript: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  typescript: 'typescript',
  tsx: 'typescript',
  json: 'json',
  py: 'python',
  python: 'python',
  sh: 'bash',
  bash: 'bash',
  shell: 'bash',
  css: 'css',
  html: 'html',
  xml: 'html',
  sql: 'sql',
}
const keywords = new Set(
  'async await break case catch class const continue debugger default delete do else export extends false finally for from function if import in instanceof interface let new null of return static super switch this throw true try type typeof undefined var void while with yield def elif except False None True lambda pass print raise and or not as assert is async await select from where join insert into update delete create table values order by group limit'.split(
    ' ',
  ),
)
// One bounded scan; unmatched source stays ordinary React text.
const tokenPattern =
  /\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*|#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_$][\w$]*\b/g
function highlighted(code: string, language: string): ReactNode {
  if (!language || code.length > 30_000) return code
  const nodes: ReactNode[] = []
  let offset = 0
  for (const match of code.matchAll(tokenPattern)) {
    const index = match.index
    const value = match[0]
    nodes.push(code.slice(offset, index))
    const comment =
      value.startsWith('/*') ||
      value.startsWith('//') ||
      (value.startsWith('#') && ['python', 'bash'].includes(language))
    const kind = comment
      ? 'comment'
      : /^["'`]/.test(value)
        ? 'string'
        : /^\d/.test(value)
          ? 'number'
          : keywords.has(value) ||
              (language === 'sql' && keywords.has(value.toLowerCase()))
            ? 'keyword'
            : null
    nodes.push(
      kind ? (
        <span key={index} className={`syntax-${kind}`}>
          {value}
        </span>
      ) : (
        value
      ),
    )
    offset = index + value.length
  }
  nodes.push(code.slice(offset))
  return nodes
}
export const CodeBlock = memo(function CodeBlock({
  code,
  language = '',
}: {
  code: string
  language?: string
}) {
  const normalized = languages[language.toLowerCase()] ?? ''
  return (
    <div className="code-block">
      <div className="code-toolbar">
        <span>{normalized || 'Plain text'}</span>
        <CopyButton text={code} label="Copy code" />
      </div>
      <pre tabIndex={0} aria-label={`${normalized || 'Plain text'} code`}>
        <code>{highlighted(code, normalized)}</code>
      </pre>
    </div>
  )
})
