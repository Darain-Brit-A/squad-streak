import { useState, type FormEvent } from 'react'
import type { GroupInfo, Profile } from '../api/types'
import { ErrorText, Field, Loading, useAction, useApp, useLoad } from '../components/ui'
import { appUrl, fmtDay, share } from '../lib/util'
import { JoinOrCreate, ProfileForm } from './Onboarding'
import { Reminders } from './Reminders'
import { TaskForm } from './TaskForm'

export function Me({ profile, onSwitch, onSignOut }:
  { profile: Profile; onSwitch: (id: string) => void; onSignOut: () => void }) {
  const { api, groupId, userId, version, refresh } = useApp()
  const { data, error, retry } = useLoad<GroupInfo>(() => api.rpc('get_group', { p_group: groupId }), [groupId, version], `group:${groupId}:${userId}`)
  const action = useAction()
  const [adding, setAdding] = useState(false)
  if (!data) return <Loading error={error} retry={retry} />
  const admin = data.role === 'admin'
  const { group } = data
  const rpc = (name: string, args: Record<string, unknown>) => action.run(() => api.rpc(name, args))
  const form = (handler: (f: FormData) => Promise<unknown>) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const el = e.currentTarget
    handler(new FormData(el)).then((ok) => ok && el.reset())
  }
  const invite = `${appUrl()}#/join/${data.code}`

  return (
    <>
      <h1>Your corner</h1>
      <ErrorText>{action.error}</ErrorText>
      <h2>Tasks</h2>
      {data.tasks.map((t) => (
        <div className="line row" key={t.id}>
          <span className="avatar">{t.emoji}</span>
          <div className="grow">
            <strong>{t.title}</strong>
            <div className="muted">{t.group ? 'Everyone, ' : ''}{t.target} {t.unit}, {t.weekdays.length === 7 ? 'daily' : `${t.weekdays.length} days a week`}</div>
          </div>
          {(!t.group || admin) && <button className="ghost small" onClick={() => {
            if (confirm(`Stop "${t.title}" after today?`)) rpc('archive_task', { p_task: t.id })
          }}>Stop</button>}
        </div>
      ))}
      {adding ? <TaskForm isAdmin={admin} onClose={() => setAdding(false)} />
        : <button className="ghost" onClick={() => setAdding(true)}>Add a task</button>}

      <h2>Invite friends</h2>
      <div className="card">
        <p className="code">{data.code}</p>
        <div className="row">
          <button className="grow" onClick={() =>
            share(`Join my squad "${group.name}" on Squad Streak. Code: ${data.code}`, invite)}>Share invite</button>
          {admin && <button className="ghost" onClick={() => {
            if (confirm('Make a new code? The old one stops working.')) rpc('rotate_invite', { p_group: groupId })
          }}>New code</button>}
        </div>
      </div>

      <Reminders />

      <h2>Away</h2>
      <form className="card" onSubmit={form((f) => rpc('set_away', { p_group: groupId, p_from: f.get('from'), p_to: f.get('to') }))}>
        <p className="muted">Holiday or sick? Book it before the day starts. Up to 14 days in 60.</p>
        <div className="row">
          <Field label="From"><input type="date" name="from" required /></Field>
          <Field label="To"><input type="date" name="to" required /></Field>
        </div>
        <button className="ghost">Book away time</button>
        {data.away.map((a) => (
          <div className="row between" key={a.id}>
            <span>{fmtDay(a.from)} to {fmtDay(a.to)}</span>
            <button type="button" className="link" onClick={() => rpc('end_away', { p_id: a.id })}>End</button>
          </div>
        ))}
      </form>

      <h2>Members</h2>
      {data.members.map((m) => (
        <div className="line row" key={m.user_id}>
          <span className="avatar">{m.emoji}</span>
          <div className="grow"><strong>{m.name}</strong><div className="muted">{m.status === 'active' ? m.role : m.status}</div></div>
          {admin && m.user_id !== userId && (m.status === 'active' ? (
            <>
              <button className="ghost small" onClick={() =>
                rpc('set_role', { p_group: groupId, p_user: m.user_id, p_role: m.role === 'admin' ? 'member' : 'admin' })}>
                {m.role === 'admin' ? 'Remove admin' : 'Make admin'}
              </button>
              <button className="ghost small" onClick={() => {
                if (confirm(`Remove ${m.name}? The invite code changes, so send friends the new one.`)) rpc('remove_member', { p_group: groupId, p_user: m.user_id })
              }}>Remove</button>
            </>
          ) : (
            <button className="ghost small" onClick={() => rpc('readmit_member', { p_group: groupId, p_user: m.user_id })}>Add back</button>
          ))}
        </div>
      ))}

      {admin && (
        <>
          <h2>Group settings</h2>
          <form className="card" key={JSON.stringify(group)} onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            rpc('update_group', {
              p_group: groupId, p_name: f.get('name'), p_penalty_days: Number(f.get('days')),
              p_require_checkin: f.get('checkin') === 'on',
            })
          }}>
            <Field label="Group name"><input name="name" defaultValue={group.name} maxLength={40} required /></Field>
            <Field label="Days to finish a penalty"><input name="days" type="number" min="1" max="7" defaultValue={group.penalty_days} required /></Field>
            <label className="check"><input type="checkbox" name="checkin" defaultChecked={group.require_checkin} /> Not opening the app counts as a miss</label>
            <button className="ghost">Save settings</button>
          </form>

          <h2>Backup penalties</h2>
          <div className="card">
            <p className="muted">Picked at random if nobody suggests one.</p>
            {data.pool.map((p) => (
              <div className="row between" key={p.id}>
                <span>{p.body}</span>
                <button className="link" aria-label={`Delete ${p.body}`} onClick={() => rpc('delete_pool_item', { p_id: p.id })}>Delete</button>
              </div>
            ))}
            <form className="row" onSubmit={form((f) => rpc('add_pool_item', { p_group: groupId, p_body: f.get('body') }))}>
              <input className="grow" name="body" minLength={3} maxLength={140} aria-label="New backup penalty" placeholder="New penalty" required />
              <button>Add</button>
            </form>
          </div>
        </>
      )}

      <h2>Profile</h2>
      <ProfileForm api={api} profile={profile} onDone={refresh} />
      {!api.demo && (
        <form className="card" onSubmit={form((f) => action.run(async () => {
          await api.changePassword(String(f.get('password')))
          alert('Password changed')
        }))}>
          <Field label="New password"><input name="password" type="password" minLength={8} autoComplete="new-password" required /></Field>
          <button className="ghost">Change password</button>
        </form>
      )}

      <h2>Install on your phone</h2>
      <div className="card">
        <p><strong>iPhone:</strong> open this site in Safari, tap Share, then “Add to Home Screen”.</p>
        <p><strong>Android:</strong> open in Chrome, tap ⋮, then “Install app” or “Add to Home screen”.</p>
      </div>

      <h2>Groups</h2>
      <JoinOrCreate api={api} onDone={async (id) => { await refresh(); onSwitch(id) }} />
      <button className="ghost" onClick={() => {
        if (confirm(`Leave ${group.name}?`)) rpc('leave_group', { p_group: groupId })
      }}>Leave this group</button>
      {!api.demo && <button className="ghost" onClick={onSignOut}>Sign out</button>}
    </>
  )
}
