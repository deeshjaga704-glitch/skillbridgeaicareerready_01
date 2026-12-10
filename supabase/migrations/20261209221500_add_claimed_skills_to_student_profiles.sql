alter table public.student_profiles
  add column if not exists claimed_skills jsonb not null default '[]'::jsonb;
