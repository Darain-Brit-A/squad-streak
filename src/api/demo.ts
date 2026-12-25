// Demo mode: the real database rules running inside the browser, with three made-up friends.
import { PGlite } from '@electric-sql/pglite'
import stub from './stub.sql?raw'
import m1 from '../../supabase/migrations/001_tables.sql?raw'
import m2 from '../../supabase/migrations/002_private.sql?raw'
import m3 from '../../supabase/migrations/003_rpc.sql?raw'
import m4 from '../../supabase/migrations/004_access.sql?raw'
import m6 from '../../supabase/migrations/006_progress.sql?raw'
import m7 from '../../supabase/migrations/007_second_chances.sql?raw'
import m9 from '../../supabase/migrations/009_abuse_limits.sql?raw'
import { plainError } from '../lib/errors'
import { FRIENDS } from './friends'
import type { Api } from './types'

const KEY = 'squad-demo-user'

export async function demoApi() {
  const db = new PGlite('idb://squad-streak-demo')
  const listeners = new Set<() => void>()
  let me = localStorage.getItem(KEY) || FRIENDS[0].id

  const setClock = (days: number) => db.exec(`create or replace function private.now() returns timestamptz
    language sql stable set search_path = '' as $$ select pg_catalog.now() + interval '${days} days' $$`)

  async function as<T>(user: string, sql: string, params: unknown[] = []) {
    return db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: user })])
      await tx.exec('set local role authenticated')
      return (await tx.query<T>(sql, params)).rows
    })
  }
  async function call<T>(user: string, name: string, args: Record<string, unknown> = {}): Promise<T> {
    const keys = Object.keys(args)
    const list = keys.map((k, i) => `${k} => $${i + 1}`).join(', ')
    const rows = await as<{ r: T }>(user, `select public.${name}(${list}) as r`, keys.map((k) => args[k]))
    return rows[0].r
  }

  async function seed() {
    await db.exec(stub)
    for (const sql of [m1, m2, m3, m4]) await db.exec(sql)
    await db.exec('create table demo_files (path text primary key, url text); create table demo_clock (days int); insert into demo_clock values (0)')
    for (const f of FRIENDS) {
      await db.query('insert into auth.users (id) values ($1)', [f.id])
      await call(f.id, 'save_profile', { p_name: f.name, p_emoji: f.emoji })
    }
    const [you, priya, sam] = FRIENDS.map((f) => f.id)
    const gid = await call<string>(you, 'create_group', {
      p_name: 'Demo Squad', p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    })
    const { code } = await call<{ code: string }>(you, 'get_group', { p_group: gid })
    for (const id of [priya, sam]) await call(id, 'join_group', { p_code: code })
    const add = (user: string, title: string, emoji: string, target: number, unit: string) =>
      call(user, 'create_task', {
        p_group: gid, p_title: title, p_emoji: emoji, p_target: target, p_unit: unit,
        p_weekdays: [1, 2, 3, 4, 5, 6, 7], p_proof: false, p_for_group: false,
      })
    await add(you, 'Workout', '💪', 30, 'min')
    await add(you, 'Water', '💧', 8, 'glasses')
    await add(priya, 'Run', '🏃', 3, 'km')
    await add(sam, 'Read', '📖', 10, 'pages')
  }

  const exists = await db.query<{ ok: boolean }>(`select to_regclass('public.demo_clock') is not null as ok`)
  if (!exists.rows[0].ok) await seed()
  // These only replace functions, so demos saved earlier get them too.
  await db.exec(m6)
  await db.exec(m7)
  await db.exec(m9)
  const clock = await db.query<{ days: number }>('select days from demo_clock')
  let offset = clock.rows[0].days
  await setClock(offset)

  const changed = () => listeners.forEach((f) => f())
  const READS = /^(get_|open_app)/

  const api: Api & { me(): string; switchTo(id: string): void; skipDay(): Promise<void>; reset(): void } = {
    demo: true,
    now: () => Date.now() + offset * 86400_000,
    me: () => me,
    switchTo(id) {
      me = id
      localStorage.setItem(KEY, id)
    },
    async skipDay() {
      await db.exec('select private.tick()')
      const { rows } = await db.query<{ days: number }>('update demo_clock set days = days + 1 returning days')
      offset = rows[0].days
      await setClock(offset)
      await db.exec('select private.tick()')
      changed()
    },
    reset() {
      localStorage.removeItem(KEY)
      indexedDB.deleteDatabase('/pglite/squad-streak-demo')
      location.hash = ''
      location.reload()
    },
    session: async () => me,
    signUp: async () => {},
    signIn: async () => {},
    signOut: async () => api.switchTo(FRIENDS[0].id),
    onSignedOut: () => () => {},
    changePassword: async () => { throw new Error('Passwords are not used in demo mode.') },
    async rpc(name, args) {
      const result = await call<any>(me, name, args).catch((e) => { throw new Error(plainError(e.message)) })
      if (!READS.test(name)) changed()
      return result
    },
    async uploadProof(groupId, photo) {
      const path = `${groupId}/${me}/${crypto.randomUUID()}.jpg`
      const url = await new Promise<string>((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result as string)
        reader.readAsDataURL(photo)
      })
      await as(me, `insert into storage.objects (bucket_id, name) values ('proofs', $1)`, [path])
      await db.query('insert into demo_files values ($1, $2)', [path, url])
      return path
    },
    async proofUrl(path) {
      const { rows } = await db.query<{ url: string }>('select url from demo_files where path = $1', [path])
      return rows[0]?.url ?? null
    },
    async deleteProof(path) {
      const gone = await as(me, 'delete from storage.objects where name = $1 returning name', [path])
      if (gone.length) await db.query('delete from demo_files where path = $1', [path])
    },
    deleteOldProofs: async () => {},
    subscribe(_groupId, onChange) {
      listeners.add(onChange)
      return () => void listeners.delete(onChange)
    },
  }
  return api
}

export type DemoApi = Awaited<ReturnType<typeof demoApi>>
