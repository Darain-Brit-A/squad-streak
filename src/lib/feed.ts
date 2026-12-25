import type { Api, FeedEvent } from '../api/types'

/** The newest `pages` pages of the feed, all read now. */
export async function loadFeed(api: Pick<Api, 'rpc'>, groupId: string, pages: number) {
  let events: FeedEvent[] = []
  let more = true
  for (let i = 0; i < pages && more; i++) {
    const page = await api.rpc<FeedEvent[]>('get_feed', { p_group: groupId, p_before: events.at(-1)?.id })
    events = [...events, ...page]
    more = page.length === 30
  }
  return { events, more }
}
