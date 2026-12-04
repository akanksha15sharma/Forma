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
export const CodeBlock = memo(function CodeBlock({
  code,
  language = '',
  children,
}: {
  code: string
  language?: string
  children: ReactNode
}) {
  const normalized = languages[language.toLowerCase()] ?? ''
  return (
    <div className="code-block">
      <div className="code-toolbar">
        <span>{normalized || 'Plain text'}</span>
        <CopyButton text={code} label="Copy code" />
      </div>
      <pre tabIndex={0} aria-label={`${normalized || 'Plain text'} code`}>
        {children}
      </pre>
    </div>
  )
})
