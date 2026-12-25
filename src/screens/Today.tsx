import { useEffect, useRef, useState } from 'react'
import type { GroupInfo, Today as Data, TodayTask } from '../api/types'
import { ErrorText, Loading, Photo, PhotoInput, useAction, useApp, useLoad } from '../components/ui'
import { Track } from '../components/Track'
import { InstallCard } from '../components/InstallCard'
import { clockSkew, msLeft, settleTaps, type Taps } from '../lib/lap'
import { appUrl, share, timeLeft } from '../lib/util'
import { TaskForm } from './TaskForm'

/** The phone's clock, kept fresh: every 20 seconds, at the moment given, and when the app is reopened. */
function usePhoneNow(until?: number) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const on = () => setNow(Date.now())
    const every = setInterval(on, 20_000)
    const once = until === undefined ? undefined : setTimeout(on, Math.max(0, until - Date.now()))
    document.addEventListener('visibilitychange', on)
    return () => { clearInterval(every); clearTimeout(once); document.removeEventListener('visibilitychange', on) }
  }, [until])
  return now
}

export function Today() {
  const { api, groupId, userId, version, refresh } = useApp()
  const { data, error, retry } = useLoad<Data & { skew: number }>(async () => {
    const day = await api.rpc<Data>('get_today', { p_group: groupId })
    return { ...day, skew: clockSkew(day.now, Date.now()) }
  }, [groupId, version], `today:${groupId}:${userId}`)
  const [adding, setAdding] = useState(false)
  const now = usePhoneNow(data && Date.parse(data.ends_at) - data.skew)
  if (!data) return <Loading error={error} retry={retry} />
  // Yesterday's rows must not be tappable: their totals would be saved as today's. Starting the day takes a tap,
  // because loading it is a check-in and a screen left on overnight should not count as one.
  if (msLeft(data.ends_at, data.skew, now) <= 0) return <NewDay onStart={refresh} />
  const open = data.tasks.filter((t) => !t.done).length

  return (
    <>
      <Track members={data.members} me={userId} left={timeLeft(data.ends_at, now + data.skew)} />
      {data.members.length === 1 && <Invite />}
      {data.tasks.length > 0 && !open
        ? <Finished />
        : <h2>{open ? `Your lap: ${open} to go` : 'Your lap'}</h2>}
      <div className="list">
        {data.tasks.map((t) => <TaskRow key={`${t.id}-${t.done}`} task={t} />)}
      </div>
      {!data.tasks.length && !adding && <p className="empty">No tasks yet, so nothing to brag about. Add your first habit.</p>}
      {adding
        ? <TaskForm onClose={() => setAdding(false)} />
        : <button className="ghost wide" onClick={() => setAdding(true)}>Add a task</button>}
      <InstallCard />
    </>
  )
}

function NewDay({ onStart }: { onStart: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  return (
    <>
      <h1>New day, new race</h1>
      <p>Yesterday's lap is closed. Line up for today's.</p>
      <button className="wide" disabled={busy} onClick={async () => { setBusy(true); await onStart(); setBusy(false) }}>
        {busy ? 'Lining up' : "Start today's lap"}
      </button>
    </>
  )
}

function Finished() {
  return (
    <div className="finished-lap">
      <h2>You crossed the line</h2>
      <button className="bib small" onClick={() =>
        share('Done for today. Your move, slowpokes.', appUrl())}>Brag</button>
    </div>
  )
}

/** A race needs company: shown while you are the only one in the group. */
function Invite() {
  const { api, groupId, userId, version } = useApp()
  const { data } = useLoad<GroupInfo>(() => api.rpc('get_group', { p_group: groupId }), [groupId, version], `group:${groupId}:${userId}`)
  if (!data) return null
  return (
    <div className="taunt invite">
      <strong>Nobody to race yet.</strong>
      <button className="bib" onClick={() =>
        share(`Race me on Squad Streak. Code: ${data.code}`, `${appUrl()}#/join/${data.code}`)}>Invite friends</button>
    </div>
  )
}

function TaskRow({ task }: { task: TodayTask }) {
  const { api, groupId, refresh } = useApp()
  const { busy, error, run } = useAction()
  const [taps, setTaps] = useState<Taps>()
  useEffect(() => setTaps((t) => settleTaps(t, Number(task.value))), [task])
  const [tapError, setTapError] = useState('')
  const queue = useRef(Promise.resolve())
  const latest = useRef(0)
  const shown = taps?.total ?? task.value
  const [draft, setDraft] = useState<string>()
  const value = draft ?? (shown ? String(shown) : '')
  const [note, setNote] = useState(task.note)
  const [more, setMore] = useState(false)
  const numeric = task.target !== 1 || !!task.unit
  const countable = numeric && task.target <= 20
  const amount = numeric ? Number(value) : 1

  const log = (n: number, photo?: Blob) => run(async () => {
    const proof = photo ? await api.uploadProof(groupId, photo) : null
    await api.rpc('log_task', { p_task: task.id, p_value: n, p_note: note, p_proof: proof })
  })
  const undo = () => run(async () => {
    await api.rpc('undo_log', { p_task: task.id })
    if (task.proof_path) await api.deleteProof(task.proof_path).catch(() => {}) // tidying up; the undo itself worked
  })
  // The API takes the day's total, so saving each tap in order is safe.
  const bump = () => {
    const n = shown + 1
    setTaps({ total: n, saved: false })
    setDraft(undefined)
    setTapError('')
    navigator.vibrate?.(n >= task.target ? [20, 40, 20] : 10)
    latest.current = n
    queue.current = queue.current.then(async () => {
      try {
        await api.rpc('log_task', { p_task: task.id, p_value: n, p_note: note, p_proof: null })
        if (latest.current !== n) return
        await refresh()
        // From here on, whatever loads next is the truth.
        setTaps((t) => (t?.total === n ? { ...t, saved: true } : t))
      } catch (e: any) {
        setTaps(undefined)
        setTapError(e.message)
      }
    })
  }
  const done = task.done || (!task.proof_required && shown >= task.target && !!taps)

  // A tap that would finish a photo task has to go through the photo button instead.
  const needsPhoto = task.proof_required && !task.proof_path
  const stepFinishes = needsPhoto && shown + 1 >= task.target
  const typed = !!draft && Number(draft) !== shown
  const photoAmount = !numeric ? 1 : typed || !countable ? Number(value) : stepFinishes ? task.target : shown
  const open = task.proof_required || more

  return (
    <div className={`task ${done ? 'done' : ''}`}>
      <div className="row">
        <span className="avatar" aria-hidden>{task.emoji}</span>
        <div className="grow">
          <strong>{task.title}</strong>
          <div className="muted">
            {numeric ? `${shown} of ${task.target} ${task.unit}` : done ? 'Done' : 'Not done'}
            {task.group ? ', everyone' : ''}{task.proof_required ? ', photo needed' : ''}{task.free && !done ? '. Free today, counts from tomorrow' : ''}
          </div>
        </div>
        {done
          ? <button className="ghost small" disabled={busy || !!taps} onClick={undo}>Undo</button>
          : countable && !stepFinishes
            ? <button className="go" disabled={busy} aria-label={`+1 ${task.title}`} onClick={bump}>+1</button>
            : !numeric && !needsPhoto && <button className="go" disabled={busy} onClick={() => log(1)}>Done</button>}
      </div>
      {numeric && (
        <div className="meter" aria-hidden><i style={{ '--p': done ? 1 : Math.min(shown / task.target, 1) } as React.CSSProperties} /></div>
      )}
      {task.proof_path && <Photo path={task.proof_path} />}
      {!done && (
        <>
          {numeric && (!countable || open) && (
            <div className="row">
              <input className="grow" type="number" inputMode="decimal" min="0" step="any" value={value}
                aria-label={`Total today in ${task.unit || 'count'}`} placeholder={`Total today (${task.unit || 'count'})`}
                onFocus={(e) => e.target.select()} onChange={(e) => setDraft(e.target.value)} />
              {!needsPhoto && <button className="go" disabled={busy || !value} onClick={() => log(amount)}>Save</button>}
            </div>
          )}
          {open ? (
            <div className="row">
              <input className="grow" value={note} maxLength={280} aria-label="Note" placeholder="Note (optional)"
                onChange={(e) => setNote(e.target.value)} />
              <PhotoInput disabled={busy || (numeric && !countable && !value)} label="Photo"
                onPhoto={(photo) => log(photoAmount, photo)} />
            </div>
          ) : (
            <button className="link" onClick={() => setMore(true)}>{countable ? 'Amount, note or photo' : 'Add a note or photo'}</button>
          )}
        </>
      )}
      <ErrorText>{error || tapError}</ErrorText>
    </div>
  )
}
