-- Family Meeting: database setup. Paste into Supabase > SQL Editor > New query, then Run.
-- Safe to run more than once.

-- 1. Who is allowed in. Only these email addresses can read or change the family's data.
create table if not exists public.members (
  email text primary key,
  name  text,
  added_at timestamptz not null default now()
);

-- 2. The family's data: one row holding the whole planner (routines, meetings, settings).
create table if not exists public.family_state (
  id         text primary key default 'family',
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- 3. Lock both tables down. Nobody gets in unless their signed-in email is in members.
alter table public.members      enable row level security;
alter table public.family_state enable row level security;

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where lower(email) = lower(auth.jwt() ->> 'email'));
$$;

drop policy if exists "members can see members" on public.members;
create policy "members can see members" on public.members
  for select to authenticated using (public.is_member());

drop policy if exists "members read family" on public.family_state;
create policy "members read family" on public.family_state
  for select to authenticated using (public.is_member());

drop policy if exists "members add family" on public.family_state;
create policy "members add family" on public.family_state
  for insert to authenticated with check (public.is_member());

drop policy if exists "members update family" on public.family_state;
create policy "members update family" on public.family_state
  for update to authenticated using (public.is_member()) with check (public.is_member());

-- Let signed-in users reach these tables through the app (the rules above still decide who gets in).
grant usage on schema public to authenticated;
grant select on public.members to authenticated;
grant select, insert, update on public.family_state to authenticated;
grant execute on function public.is_member() to authenticated;

-- 4. Live updates, so a change on the Mac shows up on the iPad.
do $$ begin
  alter publication supabase_realtime add table public.family_state;
exception when duplicate_object then null; end $$;

-- 5. Add your family's email addresses here (edit these lines, then Run).
--    Use the addresses each person will sign in with.
insert into public.members (email, name) values
  ('YOUR-EMAIL@example.com', 'YOUR NAME')
--, ('SPOUSE-EMAIL@example.com', 'SPOUSE NAME')
on conflict (email) do nothing;
