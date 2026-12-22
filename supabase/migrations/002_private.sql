-- Internal logic. Nothing here is callable by clients except the four helpers policies use.

create schema if not exists private;
grant usage on schema private to authenticated;

-- Every rule reads the clock from here so tests (and demo mode) can move time.
create or replace function private.now() returns timestamptz
language sql stable set search_path = '' as $$ select pg_catalog.now() $$;

create or replace function private.uid() returns uuid
language plpgsql stable set search_path = '' as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'Please sign in'; end if;
  return u;
end $$;

create or replace function private.is_member(gid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_members m
                 where m.group_id = gid and m.user_id = auth.uid() and m.status = 'active')
$$;

create or replace function private.require_member(gid uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := private.uid();
begin
  if not private.is_member(gid) then raise exception 'Not found'; end if;
  return u;
end $$;

create or replace function private.require_admin(gid uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := private.require_member(gid);
begin
  if not exists (select 1 from public.group_members where group_id = gid and user_id = u and role = 'admin') then
    raise exception 'Only a group admin can do that';
  end if;
  return u;
end $$;

create or replace function private.today(gid uuid) returns date
language sql stable security definer set search_path = '' as $$
  select (private.now() at time zone g.timezone)::date from public.groups g where g.id = gid
$$;

-- Moment the given local day starts in the group's timezone (DST safe).
create or replace function private.day_start(gid uuid, d date) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select d::timestamp at time zone g.timezone from public.groups g where g.id = gid
$$;

create or replace function private.log_event(gid uuid, actor uuid, subject uuid, kind text, info jsonb default '{}')
returns void language sql security definer set search_path = '' as $$
  insert into public.events (group_id, actor_id, subject_id, type, data, at)
  values (gid, actor, subject, kind, info, private.now())
$$;

-- Friends allowed to decide a penalty: active members who were already in when it was created.
create or replace function private.eligible(pid uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.user_id from public.penalties p
  join public.group_members m on m.group_id = p.group_id
  where p.id = pid and m.status = 'active' and m.user_id <> p.user_id and m.active_since <= p.created_at
$$;

create or replace function private.assign_penalty(pid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.penalties;
  chosen uuid;
  txt text;
  due date;
begin
  select * into p from public.penalties where id = pid;

  select pr.id, pr.body into chosen, txt
  from public.penalty_proposals pr
  left join public.penalty_votes v on v.proposal_id = pr.id
  where pr.penalty_id = pid and not pr.vetoed
  group by pr.id
  order by count(v.voter_id) desc, pr.created_at, pr.id
  limit 1;

  if txt is null then
    select body into txt from public.penalty_pool
    where group_id = p.group_id and body is distinct from p.body
    order by random() limit 1;
  end if;
  if txt is null then
    txt := case when p.body is distinct from 'Do 20 squats' then 'Do 20 squats' else 'Hold a 1 minute plank' end;
  end if;

  select private.today(p.group_id) + g.penalty_days + 1 into due from public.groups g where g.id = p.group_id;

  update public.penalties set status = 'assigned', body = txt, chosen_proposal_id = chosen,
    assigned_at = private.now(), due_at = private.day_start(p.group_id, due)
  where id = pid;
  perform private.log_event(p.group_id, null, p.user_id, 'penalty_assigned', jsonb_build_object('body', txt));
end $$;

create or replace function private.open_penalty(gid uuid, target uuid, d date, lvl int, parent uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare t timestamptz := private.now();
begin
  -- No friends to decide, or already three unfinished: the miss is recorded but no penalty.
  if not exists (select 1 from public.group_members
                 where group_id = gid and status = 'active' and user_id <> target and active_since <= t) then
    return;
  end if;
  if (select count(*) from public.penalties
      where group_id = gid and user_id = target and status in ('open', 'assigned', 'submitted')) >= 3 then
    return;
  end if;
  insert into public.penalties (group_id, user_id, day, level, parent_id, open_until, created_at)
  values (gid, target, d, lvl, parent, t + interval '24 hours', t)
  on conflict do nothing;
  if found then
    perform private.log_event(gid, null, target, 'penalty_opened', jsonb_build_object('level', lvl, 'day', d));
  end if;
end $$;

create or replace function private.fail_penalty(pid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.penalties;
begin
  update public.penalties set status = 'failed', closed_at = private.now() where id = pid returning * into p;
  perform private.log_event(p.group_id, null, p.user_id, 'penalty_failed', jsonb_build_object('body', p.body));
  if p.level < 3 then
    perform private.open_penalty(p.group_id, p.user_id, p.day, p.level + 1, p.id);
  end if;
end $$;

-- All time and vote driven penalty moves. Safe to call at any moment, any number of times.
create or replace function private.advance_group(gid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.penalties;
  t timestamptz := private.now();
  n int;
  yes int;
  no int;
  changed boolean;
  rejected boolean;
begin
  perform 1 from public.groups where id = gid for update;
  loop
    changed := false;
    for p in select * from public.penalties
             where group_id = gid and status in ('open', 'assigned', 'submitted')
             order by created_at, id for update
    loop
      select count(*) into n from private.eligible(p.id);

      if n = 0 or not exists (select 1 from public.group_members
                              where group_id = gid and user_id = p.user_id and status = 'active') then
        update public.penalties set status = 'voided', closed_at = t where id = p.id;
        changed := true;

      elsif p.status = 'open' then
        if p.open_until <= t or (select count(*) from public.penalty_votes v
             where v.penalty_id = p.id and v.voter_id in (select private.eligible(p.id))) >= n then
          perform private.assign_penalty(p.id);
          changed := true;
        end if;

      elsif p.status = 'assigned' then
        if p.due_at <= t then
          perform private.fail_penalty(p.id);
          changed := true;
        end if;

      else -- submitted
        select count(*) filter (where approve), count(*) filter (where not approve) into yes, no
        from public.penalty_reviews r
        where r.penalty_id = p.id and r.attempt = p.attempts and r.reviewer_id in (select private.eligible(p.id));

        rejected := null;
        if yes * 2 > n then rejected := false;
        elsif no * 2 > n then rejected := true;
        elsif yes + no >= n or p.review_until <= t then rejected := no > yes; -- tie or silence approves
        end if;

        if rejected is false then
          update public.penalties set status = 'completed', closed_at = t where id = p.id;
          perform private.log_event(gid, null, p.user_id, 'penalty_completed', jsonb_build_object('body', p.body));
          changed := true;
        elsif rejected is true then
          if p.attempts >= 2 then
            perform private.fail_penalty(p.id);
          else
            update public.penalties set status = 'assigned', due_at = greatest(p.due_at, t + interval '24 hours')
            where id = p.id;
            perform private.log_event(gid, null, p.user_id, 'penalty_rejected', '{}');
          end if;
          changed := true;
        end if;
      end if;
    end loop;
    exit when not changed;
  end loop;
end $$;

-- Judge every finished day that has not been judged yet.
create or replace function private.settle_group(gid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  g public.groups;
  m public.group_members;
  d date;
  yesterday date;
  observed boolean;
  n_due int;
  n_done int;
  n_miss int;
  checked boolean;
  st text;
  pts int;
begin
  select * into g from public.groups where id = gid for update;
  yesterday := private.today(gid) - 1;
  d := greatest(g.settled_through + 1, yesterday - 60);

  while d <= yesterday loop
    -- If nothing reached the server that whole day it was probably paused: nobody is punished.
    select exists (select 1 from public.ticks
                   where hour >= private.day_start(gid, d) and hour < private.day_start(gid, d + 1)) into observed;

    for m in select * from public.group_members
             where group_id = gid and status = 'active' and active_from <= d order by user_id
    loop
      select count(*), count(l.task_id) filter (where l.done) into n_due, n_done
      from public.tasks t
      left join public.task_logs l on l.task_id = t.id and l.user_id = m.user_id and l.day = d
      where t.group_id = gid and (t.owner_id is null or t.owner_id = m.user_id)
        and t.starts_on <= d and (t.ends_on is null or t.ends_on >= d)
        and extract(isodow from d)::smallint = any (t.weekdays);

      checked := exists (select 1 from public.checkins where group_id = gid and user_id = m.user_id and day = d);
      n_miss := 0;

      if not observed then
        st := 'unobserved'; pts := 0;
      elsif exists (select 1 from public.away_periods
                    where group_id = gid and user_id = m.user_id and d between from_day and to_day) then
        st := 'away'; pts := 0;
      else
        if g.require_checkin and not checked then
          insert into public.misses (group_id, user_id, day, reason, label)
          values (gid, m.user_id, d, 'checkin', 'Did not check in') on conflict do nothing;
          n_miss := n_miss + 1;
        end if;

        insert into public.misses (group_id, user_id, day, reason, task_id, label)
        select gid, m.user_id, d, 'task', t.id, t.emoji || ' ' || t.title
        from public.tasks t
        where t.group_id = gid and (t.owner_id is null or t.owner_id = m.user_id)
          and t.starts_on <= d and (t.ends_on is null or t.ends_on >= d)
          and extract(isodow from d)::smallint = any (t.weekdays)
          and not exists (select 1 from public.task_logs l
                          where l.task_id = t.id and l.user_id = m.user_id and l.day = d and l.done)
        on conflict do nothing;
        n_miss := n_miss + (n_due - n_done);

        if n_miss > 0 then
          st := case when n_done = 0 then 'missed' else 'partial' end;
          pts := case when n_done = 0 then 0 else floor(8.0 * n_done / n_due)::int end;
        elsif n_due = 0 then
          st := 'rest'; pts := 1;
        else
          st := 'perfect'; pts := 10;
        end if;
      end if;

      insert into public.day_results (group_id, user_id, day, due, done, checked_in, status, score)
      values (gid, m.user_id, d, n_due, n_done, checked, st, pts) on conflict do nothing;

      -- One penalty per missed day, however many things were missed.
      if found and n_miss > 0 then
        perform private.open_penalty(gid, m.user_id, d, 1, null);
      end if;
    end loop;

    update public.groups set settled_through = d where id = gid;
    d := d + 1;
  end loop;
end $$;

create or replace function private.beat() returns void
language sql security definer set search_path = '' as $$
  insert into public.ticks (hour) values (date_trunc('hour', private.now())) on conflict do nothing
$$;

-- Hourly job (cron.sql). The app also settles on open, so a missed run is harmless.
create or replace function private.tick() returns void
language plpgsql security definer set search_path = '' as $$
declare gid uuid;
begin
  perform private.beat();
  for gid in select id from public.groups order by id loop
    begin
      perform private.settle_group(gid);
      perform private.advance_group(gid);
    exception when others then
      raise warning 'tick failed for group %: %', gid, sqlerrm;
    end;
  end loop;
  delete from public.ticks where hour < private.now() - interval '90 days';
  delete from public.join_attempts where at < private.now() - interval '1 day';
  if to_regclass('cron.job_run_details') is not null then
    execute 'delete from cron.job_run_details where end_time < now() - interval ''7 days''';
  end if;
end $$;

-- Proof photos live at {group_id}/{user_id}/{file}.jpg
create or replace function private.can_upload(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select split_part(path, '/', 2) = auth.uid()::text
     and exists (select 1 from public.group_members m
                 where m.group_id::text = split_part(path, '/', 1) and m.user_id = auth.uid() and m.status = 'active')
     and (select count(*) from storage.objects o
          where o.bucket_id = 'proofs' and o.name like '%/' || auth.uid()::text || '/%'
            and o.created_at > private.now() - interval '24 hours') < 30
$$;

create or replace function private.can_read_proof(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_members m
                 where m.group_id::text = split_part(path, '/', 1) and m.user_id = auth.uid() and m.status = 'active')
$$;

create or replace function private.can_delete_proof(path text, created timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select split_part(path, '/', 2) = auth.uid()::text and created < private.now() - interval '30 days'
$$;

-- A proof must be the caller's own upload for this group and not already used elsewhere.
create or replace function private.check_proof(gid uuid, path text, log_task uuid default null, log_day date default null)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if split_part(path, '/', 1) <> gid::text or split_part(path, '/', 2) <> auth.uid()::text
     or not exists (select 1 from storage.objects where bucket_id = 'proofs' and name = path)
     or exists (select 1 from public.penalties where proof_path = path)
     or exists (select 1 from public.task_logs
                where proof_path = path and (task_id is distinct from log_task or day is distinct from log_day)) then
    raise exception 'That photo cannot be used';
  end if;
end $$;
