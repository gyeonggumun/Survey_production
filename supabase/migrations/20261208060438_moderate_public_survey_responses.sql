begin;

alter table public.responses
  add column is_spam boolean not null default false,
  alter column submitted_at set default clock_timestamp();

create policy "Survey owners can mark spam responses" on public.responses
for update to authenticated
using (exists (
  select 1 from public.surveys as survey
  where survey.id = responses.survey_id and survey.owner_id = (select auth.uid())
))
with check (exists (
  select 1 from public.surveys as survey
  where survey.id = responses.survey_id and survey.owner_id = (select auth.uid())
));
grant update (is_spam) on public.responses to authenticated;

-- 검증·저장 구현은 유지하고 이전 공개 제출 경로도 같은 제한을 사용합니다.
alter function public.submit_survey_response(uuid, jsonb) set schema survey_link_internal;
alter function survey_link_internal.submit_survey_response(uuid, jsonb) rename to store_survey_response;
revoke all on function survey_link_internal.store_survey_response(uuid, jsonb) from public, anon, authenticated;

create function survey_link_internal.submit_survey_response(p_survey_id uuid, p_answers jsonb)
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
  if not found or survey_status is distinct from 'published' then
    raise exception '발행된 설문만 응답할 수 있습니다.' using errcode = '42501';
  end if;

  cutoff := clock_timestamp() - interval '1 minute';
  -- 모든 접수를 세어 스팸 분류가 제출 한도를 늘리지 않게 합니다.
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

create function public.submit_survey_response(p_survey_id uuid, p_answers jsonb)
returns uuid language sql security invoker set search_path = ''
as $$ select survey_link_internal.submit_survey_response(p_survey_id, p_answers); $$;

revoke all on function survey_link_internal.submit_survey_response(uuid, jsonb),
  public.submit_survey_response(uuid, jsonb) from public, anon, authenticated;
grant execute on function survey_link_internal.submit_survey_response(uuid, jsonb),
  public.submit_survey_response(uuid, jsonb) to anon, authenticated;

commit;
