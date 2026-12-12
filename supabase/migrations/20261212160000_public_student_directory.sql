-- Public directory of enrolled SkillBridge students for the employers page.
-- Returns one card per student profile: role, education, verified skills and proof counts.
-- A student is left out when they turn off "Show my profile to employers".
alter table public.student_profiles
  add column if not exists visible_to_employers boolean not null default true;
create or replace function public.list_skillbridge_students()
returns jsonb
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select coalesce(jsonb_agg(card order by card->>'name'), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', p.id,
      'name', p.name,
      'targetRole', coalesce(goal.target_role, p.current_job_role),
      'educationLevel', p.education_level,
      'avatarUrl', p.avatar_url,
      'verifiedSkills', coalesce(proof.skills, '[]'::jsonb),
      'verifiedCount', coalesce(proof.verified_count, 0),
      'evidenceCount', coalesce(stats.evidence_count, 0),
      'averageScore', coalesce(proof.average_score, 0),
      'lastVerifiedAt', proof.last_verified_at
    ) as card
    from public.student_profiles p
    left join lateral (
      select cg.target_role
      from public.career_goals cg
      where cg.student_id = p.id and cg.status = 'active'
      order by cg.updated_at desc
      limit 1
    ) goal on true
    left join lateral (
      select
        jsonb_agg(
          jsonb_build_object(
            'name', latest.skill_name,
            'method', latest.method,
            'timestamp', latest."timestamp",
            'score',
              case
                when latest.analysis->>'overall' ~ '^(100|[0-9]{1,2})$'
                  then (latest.analysis->>'overall')::integer
                else 0
              end
          )
          order by latest.skill_name
        ) as skills,
        count(*) as verified_count,
        round(
          avg(
            case
              when latest.analysis->>'overall' ~ '^(100|[0-9]{1,2})$'
                then (latest.analysis->>'overall')::integer
              else null
            end
          )
        ) as average_score,
        max(latest."timestamp") as last_verified_at
      from (
        select distinct on (lower(v.skill_name)) v.*
        from public.verification_records v
        where v.student_id = p.id
          and v.outcome = 'verified'
        order by lower(v.skill_name), v."timestamp" desc, v.created_at desc
      ) latest
    ) proof on true
    left join lateral (
      select count(*) as evidence_count
      from public.verification_records v
      where v.student_id = p.id
    ) stats on true
    where p.name is not null
      and length(btrim(p.name)) > 0
      and p.visible_to_employers is not false
  ) s;
$$;

revoke all on function public.list_skillbridge_students() from public;
grant execute on function public.list_skillbridge_students() to anon, authenticated;
