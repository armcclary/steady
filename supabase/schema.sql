-- Steady: database schema for Supabase (Postgres)
-- Run this once in Supabase: SQL Editor > New query > paste > Run.
-- Every table uses Row Level Security so each signed-in user can only
-- read and change their own rows.

-- People a user tracks (e.g. a child, themselves)
create table if not exists public.people (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 40),
  created_at  timestamptz not null default now()
);

-- Logged events
create table if not exists public.events (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  person_id     uuid not null references public.people(id) on delete cascade,
  started_at    timestamptz not null,
  type          text not null check (char_length(type) <= 60),
  duration_sec  integer check (duration_sec is null or (duration_sec >= 0 and duration_sec < 86400)),
  med           text not null default 'None' check (med in ('None','Bridge med','Rescue med','Migraine med','Other med')),
  med_name      text check (med_name is null or char_length(med_name) <= 80),
  med_time      text check (med_time is null or med_time ~ '^\d{2}:\d{2}$'),
  pain_level    smallint check (pain_level is null or pain_level between 0 and 10),
  symptoms      text[] not null default '{}' check (cardinality(symptoms) <= 30),
  triggers      text[] not null default '{}' check (cardinality(triggers) <= 30),
  notes         text check (notes is null or char_length(notes) <= 4000),
  created_at    timestamptz not null default now()
);

create index if not exists events_user_started_idx on public.events (user_id, started_at desc);
create index if not exists people_user_idx on public.people (user_id);

alter table public.people enable row level security;
alter table public.events enable row level security;

-- people: owner-only access
drop policy if exists "people_select_own" on public.people;
drop policy if exists "people_insert_own" on public.people;
drop policy if exists "people_update_own" on public.people;
drop policy if exists "people_delete_own" on public.people;
create policy "people_select_own" on public.people for select to authenticated using (user_id = auth.uid());
create policy "people_insert_own" on public.people for insert to authenticated with check (user_id = auth.uid());
create policy "people_update_own" on public.people for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "people_delete_own" on public.people for delete to authenticated using (user_id = auth.uid());

-- events: owner-only access, and the person must also belong to the user
drop policy if exists "events_select_own" on public.events;
drop policy if exists "events_insert_own" on public.events;
drop policy if exists "events_update_own" on public.events;
drop policy if exists "events_delete_own" on public.events;
create policy "events_select_own" on public.events for select to authenticated using (user_id = auth.uid());
create policy "events_insert_own" on public.events for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.people p where p.id = person_id and p.user_id = auth.uid()));
create policy "events_update_own" on public.events for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and exists (select 1 from public.people p where p.id = person_id and p.user_id = auth.uid()));
create policy "events_delete_own" on public.events for delete to authenticated using (user_id = auth.uid());

-- Signed-in users may use the tables (row-level security above still limits
-- them to their own rows). Signed-out visitors get nothing.
grant select, insert, update, delete on public.people to authenticated;
grant select, insert, update, delete on public.events to authenticated;
revoke all on public.people from anon;
revoke all on public.events from anon;

-- Lets a signed-in user permanently delete their own account and all their data.
-- Deleting the auth user cascades to people and events.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
