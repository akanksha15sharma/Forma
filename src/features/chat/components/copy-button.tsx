import { useEffect, useRef, useState } from 'react'

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'error'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      clearTimeout(timer.current)
    }
  }, [])
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      if (!mounted.current) return
      setStatus('copied')
    } catch {
      if (!mounted.current) return
      setStatus('error')
    }
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setStatus('idle'), 2500)
  }
  return (
    <span className="copy-control">
      <button
        type="button"
        className="message-action"
        aria-label={label}
        disabled={!text}
        onClick={() => {
          void copy()
        }}
      >
        {status === 'copied' ? 'Copied' : label}
      </button>
      <span
        role={status === 'idle' ? undefined : 'status'}
        aria-live="polite"
        className={status === 'error' ? 'copy-error' : 'sr-only'}
      >
        {status === 'error'
          ? 'Copy failed. Select and copy the text manually.'
          : status === 'copied'
            ? `${label} copied to clipboard.`
            : ''}
      </span>
    </span>
  )
}
