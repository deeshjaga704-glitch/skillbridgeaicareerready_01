create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table if not exists public.student_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null,
  education_level text,
  current_job_role text,
  bio text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.career_goals (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student_profiles(id) on delete cascade,
  target_role text not null,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.skill_progress (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student_profiles(id) on delete cascade,
  skill_name text not null,
  category text,
  proficiency integer,
  target_proficiency integer,
  evidence_count integer not null default 0,
  last_practiced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, skill_name)
);

create table if not exists public.roadmaps (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student_profiles(id) on delete cascade,
  career_goal_id uuid references public.career_goals(id) on delete set null,
  title text not null,
  description text,
  status text not null default 'active',
  progress_percentage integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.roadmap_steps (
  id uuid primary key default gen_random_uuid(),
  roadmap_id uuid not null references public.roadmaps(id) on delete cascade,
  title text not null,
  description text,
  skill_category text,
  step_order integer not null,
  status text not null default 'pending',
  progress_percentage integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.learning_tasks (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student_profiles(id) on delete cascade,
  roadmap_step_id uuid references public.roadmap_steps(id) on delete set null,
  title text not null,
  description text,
  category text,
  difficulty text,
  estimated_minutes integer,
  due_date timestamptz,
  status text not null default 'pending',
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mentor_conversations (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student_profiles(id) on delete cascade,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mentor_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.mentor_conversations(id) on delete cascade,
  role text not null,
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mentor_memory (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student_profiles(id) on delete cascade,
  content text not null,
  category text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists student_profiles_user_id_idx on public.student_profiles(user_id);
create index if not exists career_goals_student_id_idx on public.career_goals(student_id);
create index if not exists career_goals_status_idx on public.career_goals(status);
create index if not exists skill_progress_student_id_idx on public.skill_progress(student_id);
create index if not exists skill_progress_skill_name_idx on public.skill_progress(skill_name);
create index if not exists roadmaps_student_id_idx on public.roadmaps(student_id);
create index if not exists roadmaps_status_idx on public.roadmaps(status);
create index if not exists roadmap_steps_roadmap_id_idx on public.roadmap_steps(roadmap_id);
create index if not exists roadmap_steps_step_order_idx on public.roadmap_steps(roadmap_id, step_order);
create index if not exists learning_tasks_student_id_idx on public.learning_tasks(student_id);
create index if not exists learning_tasks_roadmap_step_id_idx on public.learning_tasks(roadmap_step_id);
create index if not exists learning_tasks_status_idx on public.learning_tasks(student_id, status);
create index if not exists mentor_conversations_student_id_idx on public.mentor_conversations(student_id);
create index if not exists mentor_messages_conversation_id_idx on public.mentor_messages(conversation_id);
create index if not exists mentor_memory_student_id_idx on public.mentor_memory(student_id);

create trigger set_student_profiles_updated_at
before update on public.student_profiles
for each row execute function public.set_updated_at();

create trigger set_career_goals_updated_at
before update on public.career_goals
for each row execute function public.set_updated_at();

create trigger set_skill_progress_updated_at
before update on public.skill_progress
for each row execute function public.set_updated_at();

create trigger set_roadmaps_updated_at
before update on public.roadmaps
for each row execute function public.set_updated_at();

create trigger set_roadmap_steps_updated_at
before update on public.roadmap_steps
for each row execute function public.set_updated_at();

create trigger set_learning_tasks_updated_at
before update on public.learning_tasks
for each row execute function public.set_updated_at();

create trigger set_mentor_conversations_updated_at
before update on public.mentor_conversations
for each row execute function public.set_updated_at();

create trigger set_mentor_messages_updated_at
before update on public.mentor_messages
for each row execute function public.set_updated_at();

create trigger set_mentor_memory_updated_at
before update on public.mentor_memory
for each row execute function public.set_updated_at();

alter table public.student_profiles enable row level security;
alter table public.career_goals enable row level security;
alter table public.skill_progress enable row level security;
alter table public.roadmaps enable row level security;
alter table public.roadmap_steps enable row level security;
alter table public.learning_tasks enable row level security;
alter table public.mentor_conversations enable row level security;
alter table public.mentor_messages enable row level security;
alter table public.mentor_memory enable row level security;

create policy "Students can manage own student profiles"
  on public.student_profiles for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "Students can manage own career goals"
  on public.career_goals for all
  to authenticated
  using (exists (select 1 from public.student_profiles p where p.id = career_goals.student_id and p.user_id = auth.uid()))
  with check (exists (select 1 from public.student_profiles p where p.id = career_goals.student_id and p.user_id = auth.uid()));

create policy "Students can manage own skill progress"
  on public.skill_progress for all
  to authenticated
  using (exists (select 1 from public.student_profiles p where p.id = skill_progress.student_id and p.user_id = auth.uid()))
  with check (exists (select 1 from public.student_profiles p where p.id = skill_progress.student_id and p.user_id = auth.uid()));

create policy "Students can manage own roadmaps"
  on public.roadmaps for all
  to authenticated
  using (exists (select 1 from public.student_profiles p where p.id = roadmaps.student_id and p.user_id = auth.uid()))
  with check (exists (select 1 from public.student_profiles p where p.id = roadmaps.student_id and p.user_id = auth.uid()));

create policy "Students can manage own roadmap steps"
  on public.roadmap_steps for all
  to authenticated
  using (exists (select 1 from public.roadmaps r join public.student_profiles p on p.id = r.student_id where r.id = roadmap_steps.roadmap_id and p.user_id = auth.uid()))
  with check (exists (select 1 from public.roadmaps r join public.student_profiles p on p.id = r.student_id where r.id = roadmap_steps.roadmap_id and p.user_id = auth.uid()));

create policy "Students can manage own learning tasks"
  on public.learning_tasks for all
  to authenticated
  using (exists (select 1 from public.student_profiles p where p.id = learning_tasks.student_id and p.user_id = auth.uid()))
  with check (exists (select 1 from public.student_profiles p where p.id = learning_tasks.student_id and p.user_id = auth.uid()));

create policy "Students can manage own mentor conversations"
  on public.mentor_conversations for all
  to authenticated
  using (exists (select 1 from public.student_profiles p where p.id = mentor_conversations.student_id and p.user_id = auth.uid()))
  with check (exists (select 1 from public.student_profiles p where p.id = mentor_conversations.student_id and p.user_id = auth.uid()));

create policy "Students can manage own mentor messages"
  on public.mentor_messages for all
  to authenticated
  using (exists (select 1 from public.mentor_conversations c join public.student_profiles p on p.id = c.student_id where c.id = mentor_messages.conversation_id and p.user_id = auth.uid()))
  with check (exists (select 1 from public.mentor_conversations c join public.student_profiles p on p.id = c.student_id where c.id = mentor_messages.conversation_id and p.user_id = auth.uid()));

create policy "Students can manage own mentor memory"
  on public.mentor_memory for all
  to authenticated
  using (exists (select 1 from public.student_profiles p where p.id = mentor_memory.student_id and p.user_id = auth.uid()))
  with check (exists (select 1 from public.student_profiles p where p.id = mentor_memory.student_id and p.user_id = auth.uid()));

do $$
begin
  if to_regclass('public.user_connections') is not null then
    drop trigger if exists set_user_connections_updated_at on public.user_connections;
    create trigger set_user_connections_updated_at
    before update on public.user_connections
    for each row execute function public.set_updated_at();
  end if;
end
$$;
