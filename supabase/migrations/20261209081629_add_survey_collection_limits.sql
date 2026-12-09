begin;

alter table public.surveys
  add column closes_at timestamptz check (isfinite(closes_at)),
  add column max_responses integer check (max_responses between 1 and 1000000);

create or replace function survey_link_internal.is_survey_closed(p_survey_id uuid)
returns boolean language sql security definer set search_path = ''
as $$
  select exists (
    select 1 from public.surveys s
    where s.id = p_survey_id and (
      s.status = 'closed' or (s.status = 'published' and (
        s.closes_at <= clock_timestamp()
        or case when s.max_responses is null then false else exists (
          select 1 from public.responses r where r.survey_id = s.id
          offset (s.max_responses - 1) limit 1
        ) end
      ))
    )
  );
$$;

alter function public.is_survey_closed(uuid) volatile;

create or replace function survey_link_internal.submit_survey_response(p_survey_id uuid, p_answers jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  survey_status text;
  cutoff timestamptz;
begin
  if p_survey_id is null or jsonb_typeof(p_answers) is distinct from 'array' then
    raise exception '유효한 설문과 답변 배열이 필요합니다.' using errcode = '22023';
  end if;

  select status into survey_status from public.surveys where id = p_survey_id for update;
  if not found or survey_status is distinct from 'published'
     or survey_link_internal.is_survey_closed(p_survey_id) then
    raise exception '응답 수집이 종료되었거나 발행되지 않은 설문입니다.' using errcode = '42501';
  end if;

  cutoff := clock_timestamp() - interval '1 minute';
  if exists (
    select 1 from public.responses
    where survey_id = p_survey_id and submitted_at > cutoff
    order by submitted_at desc offset 59 limit 1
  ) then
    raise exception '새 응답이 몰리고 있습니다. 잠시 후 다시 제출해 주세요.' using errcode = 'PT429';
  end if;

  return survey_link_internal.store_survey_response(p_survey_id, p_answers);
end;
$$;

create function public.save_survey_with_collection_limits(
  p_survey_id uuid, p_title text, p_description text, p_questions jsonb,
  p_expected_updated_at timestamptz, p_basis_question_id uuid, p_target_question_id uuid,
  p_closes_at timestamptz, p_max_responses integer
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  saved jsonb;
  saved_version timestamptz;
begin
  saved := public.save_survey_with_analysis_plan(p_survey_id, p_title, p_description,
    p_questions, p_expected_updated_at, p_basis_question_id, p_target_question_id);

  update public.surveys
  set closes_at = p_closes_at, max_responses = p_max_responses
  where id = (saved->>'id')::uuid and owner_id = (select auth.uid())
  returning updated_at into saved_version;
  if not found then
    raise exception '설문 설정을 저장할 권한이 없습니다.' using errcode = '42501';
  end if;
  return jsonb_build_object('id', saved->>'id', 'updated_at', saved_version);
end;
$$;

revoke all on function public.save_survey_with_collection_limits(uuid, text, text, jsonb, timestamptz, uuid, uuid, timestamptz, integer)
  from public, anon, authenticated;
grant execute on function public.save_survey_with_collection_limits(uuid, text, text, jsonb, timestamptz, uuid, uuid, timestamptz, integer)
  to authenticated;

commit;
