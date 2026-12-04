-- 임시 설문으로 익명 응답의 재시도를 검증한 뒤 데이터를 모두 롤백합니다.
begin;
do $$
declare
  owner uuid := gen_random_uuid();
  survey uuid := gen_random_uuid();
  question uuid := gen_random_uuid();
begin
  insert into auth.users (id) values (owner);
  insert into public.surveys (id, owner_id, title) values (survey, owner, '제출 재시도 점검');
  insert into public.questions (id, survey_id, prompt, type) values (question, survey, '의견', 'text');
  update public.surveys set status = 'published' where id = survey;
  perform set_config('test_retry.survey', survey::text, true);
  perform set_config('test_retry.answers', jsonb_build_array(jsonb_build_object('question_id', question, 'value', '의견'))::text, true);
  perform set_config('test_retry.key', gen_random_uuid()::text, true);
end;
$$;

set local role anon;
do $$
declare
  survey uuid := current_setting('test_retry.survey')::uuid;
  answers jsonb := current_setting('test_retry.answers')::jsonb;
  key uuid := current_setting('test_retry.key')::uuid;
  receipt uuid;
begin
  begin
    perform public.submit_survey_response_once(survey, '[]', key);
    raise exception '잘못된 답변이 접수됨';
  exception when invalid_parameter_value then null;
  end;
  receipt := public.submit_survey_response_once(survey, answers, key);
  if public.submit_survey_response_once(survey, answers, key) is distinct from receipt then
    raise exception '재시도한 접수 번호가 다름';
  end if;
  if public.submit_survey_response_once(survey, answers, gen_random_uuid()) = receipt then
    raise exception '별도 제출의 접수 번호가 같음';
  end if;
  perform set_config('test_retry.receipt', receipt::text, true);
end;
$$;
reset role;
update public.surveys set status = 'closed' where id = current_setting('test_retry.survey')::uuid;
set local role anon;
do $$
declare
  survey uuid := current_setting('test_retry.survey')::uuid;
  answers jsonb := current_setting('test_retry.answers')::jsonb;
begin
  if public.submit_survey_response_once(survey, answers, current_setting('test_retry.key')::uuid)
      is distinct from current_setting('test_retry.receipt')::uuid then
    raise exception '마감 후 기존 접수 확인 실패';
  end if;
  begin
    perform public.submit_survey_response_once(survey, answers, gen_random_uuid());
    raise exception '마감 후 신규 응답이 접수됨';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
do $$
declare survey uuid := current_setting('test_retry.survey')::uuid;
begin
  if (select count(*) from public.responses where survey_id = survey) <> 2
     or (select count(*) from public.answers a join public.responses r on r.id = a.response_id where r.survey_id = survey) <> 2 then
    raise exception '응답 또는 답변이 누락되거나 중복됨';
  end if;
end;
$$;
rollback;
