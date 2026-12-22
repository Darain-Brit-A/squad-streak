-- Tables. Clients get no direct access (except reading events); everything goes through functions.

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 30),
  emoji text not null default '🙂' check (char_length(emoji) between 1 and 8),
  created_at timestamptz not null default now()
);

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  timezone text not null,
  penalty_days int not null default 2 check (penalty_days between 1 and 7),
  require_checkin boolean not null default true,
  settled_through date not null,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.group_invites (
  group_id uuid primary key references public.groups(id) on delete cascade,
  code text not null unique
);

create table public.join_attempts (
  user_id uuid not null,
  at timestamptz not null
);

create table public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('admin', 'member')),
  status text not null default 'active' check (status in ('active', 'left', 'removed')),
  active_since timestamptz not null,
  active_from date not null,
  primary key (group_id, user_id)
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  owner_id uuid references public.profiles(id) on delete cascade, -- null = everyone does it
  title text not null check (char_length(title) between 1 and 60),
  emoji text not null default '✅' check (char_length(emoji) between 1 and 8),
  target numeric not null default 1 check (target > 0 and target <= 1000000),
  unit text not null default '' check (char_length(unit) <= 12),
  weekdays smallint[] not null check (cardinality(weekdays) > 0 and weekdays <@ array[1,2,3,4,5,6,7]::smallint[]),
  proof_required boolean not null default false,
  starts_on date not null,
  ends_on date,
  created_by uuid not null references public.profiles(id)
);

create table public.task_logs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  value numeric not null check (value >= 0 and value <= 1000000),
  done boolean not null,
  note text not null default '' check (char_length(note) <= 280),
  proof_path text unique,
  at timestamptz not null,
  unique (task_id, user_id, day)
);
create index on public.task_logs (group_id, day);

create table public.checkins (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  at timestamptz not null,
  primary key (group_id, user_id, day)
);

create table public.away_periods (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  from_day date not null,
  to_day date not null check (to_day >= from_day)
);

create table public.day_results (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  due int not null,
  done int not null,
  checked_in boolean not null,
  status text not null check (status in ('perfect', 'partial', 'missed', 'rest', 'away', 'unobserved')),
  score int not null,
  primary key (group_id, user_id, day)
);
create index on public.day_results (group_id, day);

create table public.penalties (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  level int not null default 1 check (level between 1 and 3),
  parent_id uuid unique references public.penalties(id) on delete cascade,
  status text not null default 'open'
    check (status in ('open', 'assigned', 'submitted', 'completed', 'failed', 'voided')),
  open_until timestamptz not null,
  body text,
  chosen_proposal_id uuid,
  assigned_at timestamptz,
  due_at timestamptz,
  veto_used boolean not null default false,
  attempts int not null default 0,
  note text not null default '' check (char_length(note) <= 280),
  proof_path text unique,
  review_until timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null
);
create unique index penalties_one_per_day on public.penalties (group_id, user_id, day) where parent_id is null;
create index on public.penalties (group_id, status);

create table public.misses (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  reason text not null check (reason in ('checkin', 'task')),
  task_id uuid references public.tasks(id) on delete cascade,
  label text not null,
  unique nulls not distinct (group_id, user_id, day, reason, task_id)
);

create table public.penalty_pool (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  body text not null check (char_length(body) between 3 and 140)
);

create table public.penalty_proposals (
  id uuid primary key default gen_random_uuid(),
  penalty_id uuid not null references public.penalties(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 3 and 140),
  vetoed boolean not null default false,
  created_at timestamptz not null,
  unique (penalty_id, author_id)
);

create table public.penalty_votes (
  penalty_id uuid not null references public.penalties(id) on delete cascade,
  voter_id uuid not null references public.profiles(id) on delete cascade,
  proposal_id uuid not null references public.penalty_proposals(id) on delete cascade,
  primary key (penalty_id, voter_id)
);

create table public.penalty_reviews (
  penalty_id uuid not null references public.penalties(id) on delete cascade,
  attempt int not null,
  reviewer_id uuid not null references public.profiles(id) on delete cascade,
  approve boolean not null,
  primary key (penalty_id, attempt, reviewer_id)
);

create table public.events (
  id bigint generated always as identity primary key,
  group_id uuid not null references public.groups(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  subject_id uuid references public.profiles(id) on delete set null,
  type text not null,
  data jsonb not null default '{}',
  at timestamptz not null
);
create index on public.events (group_id, id desc);

create table public.event_reactions (
  event_id bigint not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null,
  primary key (event_id, user_id, emoji)
);

create table public.ticks (hour timestamptz primary key);

do $$
declare t text;
begin
  foreach t in array array['profiles','groups','group_invites','join_attempts','group_members','tasks','task_logs',
    'checkins','away_periods','day_results','penalties','misses','penalty_pool','penalty_proposals','penalty_votes',
    'penalty_reviews','events','event_reactions','ticks']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
