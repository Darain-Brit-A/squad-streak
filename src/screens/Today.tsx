import { useState } from 'react'
import type { Today as Data, TodayTask } from '../api/types'
import { ErrorText, Loading, Photo, PhotoInput, useAction, useApp, useLoad } from '../components/ui'
import { Track } from '../components/Track'
import { timeLeft } from '../lib/util'
import { TaskForm } from './TaskForm'

export function Today() {
  const { api, groupId, userId, version } = useApp()
  const { data, error, retry } = useLoad<Data>(() => api.rpc('get_today', { p_group: groupId }), [groupId, version])
  const [adding, setAdding] = useState(false)
  if (!data) return <Loading error={error} retry={retry} />
  const open = data.tasks.filter((t) => !t.done).length

  return (
    <>
      <Track members={data.members} me={userId} left={timeLeft(data.ends_at, Date.parse(data.now))} />
      <h2>{!data.tasks.length ? 'Your lap' : open ? `Your lap: ${open} to go` : 'Your lap is done'}</h2>
      <div className="list">
        {data.tasks.map((t) => <TaskRow key={`${t.id}-${t.value}-${t.done}`} task={t} />)}
      </div>
      {!data.tasks.length && !adding && <p className="empty">No tasks yet, so nothing to brag about. Add your first habit.</p>}
      {adding
        ? <TaskForm onClose={() => setAdding(false)} />
        : <button className="ghost wide" onClick={() => setAdding(true)}>Add a task</button>}
    </>
  )
}

function TaskRow({ task }: { task: TodayTask }) {
  const { api, groupId } = useApp()
  const { busy, error, run } = useAction()
  const [value, setValue] = useState(task.value ? String(task.value) : '')
  const [note, setNote] = useState(task.note)
  const [more, setMore] = useState(false)
  const numeric = task.target !== 1 || !!task.unit
  const countable = numeric && task.target <= 20
  const amount = numeric ? Number(value) : 1

  const log = (n: number, photo?: Blob) => run(async () => {
    const proof = photo ? await api.uploadProof(groupId, photo) : null
    await api.rpc('log_task', { p_task: task.id, p_value: n, p_note: note, p_proof: proof })
  })
  // A tap that would finish a photo task has to go through the photo button instead.
  const needsPhoto = task.proof_required && !task.proof_path
  const stepFinishes = needsPhoto && task.value + 1 >= task.target
  const typed = value !== '' && Number(value) !== task.value
  const photoAmount = !numeric ? 1 : typed || !countable ? Number(value) : stepFinishes ? task.target : task.value
  const open = task.proof_required || more

  return (
    <div className={`task ${task.done ? 'done' : ''}`}>
      <div className="row">
        <span className="avatar" aria-hidden>{task.emoji}</span>
        <div className="grow">
          <strong>{task.title}</strong>
          <div className="muted">
            {numeric ? `${task.value} of ${task.target} ${task.unit}` : task.done ? 'Done' : 'Not done'}
            {task.group ? ' · everyone' : ''}{task.proof_required ? ' · photo needed' : ''}
          </div>
        </div>
        {task.done
          ? <button className="ghost small" disabled={busy} onClick={() => run(() => api.rpc('undo_log', { p_task: task.id }))}>Undo</button>
          : countable && !stepFinishes
            ? <button className="go" disabled={busy} onClick={() => log(task.value + 1)}>+1</button>
            : !numeric && !needsPhoto && <button className="go" disabled={busy} onClick={() => log(1)}>Done</button>}
      </div>
      {task.proof_path && <Photo path={task.proof_path} />}
      {!task.done && (
        <>
          {numeric && (!countable || open) && (
            <div className="row">
              <input className="grow" type="number" inputMode="decimal" min="0" step="any" value={value}
                aria-label={`Total today in ${task.unit || 'count'}`} placeholder={`Total today (${task.unit || 'count'})`}
                onChange={(e) => setValue(e.target.value)} />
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
      <ErrorText>{error}</ErrorText>
    </div>
  )
}
