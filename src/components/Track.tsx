import type { TodayMember } from '../api/types'
import { appUrl, share } from '../lib/util'

/** How far round today's lap someone is, 0 to 1. Not checked in counts as not started. */
const progress = (m: TodayMember) => (!m.checked_in ? 0 : m.due ? (m.progress ?? m.done) / m.due : 1)
const behind = (m: TodayMember) => !m.away && progress(m) < 1

const pick = (lines: string[]) => lines[Math.floor(Math.random() * lines.length)]

const heckle = (m: TodayMember) => {
  const left = m.due - m.done
  return share(pick(m.checked_in ? [
    `${m.name}, you're dragging. ${left} left today and we're already picking your penalty.`,
    `${m.name}, the finish line is not going to come to you. ${left} to go.`,
    `Breaking news: ${m.name} still has ${left} left. The squad is watching.`,
  ] : [
    `${m.name} hasn't even laced up. Open the app or we choose your penalty.`,
    `Has anyone seen ${m.name}? Their lane is gathering dust.`,
    `${m.name}, the race started without you. Penalty ideas are already flowing.`,
  ]), appUrl())
}

function headline(members: TodayMember[], back: TodayMember[], me: string) {
  if (members.length < 2) return 'Just you on the track'
  if (!back.length) return 'Everyone crossed the line'
  if (back.length > 1 && back.length === members.filter((m) => !m.away).length && progress(back[0]) === 0) return 'Nobody has moved yet'
  const names = back.map((m) => (m.user_id === me ? 'you' : m.name)).sort((a) => (a === 'you' ? -1 : 0))
  if (names.length > 2) return `${names.length} of you are trailing`
  if (names.length === 2) return `${names[0] === 'you' ? 'You' : names[0]} and ${names[1]} are trailing`
  return names[0] === 'you' ? "You're trailing. Move" : `${names[0]} is trailing`
}

export function Track({ members, me, left }: { members: TodayMember[]; me: string; left: string }) {
  const sorted = [...members].sort((a, b) => Number(a.away) - Number(b.away) || progress(b) - progress(a))
  const trailing = sorted.filter(behind)
  const back = trailing.filter((m) => progress(m) === progress(trailing.at(-1)!))
  const target = back.find((m) => m.user_id !== me)

  return (
    <>
      <div className="scoreline">
        <h1>{headline(members, back, me)}</h1>
        <p className="clock"><strong>{left}</strong>until the whistle</p>
      </div>
      <ul className="track" aria-label="Today's race">
        {sorted.map((m) => {
          // Whole tasks read as a count; part-done ones as a percentage.
          const label = m.away ? 'away' : !m.checked_in ? 'not here' : !m.due ? 'in'
            : Number.isInteger(m.progress ?? m.done) ? `${m.done}/${m.due}` : `${Math.floor(progress(m) * 100)}%`
          const tappable = behind(m) && m.user_id !== me
          const lane = (
            <>
              <span className="lane-name">{m.user_id === me ? 'You' : m.name}</span>
              <span className="pace"><span className="runner"><span aria-hidden>{m.emoji}</span> {label}</span></span>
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
