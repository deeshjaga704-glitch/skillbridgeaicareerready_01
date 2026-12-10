create table if not exists public.user_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  connected boolean not null default false,
  handle text,
  profile_url text,
  last_synced_at timestamptz,
  sync_state text,
  quality text not null default 'manual',
  note text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

alter table public.user_connections enable row level security;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'user_connections'
      and policyname = 'Users can select their own connections'
  ) then
    create policy "Users can select their own connections"
      on public.user_connections
      for select
      to authenticated
      using (user_id = auth.uid());
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'user_connections'
      and policyname = 'Users can insert their own connections'
  ) then
    create policy "Users can insert their own connections"
      on public.user_connections
      for insert
      to authenticated
      with check (user_id = auth.uid());
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'user_connections'
      and policyname = 'Users can update their own connections'
  ) then
    create policy "Users can update their own connections"
      on public.user_connections
      for update
      to authenticated
      using (user_id = auth.uid())
      with check (user_id = auth.uid());
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'user_connections'
      and policyname = 'Users can delete their own connections'
  ) then
    create policy "Users can delete their own connections"
      on public.user_connections
      for delete
      to authenticated
      using (user_id = auth.uid());
  end if;
end
$$;

-- Roll back with: drop policy if exists public."Users can delete their own connections" on public.user_connections;
-- drop policy if exists public."Users can update their own connections" on public.user_connections;
-- drop policy if exists public."Users can insert their own connections" on public.user_connections;
-- drop policy if exists public."Users can select their own connections" on public.user_connections;
-- drop table if exists public.user_connections;
