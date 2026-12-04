import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { openRouterClient } from '@/lib/ai/openrouter'
import { useConnection } from '@/features/connection/use-connection'

export function useModels() {
  const connection = useConnection()
  const queryClient = useQueryClient()
  useEffect(() => {
    queryClient.removeQueries({
      queryKey: ['openrouter', 'models'],
      predicate: (query) => query.queryKey[2] !== connection.epoch,
    })
  }, [connection.epoch, queryClient])
  return useQuery({
    queryKey: ['openrouter', 'models', connection.epoch],
    queryFn: ({ signal }) => openRouterClient.listModels(signal),
    enabled: connection.status === 'connected',
    retry: false,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  })
}
