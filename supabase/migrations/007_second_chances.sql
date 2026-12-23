-- Mistakes can be taken back. Replaces functions only, so it is safe to run more than once.

-- 1. The day you add your own task is free: doing it counts, not doing it is no miss. A typo or a task added
--    late in the evening no longer means a certain penalty. Group tasks already start the day after.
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
        and extract(isodow from d)::smallint = any (t.weekdays)
        and (t.owner_id is null or t.starts_on < d or l.done);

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
          and (t.owner_id is null or t.starts_on < d)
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

-- Also tells the app which tasks are on their free first day.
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
        'note', coalesce(l.note, ''), 'proof_path', l.proof_path,
        'free', t.owner_id is not null and t.starts_on = d) order by t.owner_id nulls first, t.title, t.id)
      from public.tasks t
      left join public.task_logs l on l.task_id = t.id and l.user_id = u and l.day = d
      where t.group_id = p_group and (t.owner_id is null or t.owner_id = u)
        and t.starts_on <= d and (t.ends_on is null or t.ends_on >= d) and dow = any (t.weekdays)), '[]'::jsonb),
    'members', (
      select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id, 'name', p.display_name, 'emoji', p.emoji,
        'checked_in', exists (select 1 from public.checkins c where c.group_id = p_group and c.user_id = m.user_id and c.day = d),
        'away', exists (select 1 from public.away_periods a where a.group_id = p_group and a.user_id = m.user_id and d between a.from_day and a.to_day),
        'due', x.due, 'done', x.done, 'progress', x.progress) order by p.display_name, m.user_id)
      from public.group_members m
      join public.profiles p on p.id = m.user_id
      cross join lateral (
        select count(*) as due, count(l.task_id) filter (where l.done) as done,
          coalesce(sum(least(coalesce(l.value, 0) / t.target, 1)), 0) as progress
        from public.tasks t
        left join public.task_logs l on l.task_id = t.id and l.user_id = m.user_id and l.day = d
        where t.group_id = p_group and (t.owner_id is null or t.owner_id = m.user_id)
          and t.starts_on <= d and (t.ends_on is null or t.ends_on >= d) and dow = any (t.weekdays)) x
      where m.group_id = p_group and m.status = 'active'));
end $$;

-- 2. Undo takes the "finished" post out of the feed as well.
create or replace function private.unpost(tid uuid, u uuid, d date) returns void
language sql security definer set search_path = '' as $$
  delete from public.events e using public.tasks t
  where t.id = tid and e.group_id = t.group_id and e.type = 'task_done' and e.actor_id = u
    and e.data ->> 'task_id' = tid::text and e.at >= private.day_start(t.group_id, d)
$$;
revoke execute on function private.unpost(uuid, uuid, date) from public, anon, authenticated;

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

  if not is_done then perform private.unpost(p_task, u, d); end if;
  if is_done and old.done is not true then
    perform private.log_event(t.group_id, u, u, 'task_done',
      jsonb_build_object('task_id', t.id, 'title', t.title, 'emoji', t.emoji, 'proof_path', path, 'note', coalesce(p_note, '')));
  end if;
end $$;

create or replace function public.undo_log(p_task uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.uid(); gid uuid; d date;
begin
  select group_id into gid from public.tasks where id = p_task;
  perform private.require_member(gid);
  perform 1 from public.groups where id = gid for update;
  d := private.today(gid);
  delete from public.task_logs where task_id = p_task and user_id = u and day = d;
  perform private.unpost(p_task, u, d);
end $$;

-- 3. You may delete your own photo once nothing uses it any more, for example after an undo.
create or replace function private.can_delete_proof(path text, created timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select split_part(path, '/', 2) = auth.uid()::text and (
    created < private.now() - interval '30 days'
    or not (exists (select 1 from public.task_logs where proof_path = path)
         or exists (select 1 from public.penalties where proof_path = path)
         or exists (select 1 from public.events where group_id::text = split_part(path, '/', 1) and data ->> 'proof_path' = path)))
$$;
