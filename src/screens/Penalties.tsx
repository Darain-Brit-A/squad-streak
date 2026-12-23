import { useState } from 'react'
import type { Penalty } from '../api/types'
import { ErrorText, Loading, Photo, PhotoInput, useAction, useApp, useLoad } from '../components/ui'
import { fmtDay, timeLeft } from '../lib/util'

const needsMe = (p: Penalty) =>
  (p.mine && p.status === 'assigned') ||
  (p.eligible && p.status === 'open' && !p.my_vote) ||
  (p.eligible && p.status === 'submitted' && p.my_review === null)

const LABEL = {
  open: 'Friends are deciding', assigned: 'To do', submitted: 'Waiting for approval',
  completed: 'Completed', failed: 'Failed', voided: 'Cancelled',
}

export function Penalties() {
  const { api, groupId, userId, version } = useApp()
  const { data, error, retry } = useLoad<Penalty[]>(() => api.rpc('get_penalties', { p_group: groupId }), [groupId, version], `penalties:${groupId}:${userId}`)
  if (!data) return <Loading error={error} retry={retry} />
  const active = data.filter((p) => ['open', 'assigned', 'submitted'].includes(p.status))
  const sections: [string, Penalty[]][] = [
    ['Needs you', active.filter(needsMe)],
    ['In progress', active.filter((p) => !needsMe(p))],
    ['History', data.filter((p) => !active.includes(p))],
  ]
  return (
    <>
      <h1>{active.length ? `${active.length} penalty ${active.length === 1 ? 'lap' : 'laps'} to settle` : 'Nobody is in trouble. Yet'}</h1>
      {!data.length && <p className="empty">When someone misses a day, you all pick their punishment here.</p>}
      {sections.map(([title, list]) => list.length > 0 && (
        <section key={title}>
          <h2>{title}</h2>
          {list.map((p) => <PenaltyCard key={p.id} p={p} />)}
        </section>
      ))}
    </>
  )
}

function PenaltyCard({ p }: { p: Penalty }) {
  const { api, groupId, version } = useApp()
  const { busy, error, run } = useAction()
  const mine = p.proposals.find((q) => q.mine)
  const [text, setText] = useState(mine?.body ?? '')
  const [note, setNote] = useState('')
  const isAdmin = useLoad<{ role: string }>(() => api.rpc('get_group', { p_group: groupId }), [groupId, version]).data?.role === 'admin'
  const active = ['open', 'assigned', 'submitted'].includes(p.status)

  return (
    <div className={`card penalty ${p.status}`}>
      <div className="row">
        <span className="avatar">{p.emoji}</span>
        <div className="grow">
          <span className="who">{p.mine ? 'You' : p.name}</span>
          <div className="muted">{fmtDay(p.day)}{p.level > 1 ? ` · level ${p.level}` : ''}</div>
        </div>
        <span className="badge">{LABEL[p.status]}</span>
      </div>
      <p className="muted">Missed: {p.reasons.join(', ') || 'a penalty'}</p>
      {p.body && <p className="body">{p.body}</p>}

      {p.status === 'open' && (
        <>
          <p className="muted">{p.voted} of {p.voters} friends voted · {timeLeft(p.open_until, api.now())} left</p>
          {p.eligible && (
            <>
              {p.proposals.map((q) => (
                <button key={q.id} className={`option ${p.my_vote === q.id ? 'on' : ''}`} disabled={busy}
                  aria-pressed={p.my_vote === q.id}
                  onClick={() => run(() => api.rpc('vote_penalty', { p_id: p.id, p_proposal: q.id }))}>
                  {p.my_vote === q.id ? '● ' : '○ '}{q.body}{q.mine ? ' (yours)' : ''}
                </button>
              ))}
              <div className="row">
                <input className="grow" value={text} maxLength={140} aria-label="Suggest a penalty" placeholder="e.g. 50 squats"
                  onChange={(e) => setText(e.target.value)} />
                <button disabled={busy || text.trim().length < 3}
                  onClick={() => run(() => api.rpc('propose_penalty', { p_id: p.id, p_body: text }))}>
                  {mine ? 'Update' : 'Suggest'}
                </button>
              </div>
            </>
          )}
        </>
      )}

      {p.status === 'assigned' && (
        <>
          <p className="muted">{timeLeft(p.due_at!, api.now())} left{p.attempts > 0 ? ' · last proof was rejected, try again' : ''}</p>
          {p.mine && (
            <>
              <input value={note} aria-label="Note" maxLength={280} placeholder="Note (optional)" onChange={(e) => setNote(e.target.value)} />
              <PhotoInput disabled={busy} label="Send proof" onPhoto={(photo) => run(async () => {
                const path = await api.uploadProof(groupId, photo)
                return api.rpc('submit_penalty', { p_id: p.id, p_note: note, p_proof: path })
              })} />
              {p.can_veto && (
                <button className="link" disabled={busy} onClick={() => {
                  if (confirm('Use your one veto? Only for unsafe or impossible penalties.')) {
                    run(() => api.rpc('veto_penalty', { p_id: p.id }))
                  }
                }}>Unsafe or impossible? Veto it</button>
              )}
            </>
          )}
        </>
      )}

      {p.proof_path && <Photo path={p.proof_path} />}
      {p.note && <p className="muted">“{p.note}”</p>}

      {p.status === 'submitted' && (
        <>
          <p className="muted">{timeLeft(p.review_until!, api.now())} to review. No answer counts as approved.</p>
          {p.eligible && (
            <div className="row">
              <button className={`grow ${p.my_review === true ? '' : 'ghost'}`} disabled={busy} aria-pressed={p.my_review === true}
                onClick={() => run(() => api.rpc('review_penalty', { p_id: p.id, p_approve: true }))}>Approve</button>
              <button className={`grow ${p.my_review === false ? '' : 'ghost'}`} disabled={busy} aria-pressed={p.my_review === false}
                onClick={() => run(() => api.rpc('review_penalty', { p_id: p.id, p_approve: false }))}>Reject</button>
            </div>
          )}
        </>
      )}

      {active && !p.mine && isAdmin && (
        <button className="link" disabled={busy} onClick={() => {
          if (confirm(`Cancel ${p.name}'s penalty?`)) run(() => api.rpc('void_penalty', { p_id: p.id }))
        }}>Cancel penalty (admin)</button>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  )
}
