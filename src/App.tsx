import { useCallback, useEffect, useState } from 'react'
import { createApi } from './api'
import type { DemoApi } from './api/demo'
import { FRIENDS } from './api/friends'
import type { Api, Home } from './api/types'
import { Icon } from './components/icons'
import { AppContext, clearCache, Loading } from './components/ui'
import { disablePush, resyncPush } from './lib/push'
import { Feed } from './screens/Feed'
import { Me } from './screens/Me'
import { JoinOrCreate, ProfileForm } from './screens/Onboarding'
import { Penalties } from './screens/Penalties'
import { Ranks } from './screens/Ranks'
import { Today } from './screens/Today'
import { Welcome } from './screens/Welcome'

const TABS = [
  ['today', 'Today'], ['penalties', 'Penalties'], ['feed', 'Feed'], ['ranks', 'Ranks'], ['me', 'Me'],
] as const

function useHash() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const on = () => setHash(location.hash)
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return hash.replace(/^#\/?/, '')
}

export function App() {
  const [api, setApi] = useState<Api>()
  const [userId, setUserId] = useState<string | null>()
  const [home, setHome] = useState<Home>()
  const [groupId, setGroupId] = useState(localStorage.getItem('squad-group') ?? '')
  const [version, setVersion] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const route = useHash()
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(navigator.onLine)
    addEventListener('online', on)
    addEventListener('offline', on)
    return () => { removeEventListener('online', on); removeEventListener('offline', on) }
  }, [])
  const tab = TABS.find(([id]) => id === route)?.[0] ?? 'today'
  const [invite, setInvite] = useState(() => location.hash.match(/#\/join\/(\w+)/)?.[1])

  const start = useCallback(() => {
    setError('')
    createApi().then(async (a) => { setApi(a); setUserId(await a.session()) }).catch((e) => setError(e.message))
  }, [])
  useEffect(start, [start])

  const refresh = useCallback(async () => {
    if (!api || !userId) return
    // open_app is the daily check-in; it also applies anything that has become due.
    await api.rpc<Home>('open_app').then(
      (h) => { setHome(h); setVersion((v) => v + 1); setError('') },
      (e) => setError(e.message),
    )
  }, [api, userId])

  // Also runs when the connection comes back, to catch up at once. Not in the background: that is no check-in.
  useEffect(() => { if (online && document.visibilityState === 'visible') refresh() }, [refresh, online])
  // Also covers a session the server ended. Without this the app is stuck on "permission denied" until restarted.
  useEffect(() => api?.onSignedOut(() => {
    clearCache()
    setHome(undefined)
    setError('')
    setNotice('You were signed out. Sign in to carry on.')
    setUserId(null)
  }), [api])
  const known = !!home?.profile
  // Once per sign-in, using the groups already loaded.
  useEffect(() => { if (api && known) api.deleteOldProofs(home.groups.map((g) => g.id)).catch(() => {}) }, [api, userId, known])
  useEffect(() => { if (api && known && !api.demo) resyncPush(api).catch(() => {}) }, [api, userId, known])
  useEffect(() => {
    const on = () => { if (document.visibilityState === 'visible') refresh() }
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [refresh])

  const group = home?.groups.find((g) => g.id === groupId) ?? home?.groups[0]

  // Live updates: a friend's action reloads the screen (bursts are merged).
  useEffect(() => {
    if (!api || !group) return
    let timer: ReturnType<typeof setTimeout>
    const stop = api.subscribe(group.id, () => {
      clearTimeout(timer)
      timer = setTimeout(() => setVersion((v) => v + 1), 300)
    })
    return () => { clearTimeout(timer); stop() }
  }, [api, group?.id])

  function selectGroup(id: string) {
    localStorage.setItem('squad-group', id)
    setGroupId(id)
    setInvite(undefined)
    location.hash = '#/today'
  }
  async function signOut() {
    await disablePush(api!).catch(() => {}) // the next person on this phone must not get your reminders
    await api!.signOut()
    clearCache()
    setHome(undefined)
    setNotice('')
    setUserId(await api!.session())
  }

  if (!api || userId === undefined) {
    return (
      <main>
        <Loading error={error} retry={start} />
        {!window.SQUAD_CONFIG?.supabaseUrl && <p className="muted center">The demo can take a few seconds to set up the first time.</p>}
      </main>
    )
  }
  if (!userId) return <Welcome api={api} notice={notice} invited={!!invite} onDone={async () => { setNotice(''); setUserId(await api.session()) }} />
  if (!home) return <main><Loading error={error} retry={refresh} /></main>

  if (!home.profile) {
    return <main><h1>Who are you?</h1><ProfileForm api={api} profile={null} onDone={refresh} /></main>
  }
  if (!group || invite) {
    return (
      <main>
        <h1>Find your squad</h1>
        <JoinOrCreate api={api} code={invite} onDone={async (id) => { await refresh(); selectGroup(id) }} />
        {group
          ? <button className="link" onClick={() => selectGroup(group.id)}>Not now</button>
          : <button className="link" onClick={signOut}>Sign out</button>}
      </main>
    )
  }

  const demo = api.demo ? (api as DemoApi) : null
  return (
    <AppContext.Provider value={{ api, groupId: group.id, userId, admin: group.role === 'admin', version, refresh }}>
      {demo && (
        <div className="demo" role="region" aria-label="Demo controls">
          <span>Demo</span>
          <select aria-label="Demo friend" value={userId} onChange={(e) => {
            demo.switchTo(e.target.value)
            setHome(undefined)
            setUserId(e.target.value)
          }}>
            {FRIENDS.map((f) => <option key={f.id} value={f.id}>{f.emoji} {f.name}</option>)}
          </select>
          <button className="small" onClick={async () => { await demo.skipDay(); await refresh() }}>Skip a day</button>
          <button className="small" onClick={() => { if (confirm('Start the demo again?')) { clearCache(); demo.reset() } }}>Reset</button>
        </div>
      )}
      <header className="row between">
        {home.groups.length > 1 ? (
          <select aria-label="Group" value={group.id} onChange={(e) => selectGroup(e.target.value)}>
            {home.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        ) : <strong>{group.name}</strong>}
        <span>{home.profile.emoji} {home.profile.name}</span>
      </header>
      {!online && <p className="offline" role="status">You're offline. Changes won't save until you're back.</p>}
      {error && online && <p className="error center">{error} <button className="link" onClick={refresh}>Retry</button></p>}
      <main key={`${group.id}-${userId}`}>
        {tab === 'today' && <Today />}
        {tab === 'penalties' && <Penalties />}
        {tab === 'feed' && <Feed />}
        {tab === 'ranks' && <Ranks />}
        {tab === 'me' && <Me profile={home.profile} onSwitch={selectGroup} onSignOut={signOut} />}
      </main>
      <nav>
        {TABS.map(([id, label]) => (
          <a key={id} href={`#/${id}`} aria-current={tab === id ? 'page' : undefined}>
            <Icon name={id} />{label}
            {id === 'penalties' && group.needs > 0 && <b className="count">{group.needs}</b>}
          </a>
        ))}
      </nav>
    </AppContext.Provider>
  )
}
