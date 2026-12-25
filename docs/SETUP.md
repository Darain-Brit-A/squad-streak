# Connect your friends (free, about 10 minutes)

Until you do this the app runs in **demo mode**: everything stays on one device.

## 1. Create the free backend

1. Sign up at <https://supabase.com> and create a **Free** project. Pick the region closest to you and save the database password.
2. Open **SQL Editor → New query**, paste all of [`supabase/setup.sql`](../supabase/setup.sql) and press **Run**. Run it once only.
3. New query again, paste [`supabase/cron.sql`](../supabase/cron.sql) and **Run**. This judges missed days every hour.
4. Open **Authentication → Sign In / Providers → Email** and turn **Confirm email** off.
   Supabase's built-in email only reaches your own team, so friends could never confirm.

Already set up before December 23, 2026? Run [`007_second_chances.sql`](../supabase/migrations/007_second_chances.sql) once in the SQL Editor. Then run [`008_reminders_free_day.sql`](../supabase/migrations/008_reminders_free_day.sql) too, if you have run the reminders file. Also run [`009_abuse_limits.sql`](../supabase/migrations/009_abuse_limits.sql) once.

## 2. Point the app at it

1. In Supabase, open **Project Settings → API Keys** and copy the **Project URL** and the **publishable** key (`sb_publishable_…`).
2. Put both in [`public/config.js`](../public/config.js).
3. Publish:

```powershell
npm install
npm run deploy
```

**Never** put the `secret` / `service_role` key in the app. The publishable key is meant to be public: the database rules decide what each person can do.

## 3. Turn on reminders (optional, free)

1. Make your keys. This prints them once; keep the private key and secret to yourself.

```powershell
npm run push-keys
```

2. In Supabase, open **Edge Functions → Deploy a new function → Via editor**. Name it exactly `push`,
   replace the sample code with [`supabase/functions/push/index.ts`](../supabase/functions/push/index.ts) and deploy.
3. In that function's settings, turn **Verify JWT** off. The function checks your secret instead.
4. Under **Edge Functions → Secrets**, add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` and `CRON_SECRET`.
5. In the SQL Editor, paste [`supabase/push.sql`](../supabase/push.sql), replace `YOUR_PROJECT_REF` (the first part of your
   project URL) and `YOUR_CRON_SECRET`, and run it. Don't save the secret into the repository.
6. Put the public key in `public/config.js` as `vapidPublicKey` and run `npm run deploy`.
7. Each friend opens **Me → Turn on reminders**. On iPhone this only works in the app added to the Home Screen (iOS 16.4 or newer).

If you ran `setup.sql` before reminders existed, first run [`005_push.sql`](../supabase/migrations/005_push.sql) on its own.

To check it, run `select status_code, content from net._http_response order by created desc limit 5;` after 15 minutes.
You should see status 200.

## 4. Invite the squad

1. Open the site, create your account and your group.
2. In **Me**, tap **Share invite** and send it to your friends.
3. They install it: **iPhone** Safari → Share → Add to Home Screen. **Android** Chrome → ⋮ → Install app.
   If the installed app asks them to sign in again, they can type the invite code by hand.
4. When everyone has joined, turn off **Authentication → Sign In / Providers → Allow new users to sign up**, since the site is public.

## Check it once on the real project

The automated tests use a local database, so try these after setup: sign up on two phones, upload a photo,
watch one phone update when the other completes a task, and run `select * from cron.job_run_details;` after an hour.

## Running it

**Someone forgot their password** (SQL Editor):

```sql
update auth.users
set encrypted_password = extensions.crypt('a-new-temporary-password', extensions.gen_salt('bf'))
where email = 'friend@example.com';
```

**Project paused.** Free projects pause after about a week without activity. Open the Supabase dashboard and press **Restore**.
Days when the server was not reachable do not create penalties.

**Backups.** The free plan has none. Now and then, use **Table Editor → Export to CSV**, or `pg_dump` with the connection string.

## Free-tier limits (checked December 2026)

| Service | Limit | What it means for a friend group |
|---|---|---|
| [Supabase Free](https://supabase.com/pricing) | 500 MB database, 1 GB files, 5 GB egress, 2 active projects | Photos are the first limit. They are shrunk to about 100 KB and deleted after 30 days |
| [Project pausing](https://supabase.com/docs/guides/platform/free-project-pausing) | Pauses after a week of low activity | Daily use keeps it awake |
| [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) | 1 GB site, 100 GB a month, not for commercial services | Fine for friends |

GitHub advises against using Pages for sensitive transactions such as passwords. Here the password goes over HTTPS
straight to Supabase and never to GitHub. If you would rather not have the login page on Pages at all, run
`npm run build` and upload the `dist` folder to [Cloudflare Pages](https://developers.cloudflare.com/pages/get-started/direct-upload/), also free.
