-- Trade Journal: run once in Supabase -> SQL Editor -> New query -> Run.
-- One row per trade. Each signed-in user can only see and change their own rows.

create table if not exists public.trades (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null,
  data       jsonb not null default '{}'::jsonb,
  deleted    boolean not null default false,  -- a delete is kept as a marker so other devices learn about it
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.trades enable row level security;

drop policy if exists "read own trades" on public.trades;
drop policy if exists "add own trades" on public.trades;
drop policy if exists "change own trades" on public.trades;

create policy "read own trades" on public.trades
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "add own trades" on public.trades
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change own trades" on public.trades
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
-- No delete rule on purpose: the app never removes rows, it marks them deleted.

-- Newer projects give the web roles no table access by default. Signed-in users may read, add and change
-- (the rules above still limit them to their own rows). Visitors who are not signed in get nothing.
-- TRUNCATE (wipe the whole table) ignores the row rules, so take it away from the web roles.
grant select, insert, update on public.trades to authenticated;
revoke truncate, references, trigger on public.trades from anon, authenticated;

-- Check: should list 3 rules, all for the "authenticated" role.
select policyname, cmd, roles from pg_policies where tablename = 'trades';
-- Check: authenticated = INSERT, SELECT, UPDATE; anon = nothing.
select grantee, string_agg(privilege_type, ', ' order by privilege_type) as can
from information_schema.role_table_grants where table_schema = 'public' and table_name = 'trades'
group by grantee order by grantee;
