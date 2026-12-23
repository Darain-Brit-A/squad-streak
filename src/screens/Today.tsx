import { useRef, useState } from 'react'
import type { GroupInfo, Today as Data, TodayTask } from '../api/types'
import { ErrorText, Loading, Photo, PhotoInput, useAction, useApp, useLoad } from '../components/ui'
import { Track } from '../components/Track'
import { InstallCard } from '../components/InstallCard'
import { appUrl, share, timeLeft } from '../lib/util'
import { TaskForm } from './TaskForm'

export function Today() {
  const { api, groupId, userId, version } = useApp()
  const { data, error, retry } = useLoad<Data>(() => api.rpc('get_today', { p_group: groupId }), [groupId, version], `today:${groupId}:${userId}`)
  const [adding, setAdding] = useState(false)
  if (!data) return <Loading error={error} retry={retry} />
  const open = data.tasks.filter((t) => !t.done).length

  return (
    <>
      <Track members={data.members} me={userId} left={timeLeft(data.ends_at, Date.parse(data.now))} />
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
  const [pending, setPending] = useState<number>()
  const [tapError, setTapError] = useState('')
  const queue = useRef(Promise.resolve())
  const latest = useRef(0)
  const shown = pending ?? task.value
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
    setPending(n)
    setDraft(undefined)
    setTapError('')
    navigator.vibrate?.(n >= task.target ? [20, 40, 20] : 10)
    latest.current = n
    queue.current = queue.current.then(async () => {
      try {
        await api.rpc('log_task', { p_task: task.id, p_value: n, p_note: note, p_proof: null })
        if (latest.current === n) { await refresh(); setPending((p) => (p === n ? undefined : p)) }
      } catch (e: any) {
        setPending(undefined)
        setTapError(e.message)
      }
    })
  }
  const done = task.done || (!task.proof_required && shown >= task.target && pending !== undefined)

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
            {task.group ? ' · everyone' : ''}{task.proof_required ? ' · photo needed' : ''}{task.free && !done ? ' · free today, counts from tomorrow' : ''}
          </div>
        </div>
        {done
          ? <button className="ghost small" disabled={busy || pending !== undefined} onClick={undo}>Undo</button>
          : countable && !stepFinishes
            ? <button className="go" disabled={busy} aria-label={`+1 ${task.title}`} onClick={bump}>+1</button>
            : !numeric && !needsPhoto && <button className="go" disabled={busy} onClick={() => log(1)}>Done</button>}
      </div>
      {task.proof_path && <Photo path={task.proof_path} />}
      {!done && (
        <>
          {numeric && (!countable || open) && (
            <div className="row">
              <input className="grow" type="number" inputMode="decimal" min="0" step="any" value={value}
                aria-label={`Total today in ${task.unit || 'count'}`} placeholder={`Total today (${task.unit || 'count'})`}
                onChange={(e) => setDraft(e.target.value)} />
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
            <button className="link" onClick={() => setMore(true)}>{countable ? 'Type an amount, add a note or photo' : 'Add a note or photo'}</button>
          )}
        </>
      )}
      <ErrorText>{error || tapError}</ErrorText>
    </div>
  )
}
