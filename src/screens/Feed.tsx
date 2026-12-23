import { useState } from 'react'
import type { FeedEvent } from '../api/types'
import { Loading, Photo, useAction, useApp, useLoad } from '../components/ui'
import { fmtDay } from '../lib/util'

const EMOJI = ['👏', '🔥', '😂', '💪', '👀']

function describe(e: FeedEvent) {
  const who = e.actor ?? e.subject
  const d = e.data ?? {}
  switch (e.type) {
    case 'joined': return `${e.subject} joined the squad`
    case 'left': return `${who} left the group`
    case 'removed': return `${e.subject} was removed`
    case 'task_added': return `${who} added ${d.emoji} ${d.title}`
    case 'task_done': return `${who} finished ${d.emoji} ${d.title}`
    case 'penalty_opened': return `${e.subject} missed ${d.day}. Pick a penalty!`
    case 'penalty_proposed': return `${e.actor} suggested a penalty for ${e.subject}`
    case 'penalty_assigned': return `${e.subject} got: ${d.body}`
    case 'penalty_vetoed': return `${who} used a veto`
    case 'penalty_submitted': return `${who} sent proof for “${d.body}”`
    case 'penalty_rejected': return `${e.subject}'s proof was rejected`
    case 'penalty_completed': return `${e.subject} completed “${d.body}”`
    case 'penalty_failed': return `${e.subject} failed “${d.body}”`
    case 'penalty_voided': return `${e.actor} cancelled ${e.subject}'s penalty`
    case 'away': return `${who} is away ${fmtDay(d.from)} to ${fmtDay(d.to)}`
    case 'settings': return `${who} changed the group settings`
    default: return e.type
  }
}

export function Feed() {
  const { api, groupId, userId, version } = useApp()
  const [older, setOlder] = useState<FeedEvent[]>([])
  const [end, setEnd] = useState(false)
  const { data, error, retry } = useLoad<FeedEvent[]>(() => api.rpc('get_feed', { p_group: groupId }), [groupId, version], `feed:${groupId}:${userId}`)
  const { busy, run } = useAction()
  if (!data) return <Loading error={error} retry={retry} />
  const events = [...data, ...older.filter((o) => o.id < (data.at(-1)?.id ?? 0))]

  return (
    <>
      <h1>Trackside talk</h1>
      {events.map((e) => (
        <div className="card" key={e.id}>
          <div className="row">
            <span className="avatar">{e.actor_emoji ?? e.subject_emoji}</span>
            <div className="grow">
              <div>{describe(e)}</div>
              <div className="muted">{new Date(e.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</div>
            </div>
          </div>
          {e.data?.note && <p className="muted">“{e.data.note}”</p>}
          {e.data?.proof_path && <Photo path={e.data.proof_path} />}
          <div className="chips">
            {EMOJI.map((emoji) => (
              <button key={emoji} disabled={busy} aria-pressed={e.mine.includes(emoji)}
                className={`chip small ${e.mine.includes(emoji) ? 'on' : ''}`}
                onClick={() => run(() => api.rpc('react', { p_event: e.id, p_emoji: emoji }))}>
                {emoji} {e.reactions[emoji] || ''}
              </button>
            ))}
          </div>
        </div>
      ))}
      {!end && events.length >= 30 && (
        <button className="ghost" onClick={async () => {
          const next = await api.rpc<FeedEvent[]>('get_feed', { p_group: groupId, p_before: events.at(-1)!.id })
          setOlder([...events.slice(data.length), ...next])
          if (next.length < 30) setEnd(true)
        }}>Show older</button>
      )}
    </>
  )
}
