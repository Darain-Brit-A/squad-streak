import { beforeEach, describe, expect, test } from 'vitest'
import { setup, DAILY, type Harness } from './harness'

let h: Harness
beforeEach(async () => {
  h = await setup()
  await h.at('2026-03-02T10:00:00Z')
})

const task = (user: string, gid: string, extra: Record<string, unknown> = {}) =>
  h.rpc<string>(user, 'create_task', {
    p_group: gid, p_title: 'Run', p_emoji: '🏃', p_target: 1, p_unit: '',
    p_weekdays: DAILY, p_proof: false, p_for_group: false, ...extra,
  })

describe('abuse cases', () => {
  test('a removed person cannot come back with a new account and the old code', async () => {
    const { gid, ids: [admin, pest], code } = await h.group(['Asha', 'Pest'])
    await h.rpc(admin, 'remove_member', { p_group: gid, p_user: pest })
    const again = await h.user('Pest again')
    expect((await h.rpc(again, 'join_group', { p_code: code })).ok).toBe(false)
    const fresh = (await h.rpc(admin, 'get_group', { p_group: gid })).code
    expect((await h.rpc(again, 'join_group', { p_code: fresh })).ok).toBe(true)
  })

  test('adding a removed person back cannot push a group past 30', async () => {
    const { gid, ids: [admin, gone] } = await h.group(['Asha', 'Gone'])
    await h.rpc(admin, 'remove_member', { p_group: gid, p_user: gone })
    for (let i = 0; i < 29; i++) {
      const id = await h.user(`m${i}`)
      await h.db.query(`insert into group_members (group_id, user_id, active_since, active_from)
        values ($1, $2, now(), '2026-03-03')`, [gid, id])
    }
    await expect(h.rpc(admin, 'readmit_member', { p_group: gid, p_user: gone })).rejects.toThrow('full')
  })

  test('a member cannot flood the group by adding and stopping tasks', async () => {
    const { gid, ids: [, b] } = await h.group(['Asha', 'Ben'])
    for (let i = 0; i < 40; i++) await h.rpc(b, 'archive_task', { p_task: await task(b, gid) })
    await expect(task(b, gid)).rejects.toThrow('too many')
    await h.at('2026-03-03T10:00:00Z')
    await task(b, gid)
  })

  test('nor by booking and cancelling away time', async () => {
    const { gid, ids: [, b] } = await h.group(['Asha', 'Ben'])
    const book = () => h.rpc(b, 'set_away', { p_group: gid, p_from: '2026-03-10', p_to: '2026-03-10' })
    for (let i = 0; i < 5; i++) {
      await book()
      const [away] = (await h.rpc(b, 'get_group', { p_group: gid })).away
      await h.rpc(b, 'end_away', { p_id: away.id })
    }
    await expect(book()).rejects.toThrow('too many')
  })

  test('a task cannot carry an endless list of days', async () => {
    const { gid, ids: [a] } = await h.group(['Asha'])
    await expect(task(a, gid, { p_weekdays: Array(1000).fill(1) })).rejects.toThrow('weekdays')
  })
})
