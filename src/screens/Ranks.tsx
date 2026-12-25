import { useState } from 'react'
import type { MemberDetail, Stat } from '../api/types'
import { Loading, useApp, useLoad } from '../components/ui'
import { fmtDay } from '../lib/util'

const MARK: Record<string, string> = { perfect: '✓', partial: '~', missed: '✗', rest: '·', away: 'A', unobserved: '' }

export function Ranks() {
  const { api, groupId, userId, version } = useApp()
  const { data, error, retry } = useLoad<Stat[]>(() => api.rpc('get_stats', { p_group: groupId }), [groupId, version], `stats:${groupId}:${userId}`)
  const [open, setOpen] = useState<string>()
  if (!data) return <Loading error={error} retry={retry} />
  const shame = data.filter((s) => s.failed > 0).sort((a, b) => b.failed - a.failed)
  return (
    <>
      <h1>{!data[0]?.points ? 'Nobody has scored yet' : data[1]?.points === data[0].points ? "It's neck and neck" : `${data[0].name} is out in front`}</h1>
      {data.map((s) => {
        const rank = data.findIndex((x) => x.points === s.points) + 1 // ties share a place
        return (
        <div className={`standing ${rank === 1 && s.points > 0 ? 'first' : ''}`} key={s.user_id}>
          <button className="bare row" aria-expanded={open === s.user_id}
            onClick={() => setOpen(open === s.user_id ? undefined : s.user_id)}>
            <strong className="rank">{rank}</strong>
            <span className="avatar">{s.emoji}</span>
            <span className="grow">
              <strong>{s.name}</strong>
              <span className="muted block">{[
                s.streak ? `${s.streak} day streak` : 'No streak',
                `${s.misses} ${s.misses === 1 ? 'miss' : 'misses'}`,
                s.completed ? `${s.completed} ${s.completed === 1 ? 'penalty' : 'penalties'} done` : '',
              ].filter(Boolean).join(', ')}</span>
            </span>
            <strong className="points">{s.points}</strong>
          </button>
          {open === s.user_id && <Member userId={s.user_id} />}
        </div>
        )
      })}
      <p className="muted">Points: perfect day +10, partial up to +8, rest day +1, penalty done +5, penalty failed −15.</p>
      {shame.length > 0 && (
        <>
          <h2>Wall of shame</h2>
          {shame.map((s) => <div className="card" key={s.user_id}>{s.emoji} {s.name}: {s.failed} failed</div>)}
        </>
      )}
    </>
  )
}

function Member({ userId }: { userId: string }) {
  const { api, groupId, version } = useApp()
  const { data, error, retry } = useLoad<MemberDetail>(
    () => api.rpc('get_member', { p_group: groupId, p_user: userId }), [groupId, userId, version])
  if (!data) return <Loading error={error} retry={retry} />
  const byDay = new Map(data.days.map((d) => [d.day, d.status]))
  const end = new Date(`${data.today}T00:00:00Z`)
  // 12 whole weeks, ending with the current week, Monday first.
  const back = 77 + ((end.getUTCDay() + 6) % 7)
  const cells = Array.from({ length: 84 }, (_, i) =>
    new Date(end.getTime() - (back - i) * 86400_000).toISOString().slice(0, 10))
  return (
    <>
      <div className="heatmap" role="img" aria-label="Last 12 weeks">
        {cells.map((day) => {
          const s = byDay.get(day) ?? ''
          return <span key={day} className={s} title={`${day} ${s}`}>{MARK[s]}</span>
        })}
      </div>
      <p className="muted">✓ perfect, ~ partial, ✗ missed, A away</p>
      <p>{data.tasks.map((t) => `${t.emoji} ${t.title}`).join(', ') || 'No tasks yet'}</p>
      {data.misses.slice(0, 5).map((m) => <div className="muted" key={m.day + m.label}>{fmtDay(m.day)}: {m.label}</div>)}
    </>
  )
}
