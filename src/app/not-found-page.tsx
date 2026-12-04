import { Link } from 'react-router'
import { Button } from '@/components/ui/button'

export function NotFoundPage() {
  return (
    <section className="empty-page">
      <p className="page-code">404</p>
      <h1>Page not found</h1>
      <p>
        This page or conversation is no longer available. Choose a saved chat or
        return to your workspace.
      </p>
      <Button asChild>
        <Link to="/">Back to workspace</Link>
      </Button>
    </section>
  )
}
