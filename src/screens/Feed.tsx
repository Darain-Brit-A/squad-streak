import { Fragment, useState } from 'react'
import type { FeedEvent } from '../api/types'
import { ErrorText, Loading, Photo, useAction, useApp, useLoad } from '../components/ui'
import { loadFeed } from '../lib/feed'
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
    case 'penalty_opened': return `${e.subject} missed ${fmtDay(d.day)}. Pick a penalty!`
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

function dayName(at: string, now: number) {
  const day = new Date(at).toDateString()
  if (day === new Date(now).toDateString()) return 'Today'
  if (day === new Date(now - 86400_000).toDateString()) return 'Yesterday'
  return new Date(at).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' })
}

/** Only reactions someone used are shown; the rest wait behind one button. */
function Event({ e }: { e: FeedEvent }) {
  const { api } = useApp()
  const { busy, error, run } = useAction()
  const [picking, setPicking] = useState(false)
  return (
    <div className="event">
      <div className="row">
        <span className="avatar">{e.actor_emoji ?? e.subject_emoji}</span>
        <div className="grow">
          <div>{describe(e)}</div>
          <div className="muted">{new Date(e.at).toLocaleTimeString([], { timeStyle: 'short' })}</div>
        </div>
        <button className="link" aria-expanded={picking} onClick={() => setPicking(!picking)}>{picking ? 'Close' : 'React'}</button>
      </div>
      {e.data?.note && <p className="muted">“{e.data.note}”</p>}
      {e.data?.proof_path && <Photo path={e.data.proof_path} />}
      {(picking || Object.keys(e.reactions).length > 0) && <div className="chips">
        {EMOJI.filter((emoji) => picking || e.reactions[emoji]).map((emoji) => (
          <button key={emoji} disabled={busy} aria-pressed={e.mine.includes(emoji)}
            className={`chip ${e.mine.includes(emoji) ? 'on' : ''}`}
            onClick={async () => { if (await run(() => api.rpc('react', { p_event: e.id, p_emoji: emoji }))) setPicking(false) }}>
            {emoji} {e.reactions[emoji] || ''}
          </button>
        ))}
      </div>}
      <ErrorText>{error}</ErrorText>
    </div>
  )
}

export function Feed() {
  const { api, groupId, userId, version } = useApp()
  const [pages, setPages] = useState(1)
  const { data, error, retry } = useLoad(() => loadFeed(api, groupId, pages), [groupId, version, pages], `feed:${groupId}:${userId}`)
  if (!data) return <Loading error={error} retry={retry} />
  const { events, more } = data

  return (
    <>
      <h1>Trackside talk</h1>
      {events.map((e, i) => {
        const day = dayName(e.at, api.now())
        return (
          <Fragment key={e.id}>
            {(!i || day !== dayName(events[i - 1].at, api.now())) && <h2>{day}</h2>}
            <Event e={e} />
          </Fragment>
        )
      })}
      <ErrorText>{error}</ErrorText>
      {more && <button className="ghost" onClick={() => error ? retry() : setPages(pages + 1)}>Show older</button>}
    </>
  )
}
