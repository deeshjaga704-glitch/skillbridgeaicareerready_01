-- Store the profile photo URL (a compressed data URL) on the student profile,
-- so the photo survives reloads and shows on other devices.
alter table public.student_profiles
  add column if not exists avatar_url text;
