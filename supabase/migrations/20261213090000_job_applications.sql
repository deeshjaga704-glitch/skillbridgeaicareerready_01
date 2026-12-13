-- Job applications and drafts owned by the signed-in student.
-- Keeps a student's application history when they change device or clear the browser.
create table if not exists public.job_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  job_id text not null,
  status text not null default 'drafted' check (status in ('drafted', 'approved', 'sent')),
  draft_text text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, job_id)
);

create index if not exists job_applications_user_id_idx
  on public.job_applications (user_id);

alter table public.job_applications enable row level security;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'job_applications'
      and policyname = 'Users can select their own job applications'
  ) then
    create policy "Users can select their own job applications"
      on public.job_applications
      for select
      to authenticated
      using (user_id = auth.uid());
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'job_applications'
      and policyname = 'Users can insert their own job applications'
  ) then
    create policy "Users can insert their own job applications"
      on public.job_applications
      for insert
      to authenticated
      with check (user_id = auth.uid());
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'job_applications'
      and policyname = 'Users can update their own job applications'
  ) then
    create policy "Users can update their own job applications"
      on public.job_applications
      for update
      to authenticated
      using (user_id = auth.uid())
      with check (user_id = auth.uid());
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'job_applications'
      and policyname = 'Users can delete their own job applications'
  ) then
    create policy "Users can delete their own job applications"
      on public.job_applications
      for delete
      to authenticated
      using (user_id = auth.uid());
  end if;
end
$$;
