import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ErrorBoundary } from '@/app/error-boundary'

it('offers recovery after a rendering failure without showing internal error details', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  function BrokenPage(): never {
    throw new Error('Internal rendering detail')
  }
  render(
    <ErrorBoundary>
      <BrokenPage />
    </ErrorBoundary>,
  )
  expect(
    screen.getByRole('heading', { name: 'The workspace stopped responding' }),
  ).toBeInTheDocument()
  expect(screen.getByRole('alert')).not.toHaveTextContent(
    'Internal rendering detail',
  )
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Saved conversations remain on this device',
  )
  expect(
    screen.getByRole('link', { name: 'Reload application' }),
  ).toHaveAttribute('href', '/')
})
