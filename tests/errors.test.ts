import { expect, test } from 'vitest'
import { plainError } from '../src/lib/errors'
import { setup } from './harness'

test('real database refusals read as plain sentences', async () => {
  const h = await setup()
  await h.at('2026-03-02T10:00:00Z')
  const { gid, ids: [a] } = await h.group(['Asha'])
  const said = (name: string, args: Record<string, unknown>) =>
    h.rpc(a, name, args).then(() => 'no error', (e) => plainError(e.message))
  const add = { p_group: gid, p_title: 'Run', p_emoji: '🏃', p_target: 3, p_unit: '', p_weekdays: [1], p_proof: false, p_for_group: false }
  expect(await said('save_profile', { p_name: '  ', p_emoji: '🙂' })).toMatch('Enter a name')
  expect(await said('create_group', { p_name: ' ', p_timezone: 'UTC' })).toMatch('group name')
  expect(await said('create_task', { ...add, p_title: ' ' })).toMatch('Give the task a name')
  expect(await said('create_task', { ...add, p_target: 2_000_000 })).toMatch('daily target')
  expect(await said('add_pool_item', { p_group: gid, p_body: '   ' })).toMatch('3 to 140')
  const tid = await h.rpc(a, 'create_task', add)
  expect(await said('log_task', { p_task: tid, p_value: -1 })).toMatch('from 0')
  await h.at('2026-03-03T10:00:00Z')
  expect(await said('log_task', { p_task: tid, p_value: 1 })).toBe('That task is not due today')
  expect(plainError('TypeError: Failed to fetch')).toMatch('No connection')
})
