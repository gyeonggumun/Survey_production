begin;

alter table public.responses add column submission_key uuid;
create unique index responses_survey_submission_key_idx
  on public.responses (survey_id, submission_key) where submission_key is not null;

create function survey_link_internal.submit_survey_response_once(
  p_survey_id uuid, p_answers jsonb, p_submission_key uuid
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  receipt uuid;
begin
  if p_submission_key is null then
    raise exception '제출 식별자가 필요합니다.' using errcode = '22023';
  end if;

  -- 기존 제출·마감 함수와 같은 행을 먼저 잠가 동시 재시도도 한 번만 저장합니다.
  perform 1 from public.surveys where id = p_survey_id for update;
  select id into receipt from public.responses
    where survey_id = p_survey_id and submission_key = p_submission_key;
  if found then return receipt; end if;

  receipt := public.submit_survey_response(p_survey_id, p_answers);
  update public.responses set submission_key = p_submission_key where id = receipt;
  return receipt;
end;
$$;
revoke all on function survey_link_internal.submit_survey_response_once(uuid, jsonb, uuid) from public;
grant execute on function survey_link_internal.submit_survey_response_once(uuid, jsonb, uuid) to anon, authenticated;

create function public.submit_survey_response_once(p_survey_id uuid, p_answers jsonb, p_submission_key uuid)
returns uuid language sql security invoker set search_path = ''
as $$ select survey_link_internal.submit_survey_response_once(p_survey_id, p_answers, p_submission_key); $$;
revoke all on function public.submit_survey_response_once(uuid, jsonb, uuid) from public;
grant execute on function public.submit_survey_response_once(uuid, jsonb, uuid) to anon, authenticated;

commit;
