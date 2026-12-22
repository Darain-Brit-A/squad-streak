import { useEffect, useState } from 'react'
import { ErrorText, useApp } from '../components/ui'
import { currentSubscription, disablePush, enablePush, isIos, pushSupported, testNotification } from '../lib/push'

export function Reminders() {
  const { api } = useApp()
  const publicKey = window.SQUAD_CONFIG?.vapidPublicKey
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { currentSubscription().then((s) => setOn(!!s), () => {}) }, [])

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await action()
      setOn(!!(await currentSubscription()))
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <h2>Reminders</h2>
      <div className="card">
        <p className="muted">
          At 7 pm and 10 pm if you still have something to do, and when a penalty needs you. Nothing at night.
        </p>
        {!pushSupported() ? (
          <p>{isIos()
            ? 'On iPhone, first add this app to your Home Screen (Share, then “Add to Home Screen”), then open it from there.'
            : 'This browser cannot show notifications.'}</p>
        ) : (
          <>
            {api.demo || !publicKey
              ? <p className="muted">{api.demo ? 'Real reminders start once the app is connected to Supabase.' : 'The group owner has not set up reminders yet.'}</p>
              : (
                <button disabled={busy} className={on ? 'ghost' : ''}
                  onClick={() => run(() => on ? disablePush(api) : enablePush(api, publicKey))}>
                  {on ? 'Turn reminders off' : '🔔 Turn on reminders'}
                </button>
              )}
            <button className="ghost" disabled={busy} onClick={() => run(testNotification)}>Send a test notification</button>
          </>
        )}
        <ErrorText>{error}</ErrorText>
      </div>
    </>
  )
}
