import type { TodayMember } from '../api/types'
import { appUrl, share } from '../lib/util'

/** How far round today's lap someone is, 0 to 1. Not checked in counts as not started. */
const progress = (m: TodayMember) => (!m.checked_in ? 0 : m.due ? m.done / m.due : 1)
const behind = (m: TodayMember) => !m.away && progress(m) < 1

const heckle = (m: TodayMember) => share(
  m.checked_in
    ? `${m.name}, you're dragging. ${m.due - m.done} left today and we're already picking your penalty.`
    : `${m.name} hasn't even laced up. Open the app or we choose your penalty.`,
  appUrl())

function headline(runners: TodayMember[], last: TodayMember | undefined, me: string) {
  if (runners.length < 2) return 'Just you on the track.'
  if (!last) return 'Everyone crossed the line.'
  if (runners.every((m) => progress(m) === 0)) return 'Nobody has moved yet.'
  return last.user_id === me ? "You're trailing. Move." : `${last.name} is trailing.`
}

export function Track({ members, me, left }: { members: TodayMember[]; me: string; left: string }) {
  const runners = members.filter((m) => !m.away)
  const sorted = [...members].sort((a, b) => Number(a.away) - Number(b.away) || progress(b) - progress(a))
  const last = sorted.filter(behind).at(-1)
  const target = last && last.user_id !== me ? last : undefined

  return (
    <>
      <div className="scoreline">
        <h1>{headline(runners, last, me)}</h1>
        <p className="clock"><strong>{left}</strong>until the whistle</p>
      </div>
      <ul className="track" aria-label="Today's race">
        {sorted.map((m) => {
          const label = m.away ? 'away' : !m.checked_in ? 'not here' : m.due ? `${m.done}/${m.due}` : 'in'
          const tappable = behind(m) && m.user_id !== me
          const lane = (
            <>
              <span className="lane-name">{m.user_id === me ? 'You' : m.name}</span>
              {/* The key replays the flash whenever this runner moves. */}
              <span className="runner" key={label}><span aria-hidden>{m.emoji}</span> {label}</span>
            </>
          )
          return (
            <li key={m.user_id} className={`lane ${m.user_id === me ? 'mine' : ''} ${progress(m) === 1 ? 'finished' : ''}`}
              style={{ '--p': m.away ? 0 : progress(m) } as React.CSSProperties}>
              {tappable
                ? <button className="lane-hit" aria-label={`Heckle ${m.name}, ${label}`} onClick={() => heckle(m)}>{lane}</button>
                : <div className="lane-hit">{lane}</div>}
            </li>
          )
        })}
      </ul>
      {target && (
        <div className="taunt">
          <strong>{target.checked_in ? `${target.name} is still ${target.due - target.done} short.` : `${target.name} hasn't even laced up.`}</strong>
          <button className="bib" onClick={() => heckle(target)}>Heckle {target.name}</button>
        </div>
      )}
    </>
  )
}
