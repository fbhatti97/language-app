-- Lingo cloud sync: one row per user holding the whole progress blob.
-- Idempotent: safe to run more than once (SQL Editor → paste → Run).

create table if not exists public.user_progress (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_progress enable row level security;

-- Authenticated users can only see and write their own row. No delete policy:
-- rows go away with the auth user (on delete cascade).
drop policy if exists "user_progress select own" on public.user_progress;
create policy "user_progress select own" on public.user_progress
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "user_progress insert own" on public.user_progress;
create policy "user_progress insert own" on public.user_progress
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "user_progress update own" on public.user_progress;
create policy "user_progress update own" on public.user_progress
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Keep updated_at current on every write (the app also uses it for
-- optimistic concurrency: it only updates the row version it merged with).
create or replace function public.user_progress_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists user_progress_set_updated_at on public.user_progress;
create trigger user_progress_set_updated_at
  before insert or update on public.user_progress
  for each row execute function public.user_progress_set_updated_at();

grant select, insert, update on table public.user_progress to authenticated;
revoke all on table public.user_progress from anon;
