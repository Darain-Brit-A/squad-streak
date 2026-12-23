const NAME = 'squad-photos' // sw.js keeps this cache when it clears old app versions
const KEEP = 300

const shown = new Map<string, string>()

type Store = Pick<Cache, 'match' | 'put' | 'keys' | 'delete'>

/** A proof photo never changes, so each phone downloads it once. `download` returns null if the photo is gone. */
export async function savedPhoto(store: Store | null, path: string, download: () => Promise<Blob | null>) {
  const key = `/photo/${path}`
  const hit = await store?.match(key)
  if (hit) return hit.blob()
  const photo = await download()
  if (photo && store) {
    // A full disk must not hide the photo.
    await store.put(key, new Response(photo)).catch(() => {})
    const keys = await store.keys()
    for (const old of keys.slice(0, Math.max(0, keys.length - KEEP))) await store.delete(old)
  }
  return photo
}

export async function photoUrl(path: string, download: () => Promise<Blob | null>) {
  const known = shown.get(path)
  if (known) return known
  const store = 'caches' in window ? await caches.open(NAME).catch(() => null) : null
  const photo = await savedPhoto(store, path, download)
  if (!photo) return null
  const url = URL.createObjectURL(photo)
  shown.set(path, url)
  return url
}

/** On sign-out: the next person on this phone must not find the group's photos. */
export async function forgetPhotos() {
  shown.forEach((url) => URL.revokeObjectURL(url))
  shown.clear()
  if ('caches' in window) await caches.delete(NAME).catch(() => {})
}
