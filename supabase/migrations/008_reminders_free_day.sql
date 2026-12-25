-- No reminder for your own task on its free first day (007). Replaces one function, safe to run more than once.

create or replace function public.due_reminders() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  out jsonb := '[]';
  m record;
  p record;
  t timestamptz := private.now();
  local timestamp;
  d date;
  h int;
  checked boolean;
  remaining int;
  slot text;
begin
  perform private.tick();

  for m in
    select gm.group_id, gm.user_id, gm.active_from, g.name, g.timezone, g.require_checkin
    from public.group_members gm join public.groups g on g.id = gm.group_id
    where gm.status = 'active' and exists (select 1 from public.push_subscriptions s where s.user_id = gm.user_id)
  loop
    local := t at time zone m.timezone;
    d := local::date;
    h := extract(hour from local);
    -- Nobody gets woken up at night.
    continue when h < 8 or h >= 23;

    -- Daily nudge at 7 pm and a last call at 10 pm, only if something would be missed.
    slot := case when h >= 22 then 'last' when h >= 19 then 'evening' end;
    if slot is not null and m.active_from <= d and not exists (select 1 from public.away_periods
         where group_id = m.group_id and user_id = m.user_id and d between from_day and to_day) then
      checked := exists (select 1 from public.checkins where group_id = m.group_id and user_id = m.user_id and day = d);
      select count(*) into remaining from public.tasks k
      where k.group_id = m.group_id and (k.owner_id is null or k.owner_id = m.user_id)
        and k.starts_on <= d and (k.ends_on is null or k.ends_on >= d)
        and extract(isodow from d)::smallint = any (k.weekdays)
        and (k.owner_id is null or k.starts_on < d) -- your own task is free the day you add it
        and not exists (select 1 from public.task_logs l
                        where l.task_id = k.id and l.user_id = m.user_id and l.day = d and l.done);
      if remaining > 0 or (m.require_checkin and not checked) then
        out := out || private.remind(m.user_id, 'day:' || m.group_id || ':' || d || ':' || slot, m.name,
          case when slot = 'last' then 'Last call! ' else '' end ||
          case when m.require_checkin and not checked then 'You have not checked in today.'
               else remaining || case when remaining = 1 then ' task' else ' tasks' end || ' left today.' end,
          '#/today');
      end if;
    end if;

    for p in
      select q.*, pr.display_name from public.penalties q join public.profiles pr on pr.id = q.user_id
      where q.group_id = m.group_id and q.status in ('open', 'assigned', 'submitted')
    loop
      if p.user_id = m.user_id and p.status = 'assigned' then
        out := out || private.remind(m.user_id, 'p:' || p.id || ':assigned:' || p.attempts || ':' || p.veto_used,
          'Your penalty', p.body, '#/penalties');
        if p.due_at <= t + interval '6 hours' then
          out := out || private.remind(m.user_id, 'p:' || p.id || ':due:' || p.attempts,
            'Penalty due soon', p.body, '#/penalties');
        end if;
      elsif m.user_id in (select private.eligible(p.id)) then
        if p.status = 'open' and not exists (select 1 from public.penalty_votes v
             where v.penalty_id = p.id and v.voter_id = m.user_id) then
          out := out || private.remind(m.user_id, 'p:' || p.id || ':vote', m.name,
            p.display_name || ' missed a day. Pick the penalty!', '#/penalties');
        elsif p.status = 'submitted' and not exists (select 1 from public.penalty_reviews r
             where r.penalty_id = p.id and r.attempt = p.attempts and r.reviewer_id = m.user_id) then
          out := out || private.remind(m.user_id, 'p:' || p.id || ':review:' || p.attempts, m.name,
            p.display_name || ' sent proof. Approve it?', '#/penalties');
        end if;
      end if;
    end loop;
  end loop;

  delete from public.reminders_sent where sent_at < t - interval '30 days';
  return out;
end $$;
