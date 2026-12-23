import { beforeEach, describe, expect, test } from 'vitest'
import { setup, DAILY, type Harness } from './harness'

let h: Harness
beforeEach(async () => {
  h = await setup()
  await h.at('2026-03-02T10:00:00Z') // a Monday
})

const task = (user: string, gid: string, extra: Record<string, unknown> = {}) =>
  h.rpc<string>(user, 'create_task', {
    p_group: gid, p_title: 'Run', p_emoji: '🏃', p_target: 3, p_unit: 'km',
    p_weekdays: DAILY, p_proof: false, p_for_group: false, ...extra,
  })

const penalties = (user: string, gid: string) => h.rpc<any[]>(user, 'get_penalties', { p_group: gid })

/** Everyone checks in on the 3rd except the listed users, then it becomes the 4th. */
async function missDay(gid: string, ids: string[], absent: string[]) {
  await h.at('2026-03-03T10:00:00Z')
  await h.tick()
  for (const id of ids) if (!absent.includes(id)) await h.rpc(id, 'open_app')
  await h.at('2026-03-04T01:00:00Z')
  await h.tick()
}

describe('access', () => {
  test('clients can call only the API and read only events', async () => {
    const t = await h.rows(`select tablename, rowsecurity from pg_tables where schemaname = 'public'`)
    expect(t.every((r) => r.rowsecurity)).toBe(true)

    const grants = await h.rows(`select grantee, table_name, privilege_type from information_schema.role_table_grants
      where table_schema = 'public' and grantee in ('anon','authenticated')`)
    expect(grants).toEqual([{ grantee: 'authenticated', table_name: 'events', privilege_type: 'SELECT' }])

    const anon = await h.rows(`select proname from pg_proc p join pg_namespace n on n.oid = pronamespace
      where nspname in ('public','private') and has_function_privilege('anon', p.oid, 'execute')`)
    expect(anon).toEqual([])

    const internal = await h.rows(`select proname from pg_proc p join pg_namespace n on n.oid = pronamespace
      where nspname = 'private' and has_function_privilege('authenticated', p.oid, 'execute') order by 1`)
    expect(internal.map((r) => r.proname)).toEqual(['can_delete_proof', 'can_read_proof', 'can_upload', 'is_member'])
  })

  test('outsiders see nothing', async () => {
    const { gid, ids } = await h.group(['Asha', 'Ben'])
    const path = await h.photo(ids[0], gid)
    const eve = await h.user('Eve')
    for (const fn of ['get_today', 'get_group', 'get_penalties', 'get_feed', 'get_stats']) {
      await expect(h.rpc(eve, fn, { p_group: gid })).rejects.toThrow('Not found')
    }
    expect(await h.as(eve, 'select * from events')).toEqual([])
    expect((await h.as(ids[1], 'select * from events')).length).toBeGreaterThan(0)
    expect(await h.as(eve, 'select * from storage.objects')).toEqual([])
    expect(await h.as(ids[1], 'select name from storage.objects')).toEqual([{ name: path }])
    await expect(h.photo(eve, gid)).rejects.toThrow('row-level security')
    await expect(h.as(ids[1], `insert into penalties default values`)).rejects.toThrow('permission denied')
    await expect(h.as(ids[1], `select private.tick()`)).rejects.toThrow('permission denied')
  })

  test('wrong codes are rate limited and removed members cannot walk back in', async () => {
    const { gid, ids, code } = await h.group(['Asha', 'Ben'])
    const eve = await h.user('Eve')
    for (let i = 0; i < 10; i++) expect((await h.rpc(eve, 'join_group', { p_code: 'NOPE' })).ok).toBe(false)
    expect((await h.rpc(eve, 'join_group', { p_code: code })).reason).toMatch('Too many')
    await h.rpc(ids[0], 'remove_member', { p_group: gid, p_user: ids[1] })
    expect((await h.rpc(ids[1], 'join_group', { p_code: code })).ok).toBe(false)
  })

  test("nobody can log another person's task, reuse a photo, or skip required proof", async () => {
    const { gid, ids: [a, b] } = await h.group(['Asha', 'Ben'])
    const tid = await task(a, gid)
    await expect(h.rpc(b, 'log_task', { p_task: tid, p_value: 5 })).rejects.toThrow('Not found')

    const p1 = await task(a, gid, { p_title: 'Gym', p_proof: true })
    const p2 = await task(a, gid, { p_title: 'Yoga', p_proof: true })
    await expect(h.rpc(a, 'log_task', { p_task: p1, p_value: 3 })).rejects.toThrow('needs a photo')
    const path = await h.photo(a, gid)
    await h.rpc(a, 'log_task', { p_task: p1, p_value: 3, p_note: '', p_proof: path })
    await expect(h.rpc(a, 'log_task', { p_task: p2, p_value: 3, p_note: '', p_proof: path })).rejects.toThrow('cannot be used')
    const bens = await h.photo(b, gid)
    await expect(h.rpc(a, 'log_task', { p_task: p2, p_value: 3, p_note: '', p_proof: bens })).rejects.toThrow('cannot be used')
  })
})

describe('daily judgement', () => {
  test('join day is free; a missed check-in and task give exactly one penalty', async () => {
    const { gid, ids: [a, b] } = await h.group(['Asha', 'Ben'])
    await task(b, gid)
    await h.at('2026-03-03T00:30:00Z')
    await h.tick()
    expect(await penalties(a, gid)).toEqual([])

    await missDay(gid, [a, b], [b])
    await h.tick()
    const list = await penalties(a, gid)
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ user_id: b, status: 'open', day: '2026-03-03' })
    expect(list[0].reasons).toEqual(['Did not check in', '🏃 Run'])
  })

  test('a finished task plus a check-in is a perfect day with a streak', async () => {
    const { gid, ids: [a, b] } = await h.group(['Asha', 'Ben'])
    const tid = await task(b, gid)
    await h.at('2026-03-03T10:00:00Z')
    for (const id of [a, b]) await h.rpc(id, 'open_app')
    await h.rpc(b, 'log_task', { p_task: tid, p_value: 3 })
    await h.at('2026-03-04T01:00:00Z')
    await h.tick()
    expect(await penalties(a, gid)).toEqual([])
    const stats = await h.rpc<any[]>(a, 'get_stats', { p_group: gid })
    expect(stats[0]).toMatchObject({ user_id: b, points: 10, streak: 1 })
  })

  test('a day the server never saw punishes nobody', async () => {
    const { gid, ids: [a] } = await h.group(['Asha', 'Ben'])
    await h.at('2026-03-06T10:00:00Z')
    await h.tick()
    expect(await penalties(a, gid)).toEqual([])
    const days = await h.rows(`select distinct status from day_results`)
    expect(days).toEqual([{ status: 'unobserved' }])
  })

  test('away days are skipped and must be booked in advance', async () => {
    const { gid, ids: [a, b] } = await h.group(['Asha', 'Ben'])
    await expect(h.rpc(b, 'set_away', { p_group: gid, p_from: '2026-03-02', p_to: '2026-03-03' })).rejects.toThrow('tomorrow')
    await h.rpc(b, 'set_away', { p_group: gid, p_from: '2026-03-03', p_to: '2026-03-05' })
    await missDay(gid, [a, b], [b])
    expect(await penalties(a, gid)).toEqual([])
  })

  test('days follow the group timezone', async () => {
    const { gid, ids: [a] } = await h.group(['Asha', 'Ben'], 'Asia/Kolkata')
    await h.at('2026-03-02T19:00:00Z') // already the 3rd in India
    const today = await h.rpc(a, 'get_today', { p_group: gid })
    expect(today.today).toBe('2026-03-03')
    expect(new Date(today.ends_at).toISOString()).toBe('2026-03-03T18:30:00.000Z')
  })
})

describe('penalties', () => {
  async function three() {
    const g = await h.group(['Asha', 'Ben', 'Cy'])
    await missDay(g.gid, g.ids, [g.ids[2]])
    const [p] = await penalties(g.ids[0], g.gid)
    return { ...g, pid: p.id as string }
  }
  const status = async (user: string, gid: string, pid: string) =>
    (await penalties(user, gid)).find((p) => p.id === pid)

  test('friends decide, the target cannot, and latecomers cannot', async () => {
    const { gid, ids: [a, b, c], pid, code } = await three()
    await expect(h.rpc(c, 'propose_penalty', { p_id: pid, p_body: 'Nothing at all' })).rejects.toThrow('cannot decide')
    await h.rpc(a, 'propose_penalty', { p_id: pid, p_body: '50 squats' })
    expect((await status(c, gid, pid)).proposals).toEqual([])
    await h.at('2026-03-04T01:01:00Z')
    const late = await h.user('Dee')
    await h.rpc(late, 'join_group', { p_code: code })
    await expect(h.rpc(late, 'propose_penalty', { p_id: pid, p_body: 'Sing' })).rejects.toThrow('cannot decide')

    const [{ id: proposal }] = (await status(b, gid, pid)).proposals
    await h.rpc(b, 'vote_penalty', { p_id: pid, p_proposal: proposal })
    expect(await status(c, gid, pid)).toMatchObject({ status: 'assigned', body: '50 squats' })
    await expect(h.rpc(c, 'review_penalty', { p_id: pid, p_approve: true })).rejects.toThrow('cannot decide')
  })

  test('with no proposals a pool item is assigned; one veto only', async () => {
    const { gid, ids: [, , c], pid } = await three()
    await h.at('2026-03-05T02:00:00Z')
    await h.tick()
    const first = await status(c, gid, pid)
    expect(first.status).toBe('assigned')
    expect(first.body).toBeTruthy()
    expect((await h.rpc(c, 'veto_penalty', { p_id: pid })).ok).toBe(true)
    expect((await status(c, gid, pid)).body).not.toBe(first.body)
    expect((await h.rpc(c, 'veto_penalty', { p_id: pid })).ok).toBe(false)
  })

  test('proof approved by the majority completes it', async () => {
    const { gid, ids: [a, b, c], pid } = await three()
    await h.rpc(a, 'propose_penalty', { p_id: pid, p_body: '50 squats' })
    await h.at('2026-03-04T01:05:00Z')
    await h.rpc(b, 'propose_penalty', { p_id: pid, p_body: '10 burpees' })
    expect((await status(c, gid, pid)).body).toBe('50 squats') // tie goes to the earliest
    await h.rpc(c, 'submit_penalty', { p_id: pid, p_note: 'done', p_proof: await h.photo(c, gid) })
    await h.rpc(a, 'review_penalty', { p_id: pid, p_approve: true })
    await h.rpc(b, 'review_penalty', { p_id: pid, p_approve: true })
    expect((await status(c, gid, pid)).status).toBe('completed')
  })

  test('silence approves', async () => {
    const { gid, ids: [a, b, c], pid } = await three()
    await h.rpc(a, 'propose_penalty', { p_id: pid, p_body: '50 squats' })
    await h.rpc(b, 'propose_penalty', { p_id: pid, p_body: '10 burpees' })
    await h.rpc(c, 'submit_penalty', { p_id: pid, p_note: '', p_proof: await h.photo(c, gid) })
    await h.at('2026-03-06T03:00:00Z')
    await h.tick()
    expect((await status(c, gid, pid)).status).toBe('completed')
  })

  test('two rejections fail it and escalate, stopping at level 3', async () => {
    const { gid, ids: [a, b, c], pid } = await three()
    await h.rpc(a, 'propose_penalty', { p_id: pid, p_body: '50 squats' })
    await h.rpc(b, 'propose_penalty', { p_id: pid, p_body: '10 burpees' })
    for (let i = 0; i < 2; i++) {
      await h.rpc(c, 'submit_penalty', { p_id: pid, p_note: '', p_proof: await h.photo(c, gid) })
      await h.rpc(a, 'review_penalty', { p_id: pid, p_approve: false })
      await h.rpc(b, 'review_penalty', { p_id: pid, p_approve: false })
    }
    expect((await status(c, gid, pid)).status).toBe('failed')
    expect((await penalties(a, gid)).find((p) => p.level === 2)?.status).toBe('open')

    for (const day of ['06', '12', '18', '24']) {
      await h.at(`2026-03-${day}T03:00:00Z`)
      await h.tick()
    }
    const levels = (await penalties(a, gid)).filter((p) => p.user_id === c && p.day === '2026-03-03')
    expect(levels.map((p) => p.level).sort()).toEqual([1, 2, 3])
    expect(levels.every((p) => p.status === 'failed')).toBe(true)
  })

  test('a late submission is refused and leaving voids open penalties', async () => {
    const { gid, ids: [a, , c], pid } = await three()
    await h.at('2026-03-05T02:00:00Z')
    await h.tick()
    const path = await h.photo(c, gid)
    await h.at('2026-03-09T02:00:00Z')
    expect((await h.rpc(c, 'submit_penalty', { p_id: pid, p_note: '', p_proof: path })).ok).toBe(false)
    await h.rpc(c, 'leave_group', { p_group: gid })
    const open = (await penalties(a, gid)).filter((p) => p.user_id === c && ['open', 'assigned'].includes(p.status))
    expect(open).toEqual([])
  })

  test('a group of one records the miss without a penalty', async () => {
    const { gid, ids: [a] } = await h.group(['Solo'])
    await missDay(gid, [a], [a])
    expect(await penalties(a, gid)).toEqual([])
    expect(await h.rows('select label from misses')).toEqual([{ label: 'Did not check in' }])
  })
})

test('the race counts part-done tasks', async () => {
  const h = await setup()
  await h.at('2026-03-02T09:00:00Z')
  const { gid, ids: [a] } = await h.group(['Ann'])
  await h.rpc(a, 'create_task', {
    p_group: gid, p_title: 'Water', p_emoji: '💧', p_target: 8, p_unit: 'glasses', p_weekdays: DAILY, p_proof: false, p_for_group: false,
  })
  const { tasks: [task] } = await h.rpc(a, 'get_today', { p_group: gid })
  await h.rpc(a, 'log_task', { p_task: task.id, p_value: 2 })
  const { members: [me] } = await h.rpc(a, 'get_today', { p_group: gid })
  expect([me.due, me.done, Number(me.progress)]).toEqual([1, 0, 0.25])
})

describe('taking mistakes back', () => {
  test('the first day of your own task is free, the second is not', async () => {
    const { gid, ids: [a, b] } = await h.group(['Asha', 'Ben'])
    await h.at('2026-03-03T22:50:00Z')
    for (const id of [a, b]) await h.rpc(id, 'open_app')
    const typo = await task(b, gid, { p_title: 'Steps', p_target: 80000 })
    await h.rpc(b, 'archive_task', { p_task: typo })
    const run = await task(b, gid)
    const both = await h.rpc(b, 'get_today', { p_group: gid })
    expect(both.tasks.map((t: any) => t.free)).toEqual([true, true])
    await h.at('2026-03-04T10:00:00Z')
    for (const id of [a, b]) await h.rpc(id, 'open_app')
    expect(await penalties(a, gid)).toEqual([])
    expect((await h.rpc(b, 'get_today', { p_group: gid })).tasks).toMatchObject([{ id: run, free: false }])
    await h.at('2026-03-05T01:00:00Z')
    await h.tick()
    expect((await penalties(a, gid)).map((p) => p.reasons)).toEqual([['🏃 Run']])
  })

  test('doing a task on its free first day still earns a perfect day', async () => {
    const { gid, ids: [a, b] } = await h.group(['Asha', 'Ben'])
    await h.at('2026-03-03T10:00:00Z')
    for (const id of [a, b]) await h.rpc(id, 'open_app')
    await h.rpc(b, 'log_task', { p_task: await task(b, gid), p_value: 3 })
    await task(b, gid, { p_title: 'Swim' }) // not done, and not held against them
    await h.at('2026-03-04T01:00:00Z')
    await h.tick()
    expect(await penalties(a, gid)).toEqual([])
    expect(await h.rows('select due, done, status from day_results where user_id = $1', [b]))
      .toEqual([{ due: 1, done: 1, status: 'perfect' }])
  })

  test('a group task counts from its first day', async () => {
    const { gid, ids } = await h.group(['Asha', 'Ben'])
    await task(ids[0], gid, { p_for_group: true })
    await missDay(gid, ids, [])
    expect((await penalties(ids[0], gid)).map((p) => p.reasons)).toEqual([['🏃 Run'], ['🏃 Run']])
  })

  test('undo removes the post and frees only your own photo', async () => {
    const { gid, ids: [a, b] } = await h.group(['Asha', 'Ben'])
    const tid = await task(b, gid)
    const path = await h.photo(b, gid)
    const remove = (user: string) => h.as(user, `delete from storage.objects where name = $1 returning name`, [path])
    const posts = async () => (await h.rpc<any[]>(a, 'get_feed', { p_group: gid })).filter((e) => e.type === 'task_done')
    await h.rpc(b, 'log_task', { p_task: tid, p_value: 3, p_note: '', p_proof: path })
    expect(await posts()).toHaveLength(1)
    expect(await remove(b)).toEqual([]) // still the proof for a finished task
    await h.rpc(b, 'undo_log', { p_task: tid })
    expect(await posts()).toEqual([])
    expect(await remove(a)).toEqual([])
    expect(await remove(b)).toEqual([{ name: path }])
    await h.rpc(b, 'log_task', { p_task: tid, p_value: 3 })
    expect(await posts()).toHaveLength(1)
    await h.at('2026-03-03T10:00:00Z')
    await h.rpc(b, 'undo_log', { p_task: tid }) // yesterday's post stays
    expect(await posts()).toHaveLength(1)
  })
})
