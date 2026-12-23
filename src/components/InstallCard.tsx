import { useEffect, useState } from 'react'
import { isIos } from '../lib/push'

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
  if (installed || hidden || (!ready && !isIos())) return null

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
