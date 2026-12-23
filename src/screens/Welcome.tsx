import { useState, type FormEvent } from 'react'
import type { Api } from '../api/types'
import { ErrorText, Field } from '../components/ui'

export function Welcome({ api, notice, invited, onDone }: { api: Api; notice?: string; invited?: boolean; onDone: () => void }) {
  const [signUp, setSignUp] = useState(!!invited)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const email = String(form.get('email'))
    const password = String(form.get('password'))
    setBusy(true)
    setError('')
    try {
      await (signUp ? api.signUp(email, password) : api.signIn(email, password))
      onDone()
    } catch (err: any) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="welcome">
      <div className="start" aria-hidden />
      <h1>Squad Streak</h1>
      <p className="muted">Keep up with your friends. Miss a day and they pick your penalty.</p>
      {invited && <p><strong>Your friends saved you a lane.</strong> Create an account, then join their group.</p>}
      {notice && <p role="status"><strong>{notice}</strong></p>}
      <form onSubmit={submit} className="card">
        <Field label="Email"><input name="email" type="email" autoComplete="email" required /></Field>
        <Field label="Password">
          <input name="password" type="password" minLength={8} required
            autoComplete={signUp ? 'new-password' : 'current-password'} />
        </Field>
        <ErrorText>{error}</ErrorText>
        <button disabled={busy}>{signUp ? 'Create account' : 'Sign in'}</button>
        <button type="button" className="link" onClick={() => setSignUp(!signUp)}>
          {signUp ? 'I already have an account' : 'New here? Create an account'}
        </button>
      </form>
      <p className="muted center">Forgot your password? Ask whoever set up the app to reset it.</p>
    </main>
  )
}
