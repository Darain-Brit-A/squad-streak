-- Closes abuse found in a security review. Safe to run more than once.
-- Removing someone also changes the invite code; readmitting respects the group limit; a member cannot flood
-- the feed with tasks or away bookings; a task's list of days has a fixed size.

alter table public.tasks drop constraint if exists tasks_weekdays_size_check;
alter table public.tasks add constraint tasks_weekdays_size_check check (cardinality(weekdays) <= 7);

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
    -- They know the code, and a new account would walk straight back in with it.
    update public.group_invites set code = private.new_code() where group_id = p_group;
    perform private.log_event(p_group, u, p_user, 'removed');
    perform private.advance_group(p_group);
  end if;
end $$;

create or replace function public.readmit_member(p_group uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.require_admin(p_group);
begin
  perform 1 from public.groups where id = p_group for update;
  if (select count(*) from public.group_members where group_id = p_group and status = 'active') >= 30 then
    raise exception 'This group is full';
  end if;
  update public.group_members set status = 'active', active_since = private.now(), active_from = private.today(p_group) + 1
  where group_id = p_group and user_id = p_user and status <> 'active';
  if found then perform private.log_event(p_group, u, p_user, 'joined'); end if;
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
  perform 1 from public.groups where id = p_group for update;
  -- Stopped tasks count too: add and stop in a loop would flood the feed and the database.
  if (select count(*) from public.tasks where group_id = p_group and created_by = u and starts_on >= d) >= 40 then
    raise exception 'That is too many new tasks for one day';
  end if;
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

create or replace function public.set_away(p_group uuid, p_from date, p_to date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.require_member(p_group);
  d date := private.today(p_group);
  used int;
begin
  perform 1 from public.groups where id = p_group for update;
  if (select count(*) from public.events where group_id = p_group and actor_id = u and type = 'away'
      and at > private.now() - interval '24 hours') >= 5 then
    raise exception 'That is too many changes to away time for one day';
  end if;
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
