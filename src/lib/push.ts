import type { Api } from '../api/types'

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

export const isIos = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

async function worker() {
  await navigator.serviceWorker.register('./sw.js')
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('Notifications could not start. Reload the page and try again.')), 10000))
  return Promise.race([navigator.serviceWorker.ready, timeout])
}

export async function currentSubscription() {
  if (!pushSupported()) return null
  const registration = await navigator.serviceWorker.getRegistration()
  return (await registration?.pushManager.getSubscription()) ?? null
}

async function allow() {
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new Error('Notifications are blocked. Allow them for this site in your browser settings.')
  }
}

export async function enablePush(api: Api, publicKey: string) {
  await allow()
  const registration = await worker()
  const key = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  await save(api, subscription)
}

async function save(api: Api, subscription: PushSubscription) {
  const { endpoint, keys } = subscription.toJSON()
  await api.rpc('save_push', { p_endpoint: endpoint, p_p256dh: keys!.p256dh, p_auth: keys!.auth })
}

/** Tells the server about this phone again. Otherwise reminders could show as on here while the server has no record. */
export async function resyncPush(api: Api) {
  const subscription = await currentSubscription()
  if (subscription) await save(api, subscription)
}

export async function disablePush(api: Api) {
  const subscription = await currentSubscription()
  if (!subscription) return
  await api.rpc('delete_push', { p_endpoint: subscription.endpoint })
  await subscription.unsubscribe()
}

/** Shows a notification from this device only, to check that the phone lets them through. */
export async function testNotification() {
  await allow()
  const registration = await worker()
  await registration.showNotification('Squad Streak', { body: 'Notifications work on this phone 🎉', icon: './icon-192.png' })
}
