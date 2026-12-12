-- Track when a student has read their employer intro requests, so the badge
-- on the profile button only counts new ones.
alter table public.employer_requests
  add column if not exists seen_at timestamptz;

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
        'createdAt', request.created_at,
        'seenAt', request.seen_at
      )
      order by request.created_at desc
    ),
    '[]'::jsonb
  )
  from public.employer_requests request
  join public.student_profiles p on p.id = request.student_id
  where p.user_id = auth.uid();
$$;

create or replace function public.mark_employer_requests_seen()
returns jsonb
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  marked integer;
begin
  update public.employer_requests request
  set seen_at = now()
  from public.student_profiles p
  where p.id = request.student_id
    and p.user_id = auth.uid()
    and request.seen_at is null;

  get diagnostics marked = row_count;
  return jsonb_build_object('ok', true, 'marked', marked);
end;
$$;

revoke all on function public.mark_employer_requests_seen() from public;
grant execute on function public.mark_employer_requests_seen() to authenticated;
