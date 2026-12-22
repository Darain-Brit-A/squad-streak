import { useState, type FormEvent } from 'react'
import { ErrorText, Field, useAction, useApp } from '../components/ui'

const QUICK = [
  { emoji: '💪', title: 'Workout', target: 30, unit: 'min' },
  { emoji: '🚶', title: 'Steps', target: 8000, unit: 'steps' },
  { emoji: '🏃', title: 'Run', target: 3, unit: 'km' },
  { emoji: '💧', title: 'Water', target: 8, unit: 'glasses' },
  { emoji: '📖', title: 'Read', target: 10, unit: 'pages' },
  { emoji: '✅', title: '', target: 1, unit: '' },
]
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export function TaskForm({ onClose, isAdmin }: { onClose: () => void; isAdmin?: boolean }) {
  const { api, groupId } = useApp()
  const { busy, error, run } = useAction()
  const [pick, setPick] = useState(QUICK[0])
  const [days, setDays] = useState([1, 2, 3, 4, 5, 6, 7])

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const ok = await run(() => api.rpc('create_task', {
      p_group: groupId, p_title: f.get('title'), p_emoji: pick.emoji, p_target: Number(f.get('target')),
      p_unit: f.get('unit'), p_weekdays: days, p_proof: f.get('proof') === 'on', p_for_group: f.get('everyone') === 'on',
    }))
    if (ok) onClose()
  }

  return (
    <form className="card" onSubmit={submit} key={pick.emoji}>
      <div className="chips">
        {QUICK.map((q) => (
          <button type="button" key={q.emoji} className={`chip ${q === pick ? 'on' : ''}`} onClick={() => setPick(q)}>
            {q.emoji} {q.title || 'Custom'}
          </button>
        ))}
      </div>
      <Field label="Task"><input name="title" defaultValue={pick.title} maxLength={60} required /></Field>
      <div className="row">
        <Field label="Daily target">
          <input name="target" type="number" inputMode="decimal" min="0.1" step="any" defaultValue={pick.target} required />
        </Field>
        <Field label="Unit"><input name="unit" defaultValue={pick.unit} maxLength={12} /></Field>
      </div>
      <div className="chips">
        {DAYS.map((d, i) => (
          <button type="button" key={d} aria-pressed={days.includes(i + 1)} className={`chip ${days.includes(i + 1) ? 'on' : ''}`}
            onClick={() => setDays(days.includes(i + 1) ? days.filter((x) => x !== i + 1) : [...days, i + 1])}>{d}</button>
        ))}
      </div>
      <label className="check"><input type="checkbox" name="proof" /> Needs a photo as proof</label>
      {isAdmin && <label className="check"><input type="checkbox" name="everyone" /> Everyone in the group must do it (starts tomorrow)</label>}
      <ErrorText>{error}</ErrorText>
      <div className="row">
        <button className="grow" disabled={busy || !days.length}>Add task</button>
        <button type="button" className="ghost" onClick={onClose}>Cancel</button>
      </div>
    </form>
  )
}
