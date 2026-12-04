import { cn } from '@/lib/utils'

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 40 40"
      className={cn('size-9 shrink-0', className)}
      fill="none"
    >
      <path d="M20 20C5 20 5 3 14 5c6 1 6 9 6 15Z" fill="currentColor" />
      <path
        d="M20 20C20 5 37 5 35 14c-1 6-9 6-15 6Z"
        fill="currentColor"
        opacity=".8"
      />
      <path
        d="M20 20c15 0 15 17 6 15-6-1-6-9-6-15Z"
        fill="currentColor"
        opacity=".6"
      />
      <path
        d="M20 20c0 15-17 15-15 6 1-6 9-6 15-6Z"
        fill="currentColor"
        opacity=".4"
      />
    </svg>
  )
}
