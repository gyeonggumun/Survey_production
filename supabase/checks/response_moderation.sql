-- 임시 설문과 계정으로 검증한 뒤 모두 롤백합니다.
begin;
do $$
declare
  owner uuid := gen_random_uuid();
  other_owner uuid := gen_random_uuid();
  survey uuid := gen_random_uuid();
  question uuid := gen_random_uuid();
begin
  insert into auth.users(id) values (owner), (other_owner);
  insert into public.surveys(id, owner_id, title) values (survey, owner, '제출 제한 점검');
  insert into public.questions(id, survey_id, prompt, type) values (question, survey, '의견', 'text');
  update public.surveys set status = 'published' where id = survey;
  perform set_config('test_spam.owner', owner::text, true);
  perform set_config('test_spam.other', other_owner::text, true);
  perform set_config('test_spam.survey', survey::text, true);
  perform set_config('test_spam.answers', jsonb_build_array(jsonb_build_object('question_id', question, 'value', '응답'))::text, true);
  perform set_config('test_spam.key', gen_random_uuid()::text, true);
  insert into public.responses(survey_id) select survey from generate_series(1, 59);
  insert into public.responses(survey_id, submitted_at) values (survey, clock_timestamp() - interval '2 minutes');
end;
$$;

set constraints all immediate;
set local role anon;
do $$
declare
  survey uuid := current_setting('test_spam.survey')::uuid;
  answers jsonb := current_setting('test_spam.answers')::jsonb;
  key uuid := current_setting('test_spam.key')::uuid;
  receipt uuid;
begin
  receipt := public.submit_survey_response_once(survey, answers, key);
  if public.submit_survey_response_once(survey, answers, key) is distinct from receipt then raise exception '기존 접수 확인 실패'; end if;
  begin
    perform public.submit_survey_response_once(survey, answers, gen_random_uuid());
    raise exception '새 제출이 제한되지 않음';
  exception when sqlstate 'PT429' then null;
  end;
  begin
    perform public.submit_survey_response(survey, answers);
    raise exception '이전 제출 함수의 한도가 적용되지 않음';
  exception when sqlstate 'PT429' then null;
  end;
  if has_function_privilege('survey_link_internal.store_survey_response(uuid,jsonb)', 'EXECUTE')
     or has_column_privilege('public.responses', 'is_spam', 'UPDATE') then
    raise exception '저장 또는 분류 권한이 익명 역할에 있음';
  end if;
  perform set_config('test_spam.receipt', receipt::text, true);
end;
$$;
reset role;

select set_config('request.jwt.claim.sub', current_setting('test_spam.other'), true);
set local role authenticated;
do $$
begin
  update public.responses set is_spam = true where id = current_setting('test_spam.receipt')::uuid;
  if found then raise exception '다른 계정이 스팸으로 표시함'; end if;
end;
$$;

select set_config('request.jwt.claim.sub', current_setting('test_spam.owner'), true);
do $$
declare
  survey uuid := current_setting('test_spam.survey')::uuid;
  receipt uuid := current_setting('test_spam.receipt')::uuid;
begin
  if has_column_privilege('public.responses', 'submitted_at', 'UPDATE') then raise exception '제출 시각에 수정 권한이 있음'; end if;
  update public.responses set is_spam = true where id = receipt and not is_spam;
  if not found or (select count(*) from public.responses where survey_id = survey and not is_spam) <> 60
     or not exists (select 1 from public.answers where response_id = receipt) then
    raise exception '스팸 분류 또는 답변 보존 실패';
  end if;
  update public.responses set is_spam = false where id = receipt and is_spam;
  if not found or (select count(*) from public.responses where survey_id = survey and not is_spam) <> 61 then
    raise exception '응답 복원 실패';
  end if;
end;
$$;
reset role;
select '제출 한도·중복 재시도·스팸 분류·복원 통과' as result;
rollback;
