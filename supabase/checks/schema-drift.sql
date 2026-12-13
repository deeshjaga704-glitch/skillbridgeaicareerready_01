-- Read-only schema check. It does not change data.
-- Run it in the Supabase SQL editor for the live project and compare the result
-- with the migrations in supabase/migrations.
--
-- Anything that shows ok = false means the live database is behind the repo.

select 'student_profiles.seen_at' as item,
       exists (
         select 1 from information_schema.columns
         where table_schema = 'public'
           and table_name = 'student_profiles'
           and column_name = 'seen_at'
       ) as ok
union all
select 'student_profiles.public_passport_slug',
       exists (
         select 1 from information_schema.columns
         where table_schema = 'public'
           and table_name = 'student_profiles'
           and column_name = 'public_passport_slug'
       )
union all
select 'student_profiles.mentor_confirmed',
       exists (
         select 1 from information_schema.columns
         where table_schema = 'public'
           and table_name = 'student_profiles'
           and column_name = 'mentor_confirmed'
       )
union all
select 'student_profiles.avatar_url',
       exists (
         select 1 from information_schema.columns
         where table_schema = 'public'
           and table_name = 'student_profiles'
           and column_name = 'avatar_url'
       )
union all
select 'table job_applications',
       exists (
         select 1 from information_schema.tables
         where table_schema = 'public'
           and table_name = 'job_applications'
       )
union all
select 'function mark_employer_requests_seen',
       exists (
         select 1 from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public'
           and p.proname = 'mark_employer_requests_seen'
       )
union all
select 'function list_my_employer_requests',
       exists (
         select 1 from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public'
           and p.proname = 'list_my_employer_requests'
       );
