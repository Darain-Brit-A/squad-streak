import { expect, test } from 'vitest'
import { loadFeed } from '../src/lib/feed'

// A feed of events numbered total..1, served 30 at a time like get_feed.
const server = (total: number) => ({
  rpc: async (_name: string, args?: Record<string, unknown>) => {
    const top = Math.min(total, Number(args?.p_before ?? total + 1) - 1)
    return Array.from({ length: Math.min(30, top) }, (_, i) => ({ id: top - i })) as any
  },
})

test('every loaded page is read again, so nothing goes missing or stale', async () => {
  const two = await loadFeed(server(75), 'g', 2)
  expect(two.events.map((e) => e.id)).toEqual(Array.from({ length: 60 }, (_, i) => 75 - i))
  expect(two.more).toBe(true)

  const all = await loadFeed(server(75), 'g', 3)
  expect(all.events).toHaveLength(75)
  expect(all.more).toBe(false)
})
