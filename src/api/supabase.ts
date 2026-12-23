import { createClient } from '@supabase/supabase-js'
import { plainError } from '../lib/errors'
import { forgetPhotos, photoUrl } from '../lib/photos'
import type { Api } from './types'

export function supabaseApi(url: string, key: string): Api {
  const client = createClient(url, key, { auth: { detectSessionInUrl: false } })

  const fail = (error: { message: string; status?: number } | null) => {
    if (!error) return
    if (error.status === 429) throw new Error('Too many tries. Wait a few minutes.')
    throw new Error(plainError(error.message))
  }
  const uid = async () => (await client.auth.getSession()).data.session?.user.id ?? null

  return {
    demo: false,
    now: () => Date.now(),
    session: uid,
    async signUp(email, password) {
      const { data, error } = await client.auth.signUp({ email, password })
      fail(error)
      if (!data.session) throw new Error('Account created, but the owner must turn off "Confirm email" in Supabase.')
    },
    async signIn(email, password) {
      fail((await client.auth.signInWithPassword({ email, password })).error)
    },
    async signOut() {
      // This phone only: the default would sign out every other device as well.
      fail((await client.auth.signOut({ scope: 'local' })).error)
    },
    onSignedOut(callback) {
      const { data } = client.auth.onAuthStateChange((event) => {
        if (event !== 'SIGNED_OUT') return
        void forgetPhotos()
        callback()
      })
      return () => data.subscription.unsubscribe()
    },
    async changePassword(password) {
      fail((await client.auth.updateUser({ password })).error)
    },
    async rpc(name, args) {
      const { data, error } = await client.rpc(name, args)
      fail(error)
      return data as any
    },
    async uploadProof(groupId, photo) {
      const path = `${groupId}/${await uid()}/${crypto.randomUUID()}.jpg`
      fail((await client.storage.from('proofs').upload(path, photo, { contentType: 'image/jpeg' })).error)
      return path
    },
    proofUrl: (path) => photoUrl(path, async () => {
      const { data, error } = await client.storage.from('proofs').download(path)
      if (error && (error as { statusCode?: string }).statusCode === '404') return null
      fail(error)
      return data
    }),
    async deleteProof(path) {
      fail((await client.storage.from('proofs').remove([path])).error)
    },
    async deleteOldProofs() {
      const me = await uid()
      const { data: home } = await client.rpc('open_app')
      for (const group of home?.groups ?? []) {
        const folder = `${group.id}/${me}`
        const { data } = await client.storage.from('proofs')
          .list(folder, { limit: 100, sortBy: { column: 'created_at', order: 'asc' } })
        const cutoff = Date.now() - 31 * 86400_000
        const old = (data ?? []).filter((f) => f.created_at && Date.parse(f.created_at) < cutoff)
        if (old.length) await client.storage.from('proofs').remove(old.map((f) => `${folder}/${f.name}`))
      }
    },
    subscribe(groupId, onChange) {
      const channel = client
        .channel(`group-${groupId}`)
        .on('postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'events', filter: `group_id=eq.${groupId}` }, onChange)
        .subscribe()
      return () => void client.removeChannel(channel)
    },
  }
}
