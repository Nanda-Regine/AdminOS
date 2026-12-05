import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { ChannelList } from '@/lib/hub'
import { useMe } from '@/hooks/useMe'

/** One shared query for the chat list and the tab badge. Never written to disk. */
export function useHubChannels(refetchInterval: number | false) {
  const { data: me } = useMe()
  return useQuery({
    queryKey: ['hub', me?.user.id],
    queryFn: () => api.get<ChannelList>('/api/hub/channels'),
    enabled: Boolean(me) && me?.role !== 'client',
    staleTime: 10_000,
    refetchInterval,
  })
}
