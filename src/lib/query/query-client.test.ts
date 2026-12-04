import { describe, expect, it, vi } from 'vitest'
import { createQueryClient } from '@/lib/query/query-client'

describe('query client', () => {
  it('reuses fresh data rather than repeating a request', async () => {
    const client = createQueryClient()
    const queryFn = vi.fn().mockResolvedValue(['model-a'])
    try {
      const options = { queryKey: ['models'], queryFn }
      await expect(client.fetchQuery(options)).resolves.toEqual(['model-a'])
      await expect(client.fetchQuery(options)).resolves.toEqual(['model-a'])
      expect(queryFn).toHaveBeenCalledTimes(1)
    } finally {
      client.clear()
    }
  })

  it('does not share cached data between client instances', () => {
    const first = createQueryClient()
    const second = createQueryClient()
    try {
      first.setQueryData(['models'], ['model-a'])
      expect(second.getQueryData(['models'])).toBeUndefined()
      expect(first.getDefaultOptions().mutations?.retry).toBe(false)
    } finally {
      first.clear()
      second.clear()
    }
  })
})
