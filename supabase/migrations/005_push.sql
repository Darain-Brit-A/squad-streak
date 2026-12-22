-- Push reminders. Safe to run on its own if you ran setup.sql before this file existed.

create table if not exists public.push_subscriptions (
  endpoint text primary key check (char_length(endpoint) <= 1000),
  user_id uuid not null references public.profiles(id) on delete cascade,
  p256dh text not null check (char_length(p256dh) between 20 and 200),
  auth text not null check (char_length(auth) between 10 and 100),
  created_at timestamptz not null
);

create table if not exists public.reminders_sent (
  user_id uuid not null references public.profiles(id) on delete cascade,
  key text not null,
  sent_at timestamptz not null,
  primary key (user_id, key)
);

alter table public.push_subscriptions enable row level security;
alter table public.reminders_sent enable row level security;
revoke all on public.push_subscriptions, public.reminders_sent from anon, authenticated;

create or replace function public.save_push(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.require_profile();
begin
  -- The server will send requests to this address, so only real browser push services are accepted.
  if p_endpoint !~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/' then
    raise exception 'This browser''s push service is not supported';
  end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth, created_at)
  values (p_endpoint, u, p_p256dh, p_auth, private.now())
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = excluded.created_at;
  -- Five devices per person is plenty.
  delete from public.push_subscriptions where user_id = u and endpoint not in (
    select endpoint from public.push_subscriptions where user_id = u order by created_at desc, endpoint limit 5);
end $$;

create or replace function public.delete_push(p_endpoint text) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.uid();
begin
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = u;
end $$;

-- Records that a reminder went out and returns one message per device, or nothing if it was already sent.
create or replace function private.remind(u uuid, k text, title text, body text, page text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.reminders_sent (user_id, key, sent_at) values (u, k, private.now()) on conflict do nothing;
  if not found then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth,
      'title', title, 'body', body, 'url', page, 'tag', k))
    from public.push_subscriptions where user_id = u), '[]'::jsonb);
end $$;

-- Called every 15 minutes by the "push" Edge Function (service role only).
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

-- Forget a device the push service says no longer exists.
create or replace function public.drop_push(p_endpoint text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = p_endpoint
$$;

revoke execute on function public.save_push(text, text, text), public.delete_push(text), public.due_reminders(),
  public.drop_push(text), private.remind(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.save_push(text, text, text), public.delete_push(text) to authenticated;
grant execute on function public.due_reminders(), public.drop_push(text) to service_role;
