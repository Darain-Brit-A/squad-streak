-- Runners move on partial progress: 5 of 8 glasses counts as 5/8 of that task.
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
