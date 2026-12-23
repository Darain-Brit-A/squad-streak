import { useEffect, useState } from 'react'
import { currentSubscription, enablePush, isIos, pushSupported } from '../lib/push'
import { ErrorText, useApp } from './ui'

// Chrome offers installing once, early, so the event is caught as soon as the app loads.
let offer: any
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  offer = e
  dispatchEvent(new Event('installable'))
})

const KEY = 'squad-install-hidden'

export function InstallCard() {
  const [ready, setReady] = useState(!!offer)
  const [hidden, setHidden] = useState(() => !!localStorage.getItem(KEY))
  useEffect(() => {
    const on = () => setReady(true)
    addEventListener('installable', on)
    return () => removeEventListener('installable', on)
  }, [])
  const installed = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone
  if (installed || hidden || (!ready && !isIos())) return <ReminderCard />

  const hide = () => { localStorage.setItem(KEY, '1'); setHidden(true) }
  return (
    <div className="card install">
      <strong>Put Squad Streak on your home screen</strong>
      {!ready && <p className="muted">In Safari, tap Share, then “Add to Home Screen”.</p>}
      <div className="row">
        {ready && <button className="grow" onClick={async () => { offer.prompt(); await offer.userChoice; hide() }}>Install</button>}
        <button className="ghost" onClick={hide}>Not now</button>
      </div>
    </div>
  )
}

const ASKED = 'squad-reminders-hidden'

/** Offered on Today because few people look for it under Me. Gone once reminders are on, refused or put off. */
function ReminderCard() {
  const { api } = useApp()
  const publicKey = window.SQUAD_CONFIG?.vapidPublicKey
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (api.demo || !publicKey || !pushSupported() || Notification.permission === 'denied' || localStorage.getItem(ASKED)) return
    currentSubscription().then((s) => setShow(!s), () => {})
  }, [api, publicKey])
  if (!show) return null

  async function turnOn() {
    setBusy(true)
    setError('')
    try { await enablePush(api, publicKey!); setShow(false) } catch (e: any) { setError(e.message) } finally { setBusy(false) }
  }
  return (
    <div className="card install">
      <strong>Get a nudge before you miss a day</strong>
      <p className="muted">At 7 pm and 10 pm if something is left, and when a penalty needs you.</p>
      <ErrorText>{error}</ErrorText>
      <div className="row">
        <button className="grow" disabled={busy} onClick={turnOn}>Turn on reminders</button>
        <button className="ghost" onClick={() => { localStorage.setItem(ASKED, '1'); setShow(false) }}>Not now</button>
      </div>
    </div>
  )
}
