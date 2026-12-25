import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Api } from '../api/types'
import { compress } from '../lib/util'
import { Icon } from './icons'

export interface Ctx {
  api: Api
  groupId: string
  userId: string
  /** Runs this group. */
  admin: boolean
  /** Bumps whenever something changed, so screens reload. */
  version: number
  refresh: () => Promise<void>
}
export const AppContext = createContext<Ctx>(null!)
export const useApp = () => useContext(AppContext)

const cache = new Map<string, unknown>()
export const clearCache = () => cache.clear()

/** With a key, the last result shows at once while a fresh one loads. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[], key?: string) {
  const [data, setData] = useState<T | undefined>(() => (key ? cache.get(key) as T : undefined))
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const latest = useRef(0)
  useEffect(() => {
    const id = ++latest.current
    load().then(
      (d) => { if (id === latest.current) { if (key) cache.set(key, d); setData(d); setError('') } },
      (e) => { if (id === latest.current) setError(e.message) },
    )
  }, [...deps, attempt])
  return { data, error, retry: () => setAttempt((a) => a + 1) }
}

export function Loading({ error, retry }: { error?: string; retry?: () => void }) {
  if (!error) {
    return <div className="skeleton" role="status" aria-label="Loading"><i /><i /><i /><i /></div>
  }
  return (
    <div className="card center">
      <p className="error">{error}</p>
      <button onClick={retry}>Retry</button>
    </div>
  )
}

/** Run an action once at a time, show its error, then reload. */
export function useAction() {
  const { refresh } = useApp()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = useCallback(async (action: () => Promise<any>) => {
    setBusy(true)
    setError('')
    try {
      const result = await action()
      if (result && result.ok === false) setError(result.reason)
      await refresh()
      return result?.ok !== false
    } catch (e: any) {
      setError(e.message)
      return false
    } finally {
      setBusy(false)
    }
  }, [refresh])
  return { busy, error, run }
}

export const ErrorText = ({ children }: { children?: string }) =>
  children ? <p className="error" role="alert">{children}</p> : null

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>
}

export function PhotoInput({ onPhoto, label = 'Add photo', disabled }:
  { onPhoto: (photo: Blob) => void; label?: string; disabled?: boolean }) {
  const [error, setError] = useState('')
  return (
    <>
      <label className={`button ghost ${disabled ? 'disabled' : ''}`}>
        <Icon name="camera" /> {label}
        <input type="file" accept="image/*" hidden disabled={disabled} onChange={async (e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          try { setError(''); onPhoto(await compress(file)) } catch (err: any) { setError(err.message) }
        }} />
      </label>
      <ErrorText>{error}</ErrorText>
    </>
  )
}

export function Photo({ path }: { path: string }) {
  const { api } = useApp()
  const { data, error, retry } = useLoad(() => api.proofUrl(path), [path])
  if (error) return <p className="muted">The photo did not load. <button className="link" onClick={retry}>Try again</button></p>
  if (data === null) return <p className="muted">Photo expired</p>
  return data ? <img className="proof" src={data} alt="Proof photo" /> : null
}
