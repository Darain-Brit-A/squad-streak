# Connect your friends (free, about 10 minutes)

Until you do this the app runs in **demo mode**: everything stays on one device.

## 1. Create the free backend

1. Sign up at <https://supabase.com> and create a **Free** project. Pick the region closest to you and save the database password.
2. Open **SQL Editor → New query**, paste all of [`supabase/setup.sql`](../supabase/setup.sql) and press **Run**. Run it once only.
3. New query again, paste [`supabase/cron.sql`](../supabase/cron.sql) and **Run**. This judges missed days every hour.
4. Open **Authentication → Sign In / Providers → Email** and turn **Confirm email** off.
   Supabase's built-in email only reaches your own team, so friends could never confirm.

## 2. Point the app at it

1. In Supabase, open **Project Settings → API Keys** and copy the **Project URL** and the **publishable** key (`sb_publishable_…`).
2. Put both in [`public/config.js`](../public/config.js).
3. Publish:

```powershell
npm install
npm run deploy
```

**Never** put the `secret` / `service_role` key in the app. The publishable key is meant to be public: the database rules decide what each person can do.

## 3. Invite the squad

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
