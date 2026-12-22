-- The public API. Every function checks who is calling; none accepts a user, day, score or status for the actor.

create or replace function public.save_profile(p_name text, p_emoji text) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.uid();
begin
  insert into public.profiles (id, display_name, emoji) values (u, btrim(p_name), p_emoji)
  on conflict (id) do update set display_name = excluded.display_name, emoji = excluded.emoji;
end $$;

-- Opening the app is the daily check-in.
create or replace function public.open_app() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.uid();
  gid uuid;
  prof jsonb;
  list jsonb;
begin
  select jsonb_build_object('id', id, 'name', display_name, 'emoji', emoji) into prof
  from public.profiles where id = u;
  if prof is null then
    return jsonb_build_object('profile', null, 'groups', '[]'::jsonb);
  end if;

  perform private.beat();
  for gid in select group_id from public.group_members where user_id = u and status = 'active' order by group_id loop
    perform 1 from public.groups where id = gid for update;
    insert into public.checkins (group_id, user_id, day, at)
    values (gid, u, private.today(gid), private.now()) on conflict do nothing;
    perform private.settle_group(gid);
    perform private.advance_group(gid);
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', g.id, 'name', g.name, 'timezone', g.timezone, 'role', m.role,
      'needs', (select count(*) from public.penalties p where p.group_id = g.id and (
          (p.user_id = u and p.status = 'assigned')
          or (p.status = 'open' and u in (select private.eligible(p.id))
              and not exists (select 1 from public.penalty_votes v where v.penalty_id = p.id and v.voter_id = u))
          or (p.status = 'submitted' and u in (select private.eligible(p.id))
              and not exists (select 1 from public.penalty_reviews r
                              where r.penalty_id = p.id and r.attempt = p.attempts and r.reviewer_id = u))))
    ) order by g.created_at, g.id), '[]'::jsonb) into list
  from public.group_members m join public.groups g on g.id = m.group_id
  where m.user_id = u and m.status = 'active';

  return jsonb_build_object('profile', prof, 'groups', list);
end $$;

create or replace function private.new_code() returns text
language sql volatile set search_path = '' as $$
  select upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
$$;

create or replace function private.require_profile() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := private.uid();
begin
  if not exists (select 1 from public.profiles where id = u) then raise exception 'Set up your profile first'; end if;
  return u;
end $$;

create or replace function public.create_group(p_name text, p_timezone text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.require_profile();
  gid uuid;
  d date;
  t timestamptz := private.now();
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'Unknown timezone';
  end if;
  if (select count(*) from public.groups where created_by = u) >= 5 then
    raise exception 'You can create at most 5 groups';
  end if;
  d := (t at time zone p_timezone)::date;
  insert into public.groups (name, timezone, settled_through, created_by, created_at)
  values (btrim(p_name), p_timezone, d - 1, u, t) returning id into gid;
  insert into public.group_members (group_id, user_id, role, active_since, active_from)
  values (gid, u, 'admin', t, d + 1);
  insert into public.group_invites (group_id, code) values (gid, private.new_code());
  insert into public.penalty_pool (group_id, body) select gid, unnest(array[
    'Do 30 squats', 'Hold a 2 minute plank', '20 push-ups (knees are fine)', 'Walk 3,000 extra steps',
    'No sweets or soft drinks for a day', 'Post a silly selfie for the group', 'Compliment every friend in the chat',
    'Read 15 pages of a book', 'Clean your desk and show before/after', 'No social media for 3 hours']);
  insert into public.checkins (group_id, user_id, day, at) values (gid, u, d, t);
  perform private.log_event(gid, u, u, 'joined');
  return gid;
end $$;

-- Returns {ok:false} instead of raising so that the failed attempt stays recorded.
create or replace function public.join_group(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.require_profile();
  gid uuid;
  st text;
  d date;
  t timestamptz := private.now();
begin
  if (select count(*) from public.join_attempts where user_id = u and at > t - interval '1 hour') >= 10 then
    return jsonb_build_object('ok', false, 'reason', 'Too many wrong codes. Try again in an hour.');
  end if;
  select group_id into gid from public.group_invites where code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g'));
  if gid is null then
    insert into public.join_attempts (user_id, at) values (u, t);
    return jsonb_build_object('ok', false, 'reason', 'That invite code does not work.');
  end if;

  perform 1 from public.groups where id = gid for update;
  select status into st from public.group_members where group_id = gid and user_id = u;
  if st = 'active' then
    return jsonb_build_object('ok', true, 'group_id', gid);
  elsif st is not null then
    return jsonb_build_object('ok', false, 'reason', 'You were in this group before. Ask an admin to add you back.');
  end if;
  if (select count(*) from public.group_members where group_id = gid and status = 'active') >= 30 then
    return jsonb_build_object('ok', false, 'reason', 'This group is full.');
  end if;

  d := private.today(gid);
  insert into public.group_members (group_id, user_id, active_since, active_from) values (gid, u, t, d + 1);
  insert into public.checkins (group_id, user_id, day, at) values (gid, u, d, t) on conflict do nothing;
  perform private.log_event(gid, u, u, 'joined');
  return jsonb_build_object('ok', true, 'group_id', gid);
end $$;

create or replace function private.is_last_admin(gid uuid, uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_members where group_id = gid and user_id = uid and role = 'admin' and status = 'active')
     and not exists (select 1 from public.group_members where group_id = gid and user_id <> uid and role = 'admin' and status = 'active')
     and exists (select 1 from public.group_members where group_id = gid and user_id <> uid and status = 'active')
$$;

create or replace function public.leave_group(p_group uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.require_member(p_group);
begin
  perform private.settle_group(p_group);
  if private.is_last_admin(p_group, u) then raise exception 'Make someone else an admin first'; end if;
  update public.group_members set status = 'left', role = 'member' where group_id = p_group and user_id = u;
  perform private.log_event(p_group, u, u, 'left');
  perform private.advance_group(p_group);
end $$;

create or replace function public.rotate_invite(p_group uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare c text := private.new_code();
begin
  perform private.require_admin(p_group);
  update public.group_invites set code = c where group_id = p_group;
  return c;
end $$;

create or replace function public.set_role(p_group uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin(p_group);
  if p_role = 'member' and private.is_last_admin(p_group, p_user) then raise exception 'A group needs an admin'; end if;
  update public.group_members set role = p_role where group_id = p_group and user_id = p_user and status = 'active';
end $$;

create or replace function public.remove_member(p_group uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.require_admin(p_group);
begin
  if p_user = u then raise exception 'Use Leave group instead'; end if;
  perform private.settle_group(p_group);
  perform private.advance_group(p_group);
  if exists (select 1 from public.penalties where group_id = p_group and user_id = u
             and status in ('open', 'assigned', 'submitted')) then
    raise exception 'Finish your own penalty before removing people';
  end if;
  update public.group_members set status = 'removed', role = 'member'
  where group_id = p_group and user_id = p_user and status = 'active';
  if found then
    perform private.log_event(p_group, u, p_user, 'removed');
    perform private.advance_group(p_group);
  end if;
end $$;

create or replace function public.readmit_member(p_group uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.require_admin(p_group);
begin
  update public.group_members set status = 'active', active_since = private.now(), active_from = private.today(p_group) + 1
  where group_id = p_group and user_id = p_user and status <> 'active';
  if found then perform private.log_event(p_group, u, p_user, 'joined'); end if;
end $$;

create or replace function public.update_group(p_group uuid, p_name text, p_penalty_days int, p_require_checkin boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.require_admin(p_group);
begin
  -- Judge finished days under the old rules first.
  perform private.settle_group(p_group);
  update public.groups set name = btrim(p_name), penalty_days = p_penalty_days, require_checkin = p_require_checkin
  where id = p_group;
  perform private.log_event(p_group, u, null, 'settings');
end $$;

create or replace function public.add_pool_item(p_group uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin(p_group);
  if (select count(*) from public.penalty_pool where group_id = p_group) >= 50 then raise exception 'The list is full'; end if;
  insert into public.penalty_pool (group_id, body) values (p_group, btrim(p_body));
end $$;

create or replace function public.delete_pool_item(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin((select group_id from public.penalty_pool where id = p_id));
  delete from public.penalty_pool where id = p_id;
end $$;

create or replace function public.create_task(p_group uuid, p_title text, p_emoji text, p_target numeric, p_unit text,
  p_weekdays smallint[], p_proof boolean, p_for_group boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.require_member(p_group);
  d date := private.today(p_group);
  tid uuid;
begin
  if p_for_group then perform private.require_admin(p_group); end if;
  if (select count(*) from public.tasks where group_id = p_group
      and owner_id is not distinct from (case when p_for_group then null else u end)
      and (ends_on is null or ends_on > d)) >= 20 then
    raise exception 'You already have 20 active tasks';
  end if;
  insert into public.tasks (group_id, owner_id, title, emoji, target, unit, weekdays, proof_required, starts_on, created_by)
  values (p_group, case when p_for_group then null else u end, btrim(p_title), p_emoji, p_target, btrim(p_unit),
          p_weekdays, p_proof, case when p_for_group then d + 1 else d end, u)
  returning id into tid;
  perform private.log_event(p_group, u, case when p_for_group then null else u end, 'task_added',
                            jsonb_build_object('title', btrim(p_title), 'emoji', p_emoji));
  return tid;
end $$;

-- The task, if the caller may manage it: their own, or a group task when they are an admin.
create or replace function private.my_task(tid uuid) returns public.tasks
language plpgsql stable security definer set search_path = '' as $$
declare t public.tasks; u uuid := private.uid();
begin
  select * into t from public.tasks where id = tid;
  if t.id is null or not private.is_member(t.group_id) then raise exception 'Not found'; end if;
  if t.owner_id is null then perform private.require_admin(t.group_id);
  elsif t.owner_id <> u then raise exception 'Not found';
  end if;
  return t;
end $$;

create or replace function public.rename_task(p_task uuid, p_title text, p_emoji text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.my_task(p_task);
  update public.tasks set title = btrim(p_title), emoji = p_emoji where id = p_task;
end $$;

-- Archiving takes effect tomorrow: today's task still counts.
create or replace function public.archive_task(p_task uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks := private.my_task(p_task);
begin
  update public.tasks set ends_on = least(coalesce(ends_on, private.today(t.group_id)), private.today(t.group_id))
  where id = p_task;
end $$;

create or replace function public.log_task(p_task uuid, p_value numeric, p_note text default '', p_proof text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.uid();
  t public.tasks;
  old public.task_logs;
  d date;
  is_done boolean;
  path text;
begin
  select * into t from public.tasks where id = p_task;
  if t.id is null or not private.is_member(t.group_id) or (t.owner_id is not null and t.owner_id <> u) then
    raise exception 'Not found';
  end if;
  perform 1 from public.groups where id = t.group_id for update;
  d := private.today(t.group_id);
  if t.starts_on > d or (t.ends_on is not null and t.ends_on < d) or not (extract(isodow from d)::smallint = any (t.weekdays)) then
    raise exception 'That task is not due today';
  end if;

  select * into old from public.task_logs where task_id = p_task and user_id = u and day = d;
  if p_proof is not null then perform private.check_proof(t.group_id, p_proof, p_task, d); end if;
  path := coalesce(p_proof, old.proof_path);
  is_done := p_value >= t.target;
  if is_done and t.proof_required and path is null then raise exception 'This task needs a photo'; end if;

  insert into public.task_logs (task_id, group_id, user_id, day, value, done, note, proof_path, at)
  values (p_task, t.group_id, u, d, p_value, is_done, coalesce(p_note, ''), path, private.now())
  on conflict (task_id, user_id, day) do update
    set value = excluded.value, done = excluded.done, note = excluded.note, proof_path = excluded.proof_path, at = excluded.at;

  if is_done and old.done is not true then
    perform private.log_event(t.group_id, u, u, 'task_done',
      jsonb_build_object('title', t.title, 'emoji', t.emoji, 'proof_path', path, 'note', coalesce(p_note, '')));
  end if;
end $$;

create or replace function public.undo_log(p_task uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.uid(); gid uuid;
begin
  select group_id into gid from public.tasks where id = p_task;
  perform private.require_member(gid);
  delete from public.task_logs where task_id = p_task and user_id = u and day = private.today(gid);
end $$;

create or replace function public.set_away(p_group uuid, p_from date, p_to date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.require_member(p_group);
  d date := private.today(p_group);
  used int;
begin
  perform 1 from public.groups where id = p_group for update;
  if p_from <= d then raise exception 'Away time has to start tomorrow or later'; end if;
  if p_to < p_from or p_to > d + 90 then raise exception 'Check the dates'; end if;
  if exists (select 1 from public.away_periods where group_id = p_group and user_id = u
             and from_day <= p_to and to_day >= p_from) then
    raise exception 'That overlaps time you already booked';
  end if;
  select coalesce(sum(to_day - from_day + 1), 0) into used from public.away_periods
  where group_id = p_group and user_id = u and to_day >= p_from - 60;
  if used + (p_to - p_from + 1) > 14 then raise exception 'At most 14 away days in 60 days'; end if;
  insert into public.away_periods (group_id, user_id, from_day, to_day) values (p_group, u, p_from, p_to);
  perform private.log_event(p_group, u, u, 'away', jsonb_build_object('from', p_from, 'to', p_to));
end $$;

create or replace function public.end_away(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.uid(); a public.away_periods; d date;
begin
  select * into a from public.away_periods where id = p_id and user_id = u;
  if a.id is null or not private.is_member(a.group_id) then raise exception 'Not found'; end if;
  d := private.today(a.group_id);
  if a.from_day > d then delete from public.away_periods where id = p_id;
  elsif a.to_day > d then update public.away_periods set to_day = d where id = p_id;
  end if;
end $$;

-- Lock the penalty's group, apply anything that is due, then return the fresh row.
create or replace function private.fresh_penalty(pid uuid) returns public.penalties
language plpgsql security definer set search_path = '' as $$
declare p public.penalties;
begin
  select * into p from public.penalties where id = pid;
  if p.id is null or not private.is_member(p.group_id) then raise exception 'Not found'; end if;
  perform private.advance_group(p.group_id);
  select * into p from public.penalties where id = pid for update;
  return p;
end $$;

create or replace function private.require_voter(pid uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.uid();
begin
  if u not in (select private.eligible(pid)) then raise exception 'You cannot decide this penalty'; end if;
  return u;
end $$;

create or replace function private.late() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('ok', false, 'reason', 'Too late, this penalty has already moved on.')
$$;

create or replace function public.propose_penalty(p_id uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p public.penalties := private.fresh_penalty(p_id);
  u uuid := private.require_voter(p_id);
  prid uuid;
  old_body text;
begin
  if p.status <> 'open' then return private.late(); end if;
  select id, body into prid, old_body from public.penalty_proposals where penalty_id = p_id and author_id = u;
  if prid is null then
    insert into public.penalty_proposals (penalty_id, author_id, body, created_at)
    values (p_id, u, btrim(p_body), private.now()) returning id into prid;
    perform private.log_event(p.group_id, u, p.user_id, 'penalty_proposed');
  elsif old_body <> btrim(p_body) then
    -- Changing the text cancels the votes others gave the old wording.
    update public.penalty_proposals set body = btrim(p_body) where id = prid;
    delete from public.penalty_votes where proposal_id = prid and voter_id <> u;
  end if;
  insert into public.penalty_votes (penalty_id, voter_id, proposal_id) values (p_id, u, prid) on conflict do nothing;
  perform private.advance_group(p.group_id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.vote_penalty(p_id uuid, p_proposal uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p public.penalties := private.fresh_penalty(p_id);
  u uuid := private.require_voter(p_id);
begin
  if p.status <> 'open' then return private.late(); end if;
  if not exists (select 1 from public.penalty_proposals where id = p_proposal and penalty_id = p_id) then
    raise exception 'Not found';
  end if;
  insert into public.penalty_votes (penalty_id, voter_id, proposal_id) values (p_id, u, p_proposal)
  on conflict (penalty_id, voter_id) do update set proposal_id = excluded.proposal_id;
  perform private.advance_group(p.group_id);
  return jsonb_build_object('ok', true);
end $$;

-- One "no, that is unsafe or impossible" per penalty.
create or replace function public.veto_penalty(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.penalties := private.fresh_penalty(p_id); u uuid := private.uid();
begin
  if p.user_id <> u then raise exception 'Not found'; end if;
  if p.status <> 'assigned' or p.veto_used or private.now() > p.assigned_at + interval '12 hours' then
    return jsonb_build_object('ok', false, 'reason', 'You can no longer veto this.');
  end if;
  update public.penalty_proposals set vetoed = true where id = p.chosen_proposal_id;
  update public.penalties set veto_used = true where id = p_id;
  perform private.log_event(p.group_id, u, u, 'penalty_vetoed');
  perform private.assign_penalty(p_id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.submit_penalty(p_id uuid, p_note text, p_proof text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.penalties := private.fresh_penalty(p_id); u uuid := private.uid();
begin
  if p.user_id <> u then raise exception 'Not found'; end if;
  if p.status <> 'assigned' then return private.late(); end if;
  if p_proof is null then raise exception 'Add a photo as proof'; end if;
  perform private.check_proof(p.group_id, p_proof);
  update public.penalties set status = 'submitted', attempts = attempts + 1, note = coalesce(p_note, ''),
    proof_path = p_proof, review_until = private.now() + interval '48 hours' where id = p_id;
  perform private.log_event(p.group_id, u, u, 'penalty_submitted', jsonb_build_object('body', p.body));
  perform private.advance_group(p.group_id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.review_penalty(p_id uuid, p_approve boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p public.penalties := private.fresh_penalty(p_id);
  u uuid := private.require_voter(p_id);
begin
  if p.status <> 'submitted' then return private.late(); end if;
  insert into public.penalty_reviews (penalty_id, attempt, reviewer_id, approve) values (p_id, p.attempts, u, p_approve)
  on conflict (penalty_id, attempt, reviewer_id) do update set approve = excluded.approve;
  perform private.advance_group(p.group_id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.void_penalty(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.penalties := private.fresh_penalty(p_id); u uuid;
begin
  u := private.require_admin(p.group_id);
  if p.user_id = u then raise exception 'Another admin has to cancel your own penalty'; end if;
  if p.status not in ('open', 'assigned', 'submitted') then return; end if;
  update public.penalties set status = 'voided', closed_at = private.now() where id = p_id;
  perform private.log_event(p.group_id, u, p.user_id, 'penalty_voided');
end $$;

-- Reads ---------------------------------------------------------------------

create or replace function public.get_today(p_group uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := private.require_member(p_group);
  d date := private.today(p_group);
  dow smallint := extract(isodow from private.today(p_group))::smallint;
begin
  return jsonb_build_object(
    'today', d,
    'now', private.now(),
    'ends_at', private.day_start(p_group, d + 1),
    'tasks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'title', t.title, 'emoji', t.emoji, 'target', t.target, 'unit', t.unit, 'group', t.owner_id is null,
        'proof_required', t.proof_required, 'value', coalesce(l.value, 0), 'done', coalesce(l.done, false),
        'note', coalesce(l.note, ''), 'proof_path', l.proof_path) order by t.owner_id nulls first, t.title, t.id)
      from public.tasks t
      left join public.task_logs l on l.task_id = t.id and l.user_id = u and l.day = d
      where t.group_id = p_group and (t.owner_id is null or t.owner_id = u)
        and t.starts_on <= d and (t.ends_on is null or t.ends_on >= d) and dow = any (t.weekdays)), '[]'::jsonb),
    'members', (
      select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id, 'name', p.display_name, 'emoji', p.emoji,
        'checked_in', exists (select 1 from public.checkins c where c.group_id = p_group and c.user_id = m.user_id and c.day = d),
        'away', exists (select 1 from public.away_periods a where a.group_id = p_group and a.user_id = m.user_id and d between a.from_day and a.to_day),
        'due', x.due, 'done', x.done) order by p.display_name, m.user_id)
      from public.group_members m
      join public.profiles p on p.id = m.user_id
      cross join lateral (
        select count(*) as due, count(l.task_id) filter (where l.done) as done
        from public.tasks t
        left join public.task_logs l on l.task_id = t.id and l.user_id = m.user_id and l.day = d
        where t.group_id = p_group and (t.owner_id is null or t.owner_id = m.user_id)
          and t.starts_on <= d and (t.ends_on is null or t.ends_on >= d) and dow = any (t.weekdays)) x
      where m.group_id = p_group and m.status = 'active'));
end $$;

create or replace function public.get_group(p_group uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := private.require_member(p_group);
  d date := private.today(p_group);
  my_role text;
begin
  select role into my_role from public.group_members where group_id = p_group and user_id = u;
  return jsonb_build_object(
    'today', d,
    'role', my_role,
    'group', (select jsonb_build_object('id', id, 'name', name, 'timezone', timezone, 'penalty_days', penalty_days,
                'require_checkin', require_checkin) from public.groups where id = p_group),
    'code', (select code from public.group_invites where group_id = p_group),
    'members', (select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', p.display_name, 'emoji', p.emoji,
                  'role', m.role, 'status', m.status) order by p.display_name, m.user_id)
                from public.group_members m join public.profiles p on p.id = m.user_id
                where m.group_id = p_group and (m.status = 'active' or my_role = 'admin')),
    'pool', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'body', body) order by body, id)
                      from public.penalty_pool where group_id = p_group), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'emoji', emoji, 'target', target,
                  'unit', unit, 'weekdays', weekdays, 'proof_required', proof_required, 'group', owner_id is null,
                  'starts_on', starts_on) order by owner_id nulls first, title, id)
                from public.tasks where group_id = p_group and (owner_id is null or owner_id = u)
                  and (ends_on is null or ends_on > d)), '[]'::jsonb),
    'away', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'from', from_day, 'to', to_day) order by from_day)
                from public.away_periods where group_id = p_group and user_id = u and to_day >= d), '[]'::jsonb));
end $$;

-- Proposals are hidden from the person being penalised, and vote counts from everyone.
create or replace function public.get_penalties(p_group uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := private.require_member(p_group); t timestamptz := private.now();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'user_id', p.user_id, 'name', pr.display_name, 'emoji', pr.emoji, 'day', p.day, 'level', p.level,
      'status', p.status, 'open_until', p.open_until, 'due_at', p.due_at, 'review_until', p.review_until,
      'body', p.body, 'note', p.note, 'proof_path', p.proof_path, 'veto_used', p.veto_used, 'attempts', p.attempts,
      'mine', p.user_id = u,
      'eligible', x.eligible,
      'can_veto', p.user_id = u and p.status = 'assigned' and not p.veto_used and t <= p.assigned_at + interval '12 hours',
      'reasons', coalesce((select jsonb_agg(m.label order by m.label) from public.misses m
                  where m.group_id = p.group_id and m.user_id = p.user_id and m.day = p.day), '[]'::jsonb),
      'proposals', case when p.status = 'open' and x.eligible then coalesce((
          select jsonb_agg(jsonb_build_object('id', q.id, 'body', q.body, 'mine', q.author_id = u) order by q.created_at, q.id)
          from public.penalty_proposals q where q.penalty_id = p.id), '[]'::jsonb) else '[]'::jsonb end,
      'my_vote', (select v.proposal_id from public.penalty_votes v where v.penalty_id = p.id and v.voter_id = u),
      'voted', (select count(*) from public.penalty_votes v where v.penalty_id = p.id),
      'voters', (select count(*) from private.eligible(p.id)),
      'my_review', (select r.approve from public.penalty_reviews r
                    where r.penalty_id = p.id and r.attempt = p.attempts and r.reviewer_id = u)
    ) order by (p.status in ('open', 'assigned', 'submitted')) desc, p.created_at desc, p.id)
    from (select * from public.penalties where group_id = p_group
          order by (status in ('open', 'assigned', 'submitted')) desc, created_at desc limit 40) p
    join public.profiles pr on pr.id = p.user_id
    cross join lateral (select u in (select private.eligible(p.id)) as eligible) x), '[]'::jsonb);
end $$;

create or replace function public.get_feed(p_group uuid, p_before bigint default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := private.require_member(p_group);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id, 'type', e.type, 'data', e.data, 'at', e.at,
      'actor', a.display_name, 'actor_emoji', a.emoji, 'subject', s.display_name, 'subject_emoji', s.emoji,
      'reactions', coalesce((select jsonb_object_agg(r.emoji, r.n) from
          (select emoji, count(*) as n from public.event_reactions where event_id = e.id group by emoji) r), '{}'::jsonb),
      'mine', coalesce((select jsonb_agg(emoji) from public.event_reactions where event_id = e.id and user_id = u), '[]'::jsonb)
    ) order by e.id desc)
    from (select * from public.events where group_id = p_group and (p_before is null or id < p_before)
          order by id desc limit 30) e
    left join public.profiles a on a.id = e.actor_id
    left join public.profiles s on s.id = e.subject_id), '[]'::jsonb);
end $$;

create or replace function public.react(p_event bigint, p_emoji text) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.uid();
begin
  perform private.require_member((select group_id from public.events where id = p_event));
  if p_emoji not in ('👏', '🔥', '😂', '💪', '👀') then raise exception 'Unknown reaction'; end if;
  delete from public.event_reactions where event_id = p_event and user_id = u and emoji = p_emoji;
  if not found then
    insert into public.event_reactions (event_id, user_id, emoji) values (p_event, u, p_emoji);
  end if;
end $$;

create or replace function public.get_stats(p_group uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_member(p_group);
  return (
    select jsonb_agg(row_to_json(s)::jsonb order by s.points desc, s.streak desc, s.name)
    from (
      select m.user_id, p.display_name as name, p.emoji,
        (select coalesce(sum(score), 0) from public.day_results r where r.group_id = p_group and r.user_id = m.user_id)
          + 5 * x.completed - 15 * x.failed as points,
        (select count(*) from public.day_results r where r.group_id = p_group and r.user_id = m.user_id
           and r.status = 'perfect' and r.day > coalesce((select max(day) from public.day_results b
             where b.group_id = p_group and b.user_id = m.user_id and b.status in ('partial', 'missed')), '-infinity'::date)) as streak,
        x.completed, x.failed,
        (select count(*) from public.misses mi where mi.group_id = p_group and mi.user_id = m.user_id) as misses
      from public.group_members m
      join public.profiles p on p.id = m.user_id
      cross join lateral (
        select count(*) filter (where status = 'completed') as completed, count(*) filter (where status = 'failed') as failed
        from public.penalties q where q.group_id = p_group and q.user_id = m.user_id) x
      where m.group_id = p_group and m.status = 'active') s);
end $$;

create or replace function public.get_member(p_group uuid, p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d date;
begin
  perform private.require_member(p_group);
  if not exists (select 1 from public.group_members where group_id = p_group and user_id = p_user) then
    raise exception 'Not found';
  end if;
  d := private.today(p_group);
  return jsonb_build_object(
    'today', d,
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'status', status) order by day)
              from public.day_results where group_id = p_group and user_id = p_user and day > d - 84), '[]'::jsonb),
    'misses', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'label', label) order by day desc, label)
              from (select day, label from public.misses where group_id = p_group and user_id = p_user
                    order by day desc limit 20) x), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(jsonb_build_object('title', title, 'emoji', emoji, 'target', target, 'unit', unit) order by title)
              from public.tasks where group_id = p_group and (owner_id is null or owner_id = p_user)
                and (ends_on is null or ends_on > d)), '[]'::jsonb));
end $$;
