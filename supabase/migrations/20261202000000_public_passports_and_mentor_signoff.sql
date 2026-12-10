alter table public.student_profiles
  add column if not exists public_passport_slug text;

create unique index if not exists student_profiles_public_passport_slug_idx
  on public.student_profiles (public_passport_slug)
  where public_passport_slug is not null;

create or replace function public.ensure_public_passport_slug(slug_candidate text)
returns text
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  selected_slug text;
begin
  if auth.uid() is null then
    raise exception 'Sign in before creating a public proof passport.';
  end if;
  if slug_candidate !~ '^[a-f0-9]{40}$' then
    raise exception 'The public passport slug candidate is invalid.';
  end if;

  update public.student_profiles
  set public_passport_slug = coalesce(public_passport_slug, slug_candidate)
  where user_id = auth.uid()
  returning public_passport_slug into selected_slug;

  if selected_slug is null then
    raise exception 'Complete your profile before creating a public proof passport.';
  end if;
  return selected_slug;
end;
$$;

alter table public.verification_records
  add column if not exists mentor_signoff_token text,
  add column if not exists mentor_name text,
  add column if not exists mentor_email text,
  add column if not exists mentor_confirmed boolean not null default false,
  add column if not exists mentor_confirmed_at timestamptz,
  add column if not exists mentor_attribution text;

create unique index if not exists verification_records_mentor_signoff_token_idx
  on public.verification_records (mentor_signoff_token)
  where mentor_signoff_token is not null;

create or replace function public.get_public_proof_passport(passport_slug_input text)
returns jsonb
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select jsonb_build_object(
    'name', p.name,
    'targetRole', coalesce(goal.target_role, p.current_job_role),
    'records',
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', proof.id,
            'skillName', proof.skill_name,
            'method', proof.method,
            'outcome', proof.outcome,
            'evidenceSummary',
              case
                when proof.method = 'github-repo' then
                  'Public repository reviewed' ||
                  case
                    when proof.analysis->'repo'->>'fullName' is not null
                      then ': ' || (proof.analysis->'repo'->>'fullName')
                    else ''
                  end
                when proof.method = 'in-platform-project' then
                  'Project evidence assessed; uploaded files and private notes are not shared.'
                when proof.method = 'instructor-signoff' then
                  'Mentor-reviewed skill evidence'
                else proof.method || ' evidence recorded for this skill'
              end,
            'timestamp', proof."timestamp",
            'mentorConfirmed', proof.mentor_confirmed,
            'analysis', jsonb_build_object(
              'overall',
                case
                  when proof.analysis->>'overall' ~ '^(100|[0-9]{1,2})$'
                    then (proof.analysis->>'overall')::integer
                  else 0
                end,
              'layers',
                jsonb_strip_nulls(
                  jsonb_build_object(
                    'layer1_artifact',
                      case
                        when jsonb_typeof(proof.analysis->'layers'->'layer1_artifact') = 'object'
                          then jsonb_build_object(
                            'completed', proof.analysis->'layers'->'layer1_artifact'->>'completed' = 'true',
                            'passed', proof.analysis->'layers'->'layer1_artifact'->>'passed' = 'true'
                          )
                        else null
                      end,
                    'layer2_assessment',
                      case
                        when jsonb_typeof(proof.analysis->'layers'->'layer2_assessment') = 'object'
                          then jsonb_build_object(
                            'completed', proof.analysis->'layers'->'layer2_assessment'->>'completed' = 'true',
                            'passed', proof.analysis->'layers'->'layer2_assessment'->>'passed' = 'true'
                          )
                        else null
                      end,
                    'layer3_scenario',
                      case
                        when jsonb_typeof(proof.analysis->'layers'->'layer3_scenario') = 'object'
                          then jsonb_build_object(
                            'completed', proof.analysis->'layers'->'layer3_scenario'->>'completed' = 'true',
                            'passed', proof.analysis->'layers'->'layer3_scenario'->>'passed' = 'true'
                          )
                        else null
                      end
                  )
                ),
              'integrityStatus',
                case
                  when proof.analysis->>'integrityStatus' in ('verified_clean', 'focus_warning', 'flagged')
                    then proof.analysis->>'integrityStatus'
                  else 'verified_clean'
                end,
              'tabSwitchCount',
                case
                  when proof.analysis->>'tabSwitchCount' ~ '^(10000|[0-9]{1,4})$'
                    then (proof.analysis->>'tabSwitchCount')::integer
                  else 0
                end
            )
          )
          order by proof."timestamp" desc
        )
        from (
          select distinct on (lower(v.skill_name)) v.*
          from public.verification_records v
          where v.student_id = p.id
            and v.outcome = 'verified'
          order by lower(v.skill_name), v."timestamp" desc, v.created_at desc
        ) proof
      ),
      '[]'::jsonb
    )
  )
  from public.student_profiles p
  left join lateral (
    select cg.target_role
    from public.career_goals cg
    where cg.student_id = p.id and cg.status = 'active'
    order by cg.updated_at desc
    limit 1
  ) goal on true
  where p.public_passport_slug = passport_slug_input
  limit 1;
$$;

create or replace function public.get_public_mentor_signoff(signoff_token_input text)
returns jsonb
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select jsonb_build_object(
    'studentName', profile.name,
    'skillName', request_row.skill_name,
    'projectSummary',
      left(
        regexp_replace(
          regexp_replace(request_row.evidence_summary, E'Instructor: [^\\n\\r]+', 'Mentor sign-off requested'),
          E'[\\n\\r\\t]+',
          ' ',
          'g'
        ),
        1200
      ),
    'mentorName', request_row.mentor_name,
    'mentorEmail', request_row.mentor_email,
    'confirmed', request_row.mentor_confirmed,
    'confirmedAt', request_row.mentor_confirmed_at,
    'attribution', request_row.mentor_attribution
  )
  from public.verification_records request_row
  join public.student_profiles profile on profile.id = request_row.student_id
  where request_row.mentor_signoff_token = signoff_token_input
    and request_row.method = 'instructor-signoff'
  limit 1;
$$;

create or replace function public.confirm_public_mentor_signoff(signoff_token_input text)
returns jsonb
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  selected_record public.verification_records%rowtype;
  confirmation_time timestamptz;
  attribution_text text;
begin
  select *
    into selected_record
    from public.verification_records
    where mentor_signoff_token = signoff_token_input
      and method = 'instructor-signoff'
    for update;

  if not found then
    raise exception 'This mentor sign-off link is invalid or no longer available.';
  end if;

  if selected_record.mentor_confirmed then
    return jsonb_build_object(
      'confirmed', true,
      'confirmedAt', selected_record.mentor_confirmed_at,
      'attribution', selected_record.mentor_attribution
    );
  end if;

  confirmation_time := now();
  attribution_text := format(
    'Bearer-link confirmation; invitation addressed to %s <%s>. The invitee identity was not independently verified.',
    coalesce(nullif(selected_record.mentor_name, ''), 'mentor'),
    coalesce(nullif(selected_record.mentor_email, ''), 'email not supplied')
  );

  update public.verification_records
  set mentor_confirmed = true,
      mentor_confirmed_at = confirmation_time,
      mentor_attribution = attribution_text
  where id = selected_record.id;

  return jsonb_build_object(
    'confirmed', true,
    'confirmedAt', confirmation_time,
    'attribution', attribution_text
  );
end;
$$;

revoke all on function public.get_public_proof_passport(text) from public;
revoke all on function public.get_public_mentor_signoff(text) from public;
revoke all on function public.confirm_public_mentor_signoff(text) from public;
revoke all on function public.ensure_public_passport_slug(text) from public;
grant execute on function public.ensure_public_passport_slug(text) to authenticated;
grant execute on function public.get_public_proof_passport(text) to anon, authenticated;
grant execute on function public.get_public_mentor_signoff(text) to anon, authenticated;
grant execute on function public.confirm_public_mentor_signoff(text) to anon, authenticated;
