import { beforeEach, describe, expect, test, vi } from 'vitest'

const rpc = vi.fn(async () => ({ data: null, error: null }))
const list = vi.fn(async (_folder: string) => ({ data: [{ name: 'old.jpg', created_at: '2000-01-01' }] }))
const remove = vi.fn(async (_paths: string[]) => ({ error: null }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    rpc,
    auth: { getSession: async () => ({ data: { session: { user: { id: 'me' } } } }) },
    storage: { from: () => ({ list, remove }) },
  }),
}))

import { supabaseApi } from '../src/api/supabase'

describe('photo clean-up', () => {
  beforeEach(() => vi.clearAllMocks())

  // open_app is the daily check-in, and this runs even when the app loads in the background.
  test('removes old photos without checking the person in', async () => {
    await supabaseApi('url', 'key').deleteOldProofs(['g1'])
    expect(remove).toHaveBeenCalledWith(['g1/me/old.jpg'])
    expect(rpc).not.toHaveBeenCalled()
  })
})
