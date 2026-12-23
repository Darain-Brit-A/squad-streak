import { expect, test } from 'vitest'
import { savedPhoto } from '../src/lib/photos'

function store() {
  const kept = new Map<string, Response>()
  return {
    kept,
    match: async (key: any) => kept.get(key)?.clone(),
    put: async (key: any, response: Response) => void kept.set(key, response),
    keys: async () => [...kept.keys()] as any,
    delete: async (key: any) => kept.delete(key),
  }
}

test('a photo is downloaded once and then kept on the phone', async () => {
  const s = store()
  let downloads = 0
  const get = () => savedPhoto(s, 'g/u/a.jpg', async () => { downloads++; return new Blob(['jpeg']) })
  await get()
  expect(await (await get())!.text()).toBe('jpeg')
  expect(downloads).toBe(1)
})

test('a missing photo or a failed download is not remembered, and old ones make room', async () => {
  const s = store()
  expect(await savedPhoto(s, 'gone', async () => null)).toBeNull()
  await expect(savedPhoto(s, 'down', async () => { throw new Error('offline') })).rejects.toThrow('offline')
  expect(s.kept.size).toBe(0)
  for (let i = 0; i < 305; i++) await savedPhoto(s, `p${i}`, async () => new Blob(['x']))
  expect(s.kept.size).toBe(300)
  expect(s.kept.has('/photo/p0')).toBe(false)
})
