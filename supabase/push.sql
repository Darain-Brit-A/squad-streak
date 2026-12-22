-- Run after deploying the "push" Edge Function. Replace the two placeholders in the SQL Editor only:
-- do not save your secret in this file, the repository is public.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('squad-push', '*/15 * * * *', $job$
  select net.http_post(
    url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/push',
    headers := '{"Content-Type": "application/json", "x-cron-secret": "YOUR_CRON_SECRET"}'::jsonb,
    timeout_milliseconds := 20000
  );
$job$);
