// Sends due reminders. Runs as a Supabase Edge Function, called every 15 minutes by pg_cron.
// Turn "Verify JWT" OFF for it: the x-cron-secret header below protects it instead.
// Secrets to set: CRON_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto: or https:).
import webpush from 'npm:web-push@3.6.7'

const env = (name: string) => {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`Missing secret ${name}`)
  return value
}

async function database(fn: string, args: Record<string, unknown> = {}) {
  const key = env('SUPABASE_SERVICE_ROLE_KEY')
  const response = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(args),
  })
  if (!response.ok) throw new Error(`${fn} failed: ${response.status} ${await response.text()}`)
  return response.status === 204 ? null : response.json()
}

interface Message { endpoint: string; p256dh: string; auth: string; title: string; body: string; url: string; tag: string }

async function send(m: Message) {
  const request = webpush.generateRequestDetails(
    { endpoint: m.endpoint, keys: { p256dh: m.p256dh, auth: m.auth } },
    JSON.stringify({ title: m.title, body: m.body, url: m.url, tag: m.tag }),
    {
      TTL: 6 * 3600,
      urgency: 'high',
      vapidDetails: { subject: env('VAPID_SUBJECT'), publicKey: env('VAPID_PUBLIC_KEY'), privateKey: env('VAPID_PRIVATE_KEY') },
    },
  )
  const headers = new Headers(request.headers as Record<string, string>)
  headers.delete('content-length') // fetch sets it
  const response = await fetch(request.endpoint, { method: 'POST', headers, body: request.body })
  // 404 or 410 means the app was uninstalled or permission withdrawn.
  if (response.status === 404 || response.status === 410) await database('drop_push', { p_endpoint: m.endpoint })
  if (!response.ok) console.warn('push rejected', response.status, await response.text())
  return response.ok
}

Deno.serve(async (request) => {
  if (request.headers.get('x-cron-secret') !== env('CRON_SECRET')) return new Response('Forbidden', { status: 403 })
  const messages: Message[] = await database('due_reminders')
  const results = await Promise.allSettled(messages.map(send))
  const sent = results.filter((r) => r.status === 'fulfilled' && r.value).length
  return Response.json({ due: messages.length, sent })
})
