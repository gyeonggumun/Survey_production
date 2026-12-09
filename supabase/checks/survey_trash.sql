-- 모든 점검 데이터는 롤백합니다.
begin;

do $$
declare
  owner uuid := gen_random_uuid();
  other_owner uuid := gen_random_uuid();
  survey uuid := gen_random_uuid();
  question uuid := gen_random_uuid();
begin
  insert into auth.users (id) values (owner), (other_owner);
  insert into public.surveys (id, owner_id, title) values (survey, owner, '휴지통 점검');
  insert into public.questions (id, survey_id, prompt, type) values (question, survey, '의견', 'text');
  update public.surveys set status = 'published' where id = survey;
  perform set_config('test_trash.owner', owner::text, true);
  perform set_config('test_trash.other', other_owner::text, true);
  perform set_config('test_trash.survey', survey::text, true);
  perform set_config('test_trash.answers', jsonb_build_array(jsonb_build_object('question_id', question, 'value', '첫 응답'))::text, true);
end;
$$;

set constraints all immediate;
set local role anon;
select public.submit_survey_response_once(current_setting('test_trash.survey')::uuid, current_setting('test_trash.answers')::jsonb, gen_random_uuid());
reset role;

select set_config('request.jwt.claim.sub', current_setting('test_trash.owner'), true);
set local role authenticated;
do $$
declare survey uuid := current_setting('test_trash.survey')::uuid;
begin
  if public.set_survey_trashed(survey, true) <> 'closed' then raise exception '발행 설문의 응답 수집이 중단되지 않음'; end if;
  if not exists (select 1 from public.list_trashed_surveys() where id = survey)
     or exists (select 1 from public.surveys where id = survey)
     or exists (select 1 from public.questions where survey_id = survey)
     or exists (select 1 from public.responses where survey_id = survey)
     then raise exception '휴지통과 일반 조회의 접근 범위가 잘못됨'; end if;
  if has_table_privilege('public.surveys', 'DELETE') then raise exception '직접 영구 삭제 권한이 남아 있음'; end if;
end;
$$;
reset role;

set local role anon;
do $$
declare survey uuid := current_setting('test_trash.survey')::uuid;
begin
  if has_table_privilege('public.surveys', 'SELECT')
     or has_table_privilege('public.questions', 'SELECT')
     or public.get_public_survey(survey) is not null
     or not public.is_survey_closed(survey)
     then raise exception '휴지통 설문의 공개 조회 상태가 잘못됨'; end if;
  if has_function_privilege('public.list_trashed_surveys()', 'EXECUTE')
     or has_function_privilege('public.set_survey_trashed(uuid,boolean)', 'EXECUTE')
     then raise exception '익명 사용자에게 휴지통 호출 권한이 있음'; end if;
  begin
    perform public.submit_survey_response_once(survey, current_setting('test_trash.answers')::jsonb, gen_random_uuid());
    raise exception '휴지통 설문에 새 응답이 저장됨';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

select set_config('request.jwt.claim.sub', current_setting('test_trash.other'), true);
set local role authenticated;
do $$
declare survey uuid := current_setting('test_trash.survey')::uuid;
begin
  if exists (select 1 from public.list_trashed_surveys() where id = survey) then raise exception '다른 사용자가 휴지통을 조회함'; end if;
  begin
    perform public.set_survey_trashed(survey, false);
    raise exception '다른 사용자가 설문을 복구함';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', current_setting('test_trash.owner'), true);
do $$
declare
  survey uuid := current_setting('test_trash.survey')::uuid;
  draft uuid;
begin
  if public.set_survey_trashed(survey, false) <> 'closed' then raise exception '복구 시 공개 응답 수집이 자동 재개됨'; end if;
  if not exists (select 1 from public.surveys where id = survey and status = 'closed')
     or not exists (select 1 from public.questions where survey_id = survey)
     or not exists (select 1 from public.responses r join public.answers a on a.response_id = r.id where r.survey_id = survey and a.value = '"첫 응답"'::jsonb)
     or exists (select 1 from public.list_trashed_surveys() where id = survey)
     then raise exception '복구 후 설문 또는 질문·답변을 볼 수 없음'; end if;
  update public.surveys set status = 'published' where id = survey;
  if not found then raise exception '복구한 설문의 응답 수집을 재개하지 못함'; end if;

  draft := public.save_survey(null, '임시 저장 설문', '', '[]');
  if public.set_survey_trashed(draft, true) <> 'draft' or public.set_survey_trashed(draft, false) <> 'draft' then
    raise exception '임시 저장 상태가 보존되지 않음';
  end if;
end;
$$;
reset role;

select '휴지통 이동·공개 차단·소유자 복구·응답 보존 통과' as result;
rollback;
