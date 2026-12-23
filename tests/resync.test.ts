import { afterEach, expect, test, vi } from 'vitest'
import { resyncPush } from '../src/lib/push'

afterEach(() => vi.unstubAllGlobals())
test('a phone with reminders on registers itself again; one without does nothing', async () => {
  let subscription: unknown = { toJSON: () => ({ endpoint: 'https://push', keys: { p256dh: 'k', auth: 'a' } }) }
  const getRegistration = async () => ({ pushManager: { getSubscription: async () => subscription } })
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration } })
  vi.stubGlobal('window', { PushManager: 1, Notification: 1 })
  const rpc = vi.fn(async () => {})
  await resyncPush({ rpc } as any)
  expect(rpc).toHaveBeenCalledExactlyOnceWith('save_push', { p_endpoint: 'https://push', p_p256dh: 'k', p_auth: 'a' })
  subscription = null
  await resyncPush({ rpc } as any)
  expect(rpc).toHaveBeenCalledOnce()
})
