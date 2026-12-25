import { beforeEach, describe, expect, test } from 'vitest'
import { setup, DAILY, type Harness } from './harness'

let h: Harness
beforeEach(async () => {
  h = await setup()
  await h.at('2026-03-02T10:00:00Z')
})

const sub = (user: string, name: string) =>
  h.rpc(user, 'save_push', {
    p_endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, p_p256dh: 'k'.repeat(87), p_auth: 'a'.repeat(22),
  })
const due = async () => (await h.rows<{ r: any[] }>('select public.due_reminders() as r'))[0].r

describe('push reminders', () => {
  test('evening nudge and last call go out once each, only when something is left', async () => {
    const { gid, ids: [a, b] } = await h.group(['Asha', 'Ben'])
    await sub(b, 'ben')
    const tid = await h.rpc(b, 'create_task', {
      p_group: gid, p_title: 'Run', p_emoji: '🏃', p_target: 1, p_unit: '', p_weekdays: DAILY, p_proof: false, p_for_group: false,
    })
    await h.at('2026-03-03T12:00:00Z')
    expect(await due()).toEqual([])
    await h.at('2026-03-03T19:05:00Z')
    expect((await due()).map((m) => m.body)).toEqual(['You have not checked in today.'])
    expect(await due()).toEqual([])
    await h.rpc(b, 'open_app')
    await h.at('2026-03-03T22:05:00Z')
    expect((await due()).map((m) => m.body)).toEqual(['Last call! 1 task left today.'])
    await h.rpc(b, 'log_task', { p_task: tid, p_value: 1 })
    await h.at('2026-03-04T19:05:00Z')
    await h.rpc(b, 'open_app')
    await h.rpc(b, 'log_task', { p_task: tid, p_value: 1 })
    expect((await due()).filter((m) => m.url === '#/today')).toEqual([])
    expect(a).toBeTruthy()
  })

  test('no nudge for your own task on the day you add it, because missing it costs nothing', async () => {
    const { gid, ids: [, b] } = await h.group(['Asha', 'Ben'])
    await sub(b, 'ben')
    await h.at('2026-03-03T12:00:00Z')
    await h.rpc(b, 'open_app')
    await h.rpc(b, 'create_task', {
      p_group: gid, p_title: 'Run', p_emoji: '🏃', p_target: 1, p_unit: '', p_weekdays: DAILY, p_proof: false, p_for_group: false,
    })
    await h.at('2026-03-03T19:05:00Z')
    expect(await due()).toEqual([])
    await h.at('2026-03-04T19:05:00Z')
    await h.rpc(b, 'open_app')
    expect((await due()).map((m) => m.body)).toContain('1 task left today.')
  })

  test('friends are told to pick a penalty, but not at night', async () => {
    const { ids: [a, b] } = await h.group(['Asha', 'Ben'])
    await sub(a, 'asha')
    await h.at('2026-03-03T10:00:00Z')
    await h.tick()
    await h.rpc(a, 'open_app')
    await h.at('2026-03-04T01:00:00Z')
    expect(await due()).toEqual([])
    await h.at('2026-03-04T09:00:00Z')
    await h.rpc(a, 'open_app')
    expect((await due()).map((m) => m.body)).toEqual(['Ben missed a day. Pick the penalty!'])
    expect(b).toBeTruthy()
  })

  test('only real push services, five devices, and no client access to the sender', async () => {
    const { ids: [a, b] } = await h.group(['Asha', 'Ben'])
    await expect(h.rpc(a, 'save_push', {
      p_endpoint: 'https://evil.example.com/x', p_p256dh: 'k'.repeat(87), p_auth: 'a'.repeat(22),
    })).rejects.toThrow('not supported')
    await expect(h.rpc(a, 'due_reminders')).rejects.toThrow('permission denied')
    for (let i = 0; i < 7; i++) await sub(a, `d${i}`)
    expect(await h.rows('select count(*)::int as n from push_subscriptions')).toEqual([{ n: 5 }])
    await h.rpc(b, 'delete_push', { p_endpoint: 'https://fcm.googleapis.com/fcm/send/d6' })
    expect(await h.rows('select count(*)::int as n from push_subscriptions')).toEqual([{ n: 5 }])
  })
})
