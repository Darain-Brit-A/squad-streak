// Prints a fresh set of push keys. Run once: npm run push-keys
import { generateKeyPairSync, randomBytes } from 'node:crypto'

const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
const jwk = privateKey.export({ format: 'jwk' })
const bytes = (s) => Buffer.from(s, 'base64url')

console.log(`
1. Put this in public/config.js (safe to publish):
   vapidPublicKey: '${Buffer.concat([Buffer.from([4]), bytes(jwk.x), bytes(jwk.y)]).toString('base64url')}'

2. Add these as Supabase Edge Function secrets (keep them private):
   VAPID_PUBLIC_KEY   the same key as above
   VAPID_PRIVATE_KEY  ${jwk.d}
   VAPID_SUBJECT      mailto:your-email@example.com
   CRON_SECRET        ${randomBytes(24).toString('base64url')}

3. Use the same CRON_SECRET in supabase/push.sql when you run it.
`)
