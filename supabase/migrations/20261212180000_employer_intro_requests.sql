-- Employer intro requests: an employer can ask a visible student for an intro,
-- and the student can read the requests in their profile panel.
create table if not exists public.employer_requests (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student_profiles(id) on delete cascade,
  employer_name text not null,
  employer_email text not null,
  message text not null,
  created_at timestamptz not null default now()
);

create index if not exists employer_requests_student_idx
  on public.employer_requests (student_id, created_at desc);

alter table public.employer_requests enable row level security;

drop policy if exists "Students read their own employer requests" on public.employer_requests;
create policy "Students read their own employer requests"
  on public.employer_requests for select
  to authenticated
  using (
    exists (
      select 1 from public.student_profiles p
      where p.id = employer_requests.student_id
        and p.user_id = auth.uid()
    )
  );

create or replace function public.request_student_intro(
  student_id_input uuid,
  employer_name_input text,
  employer_email_input text,
  message_input text
)
returns jsonb
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  target public.student_profiles%rowtype;
  clean_name text := btrim(coalesce(employer_name_input, ''));
  clean_email text := btrim(coalesce(employer_email_input, ''));
  clean_message text := btrim(coalesce(message_input, ''));
begin
  if length(clean_name) < 2 or length(clean_name) > 120 then
    raise exception 'Enter your name.';
  end if;
  if clean_email !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(clean_email) > 200 then
    raise exception 'Enter a valid email address.';
  end if;
  if length(clean_message) < 20 or length(clean_message) > 2000 then
    raise exception 'Write a message between 20 and 2000 characters.';
  end if;

  select * into target from public.student_profiles where id = student_id_input;
  if not found or target.visible_to_employers is false then
    raise exception 'This student is not open to employer requests.';
  end if;

  insert into public.employer_requests (student_id, employer_name, employer_email, message)
  values (target.id, clean_name, clean_email, clean_message);

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.list_my_employer_requests()
returns jsonb
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', request.id,
        'employerName', request.employer_name,
        'employerEmail', request.employer_email,
        'message', request.message,
        'createdAt', request.created_at
      )
      order by request.created_at desc
    ),
    '[]'::jsonb
  )
  from public.employer_requests request
  join public.student_profiles p on p.id = request.student_id
  where p.user_id = auth.uid();
$$;

revoke all on function public.request_student_intro(uuid, text, text, text) from public;
revoke all on function public.list_my_employer_requests() from public;
grant execute on function public.request_student_intro(uuid, text, text, text) to anon, authenticated;
grant execute on function public.list_my_employer_requests() to authenticated;
