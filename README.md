# Squad Streak 🔥

A habit, workout and task tracker for friend groups. Miss your check-in or a task and your friends pick your penalty.
It installs on any phone from the browser, with no app store.

**Open it:** <https://darain-brit-a.github.io/squad-streak/>

**Set it up for your friends:** [docs/SETUP.md](docs/SETUP.md)

## How it works

1. Opening the app each day is your check-in.
2. Add habits (yes/no or a number such as km, reps or pages), optionally with photo proof. Admins can set group tasks.
3. At midnight (group timezone), a missed check-in or task creates **one** penalty for that day.
4. Friends suggest and vote for 24 hours. With no suggestion, one is picked from the group's backup list.
5. You have 2 days (adjustable) to do it and send a photo. Friends approve or reject. No answer counts as approval.
6. Fail and it escalates, up to level 3, then the wall of shame.

Fair play: you get one veto for unsafe or impossible penalties, you can book away days in advance, your join day
never counts, a task you add for yourself is free on its first day, and days when the server was down punish nobody.

## Features

Accounts · invite codes · multiple groups · personal and group tasks · weekday schedules · photo proof ·
live friend progress · penalties with voting and review · activity feed with reactions · leaderboard, streaks and
12-week heatmap · wall of shame · away mode · push reminders · nudge through WhatsApp etc. · dark mode · installable · demo mode

**Ideas for later:** email password reset, comments, challenging a suspicious log, team battles,
workout templates and personal records, weight charts, badges, Google sign-in, data export, Apple Health / Google Fit.

## Built with

React + TypeScript + Vite, Supabase (Postgres, Auth, Storage, Realtime, pg_cron), GitHub Pages.
All rules live in the database ([`supabase/migrations`](supabase/migrations)), so nobody can cheat from their phone.

```powershell
npm install
npm run dev      # demo mode at http://localhost:5173
npm test         # database rules, no Supabase account needed
npm run deploy   # publish to GitHub Pages
```
