import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')

export async function setup() {
  const db = new PGlite()
  await db.exec(read('../src/api/stub.sql'))
  for (const f of readdirSync(new URL('../supabase/migrations/', import.meta.url)).sort()) {
    await db.exec(read(`../supabase/migrations/${f}`))
  }

  async function at(iso: string) {
    await db.exec(`create or replace function private.now() returns timestamptz
      language sql stable set search_path = '' as $f$ select '${iso}'::timestamptz $f$`)
  }

  /** Run SQL exactly as a signed-in client would. */
  async function as<T = any>(user: string, sql: string, params: any[] = []): Promise<T[]> {
    return db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: user })])
      await tx.exec('set local role authenticated')
      return (await tx.query<T>(sql, params)).rows
    })
  }

  async function rpc<T = any>(user: string, name: string, args: Record<string, unknown> = {}): Promise<T> {
    const keys = Object.keys(args)
    const list = keys.map((k, i) => `${k} => $${i + 1}`).join(', ')
    const rows = await as(user, `select public.${name}(${list}) as r`, keys.map((k) => args[k]))
    return rows[0].r as T
  }

  let n = 0
  async function user(name: string) {
    const id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
    await db.query('insert into auth.users (id) values ($1)', [id])
    await rpc(id, 'save_profile', { p_name: name, p_emoji: '🙂' })
    return id
  }

  /** A group created by the first name, joined by the rest. */
  async function group(names: string[], tz = 'UTC') {
    const ids: string[] = []
    for (const name of names) ids.push(await user(name))
    const gid = await rpc<string>(ids[0], 'create_group', { p_name: 'Squad', p_timezone: tz })
    const { code } = await rpc(ids[0], 'get_group', { p_group: gid })
    for (const id of ids.slice(1)) await rpc(id, 'join_group', { p_code: code })
    return { gid, ids, code: code as string }
  }

  async function photo(user: string, gid: string, file = Math.random().toString(36).slice(2)) {
    const path = `${gid}/${user}/${file}.jpg`
    await as(user, `insert into storage.objects (bucket_id, name) values ('proofs', $1)`, [path])
    return path
  }

  const rows = async <T = any>(sql: string, params: any[] = []) => (await db.query<T>(sql, params)).rows
  const tick = () => db.exec('select private.tick()')

  return { db, at, as, rpc, user, group, photo, rows, tick }
}

export type Harness = Awaited<ReturnType<typeof setup>>
export const DAILY = [1, 2, 3, 4, 5, 6, 7]
