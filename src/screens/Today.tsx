import { useState } from 'react'
import type { Today as Data, TodayTask } from '../api/types'
import { ErrorText, Loading, Photo, PhotoInput, useAction, useApp, useLoad } from '../components/ui'
import { appUrl, share, timeLeft } from '../lib/util'
import { TaskForm } from './TaskForm'

export function Today() {
  const { api, groupId, userId, version } = useApp()
  const { data, error, retry } = useLoad<Data>(() => api.rpc('get_today', { p_group: groupId }), [groupId, version])
  const [adding, setAdding] = useState(false)
  if (!data) return <Loading error={error} retry={retry} />
  const done = data.tasks.filter((t) => t.done).length

  return (
    <>
      <div className="row between">
        <h2>Today</h2>
        <span className="muted">{done}/{data.tasks.length} done · {timeLeft(data.ends_at, Date.parse(data.now))} left</span>
      </div>
      {data.tasks.map((t) => <TaskCard key={`${t.id}-${t.value}-${t.done}`} task={t} />)}
      {!data.tasks.length && !adding && <p className="card muted">No tasks today. Add your first habit.</p>}
      {adding
        ? <TaskForm onClose={() => setAdding(false)} />
        : <button className="ghost" onClick={() => setAdding(true)}>+ Add a task</button>}

      <h2>Your squad</h2>
      {data.members.map((m) => {
        const status = m.away ? 'Away' : !m.checked_in ? 'Not checked in yet'
          : m.due === 0 ? 'Checked in' : `${m.done}/${m.due} done`
        const behind = !m.away && m.user_id !== userId && (!m.checked_in || m.done < m.due)
        return (
          <div className="card row" key={m.user_id}>
            <span className="avatar">{m.emoji}</span>
            <div className="grow">
              <strong>{m.name}</strong>
              <div className="muted">{status}</div>
              {m.due > 0 && <progress max={m.due} value={m.done} aria-label={`${m.name} progress`} />}
            </div>
            {behind && (
              <button className="ghost small" onClick={() =>
                share(`⏰ ${m.name}, your tasks are waiting! Do them or we pick a penalty.`, appUrl())}>Nudge</button>
            )}
          </div>
        )
      })}
    </>
  )
}

function TaskCard({ task }: { task: TodayTask }) {
  const { api, groupId } = useApp()
  const { busy, error, run } = useAction()
  const [value, setValue] = useState(task.value ? String(task.value) : '')
  const [note, setNote] = useState(task.note)
  const numeric = task.target !== 1 || !!task.unit

  const log = (amount: number, photo?: Blob) => run(async () => {
    const proof = photo ? await api.uploadProof(groupId, photo) : null
    await api.rpc('log_task', { p_task: task.id, p_value: amount, p_note: note, p_proof: proof })
  })

  return (
    <div className={`card task ${task.done ? 'done' : ''}`}>
      <div className="row">
        <span className="avatar">{task.emoji}</span>
        <div className="grow">
          <strong>{task.title}</strong>
          <div className="muted">
            {task.group ? 'Everyone · ' : ''}
            {numeric ? `${task.value} of ${task.target} ${task.unit}` : task.done ? 'Done' : 'Not done'}
            {task.proof_required ? ' · photo needed' : ''}
          </div>
        </div>
        {task.done && <span className="badge">✓ Done</span>}
      </div>
      {task.proof_path && <Photo path={task.proof_path} />}
      {!task.done ? (
        <>
          {numeric && (
            <input type="number" inputMode="decimal" min="0" step="any" value={value} aria-label={`Amount in ${task.unit}`}
              placeholder={`Total today (${task.unit || 'count'})`} onChange={(e) => setValue(e.target.value)} />
          )}
          <input value={note} maxLength={280} placeholder="Note (optional)" onChange={(e) => setNote(e.target.value)} />
          <div className="row">
            {!(task.proof_required && !task.proof_path) && (
              <button className="grow" disabled={busy || (numeric && !value)}
                onClick={() => log(numeric ? Number(value) : 1)}>{numeric ? 'Save' : 'Mark done'}</button>
            )}
            <PhotoInput disabled={busy || (numeric && !value)} label={task.proof_required ? 'Done, add photo' : 'Photo'}
              onPhoto={(photo) => log(numeric ? Number(value) : 1, photo)} />
          </div>
        </>
      ) : (
        <button className="link" disabled={busy} onClick={() => run(() => api.rpc('undo_log', { p_task: task.id }))}>Undo</button>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  )
}
