import { useState, type FormEvent } from 'react'
import type { Api, Profile } from '../api/types'
import { ErrorText, Field } from '../components/ui'

export const AVATARS = ['🦊', '🐼', '🐯', '🦁', '🐸', '🐵', '🦄', '🐙', '🐧', '🦉', '🐺', '🙂']

export function ProfileForm({ api, profile, onDone }: { api: Api; profile: Profile | null; onDone: () => void }) {
  const [emoji, setEmoji] = useState(profile?.emoji ?? AVATARS[0])
  const [error, setError] = useState('')
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const name = String(new FormData(e.currentTarget).get('name'))
    try {
      await api.rpc('save_profile', { p_name: name, p_emoji: emoji })
      onDone()
    } catch (err: any) {
      setError(err.message)
    }
  }
  return (
    <form onSubmit={submit} className="card">
      <Field label="Your name"><input name="name" defaultValue={profile?.name} maxLength={30} required /></Field>
      <div className="chips" role="radiogroup" aria-label="Avatar">
        {AVATARS.map((a) => (
          <button type="button" key={a} role="radio" aria-checked={a === emoji}
            className={`chip ${a === emoji ? 'on' : ''}`} onClick={() => setEmoji(a)}>{a}</button>
        ))}
      </div>
      <ErrorText>{error}</ErrorText>
      <button>Save</button>
    </form>
  )
}

export function JoinOrCreate({ api, code, onDone }: { api: Api; code?: string; onDone: (groupId: string) => void }) {
  const [error, setError] = useState('')
  async function run(action: () => Promise<void>) {
    setError('')
    try { await action() } catch (err: any) { setError(err.message) }
  }
  return (
    <>
      <form className="card" onSubmit={(e) => {
        e.preventDefault()
        const value = String(new FormData(e.currentTarget).get('code'))
        run(async () => {
          const r = await api.rpc('join_group', { p_code: value })
          if (r.ok) onDone(r.group_id)
          else setError(r.reason)
        })
      }}>
        <h2>Join your friends</h2>
        <Field label="Invite code">
          <input name="code" defaultValue={code} required autoCapitalize="characters" autoCorrect="off" />
        </Field>
        <button>Join group</button>
      </form>
      <form className="card" onSubmit={(e) => {
        e.preventDefault()
        const name = String(new FormData(e.currentTarget).get('name'))
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
        run(async () => onDone(await api.rpc('create_group', { p_name: name, p_timezone: zone })))
      }}>
        <h2>Or start a group</h2>
        <Field label="Group name"><input name="name" maxLength={40} required /></Field>
        <button>Create group</button>
        <p className="muted">Days end at midnight in your current timezone.</p>
      </form>
      <ErrorText>{error}</ErrorText>
    </>
  )
}
