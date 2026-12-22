-- Run this once, after setup.sql. It judges missed days every hour even if nobody opens the app.
create extension if not exists pg_cron;
select cron.schedule('squad-tick', '7 * * * *', 'select private.tick()');
