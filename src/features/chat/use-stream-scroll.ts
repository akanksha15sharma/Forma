import { useCallback, useEffect, useRef, useState } from 'react'

export function useStreamScroll(
  content: string,
  messageCount: number,
  latestUserId?: string,
) {
  const threadRef = useRef<HTMLElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const previousUser = useRef(latestUserId)
  const [showJump, setShowJump] = useState(false)
  const scrollToLatest = useCallback(() => {
    follow.current = true
    setShowJump(false)
    bottomRef.current?.scrollIntoView({ behavior: 'instant', block: 'end' })
  }, [])
  useEffect(() => {
    const area = threadRef.current?.closest('.chat-scroll-area')
    if (!area) return
    const scroll = () => {
      const nearBottom =
        area.scrollHeight - area.scrollTop - area.clientHeight < 96
      follow.current = nearBottom
      setShowJump(!nearBottom)
    }
    area.addEventListener('scroll', scroll, { passive: true })
    bottomRef.current?.scrollIntoView({ behavior: 'instant', block: 'end' })
    return () => area.removeEventListener('scroll', scroll)
  }, [])
  useEffect(() => {
    if (previousUser.current !== latestUserId) {
      follow.current = true
      previousUser.current = latestUserId
    }
    if (follow.current)
      bottomRef.current?.scrollIntoView({ behavior: 'instant', block: 'end' })
  }, [content, messageCount, latestUserId])
  return { threadRef, bottomRef, showJump, scrollToLatest }
}
