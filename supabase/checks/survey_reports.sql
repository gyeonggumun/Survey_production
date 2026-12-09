begin;

do $$
declare
  owner_id uuid := gen_random_uuid();
  survey_id uuid := gen_random_uuid();
begin
  insert into auth.users(id) values (owner_id);
  insert into public.surveys(id, owner_id, title) values (survey_id, owner_id, '신고 점검 설문');
  insert into public.questions(survey_id, prompt, type) values (survey_id, '의견', 'text');
  update public.surveys set status = 'published' where id = survey_id;
  perform set_config('report_test.survey', survey_id::text, true);
end;
$$;

set local role anon;
do $$
declare survey uuid := current_setting('report_test.survey')::uuid;
begin
  if has_table_privilege('survey_link_internal.survey_reports', 'SELECT')
    or has_function_privilege('survey_link_internal.review_survey_report(uuid,text,text)', 'EXECUTE') then
    raise exception '비로그인 사용자에게 신고 처리 권한이 있음';
  end if;
  perform public.report_public_survey(survey, 'phishing');
  perform public.report_public_survey(survey, 'phishing');
end;
$$;
reset role;

do $$
declare
  survey uuid := current_setting('report_test.survey')::uuid;
  report_id uuid;
begin
  select id into strict report_id from survey_link_internal.survey_reports where survey_id = survey;
  if not survey_link_internal.review_survey_report(report_id, 'suspended', '격리 검증')
    or not public.is_survey_closed(survey)
    or public.get_public_survey(survey)->>'state' is distinct from 'closed' then
    raise exception '신고 처리로 공개 설문이 차단되지 않음';
  end if;
  begin
    perform public.submit_survey_response_once(survey, '[]'::jsonb, gen_random_uuid());
    raise exception '차단 중 새 응답이 접수됨';
  exception when insufficient_privilege then null;
  end;
  if not survey_link_internal.review_survey_report(report_id, 'restore', '격리 검증')
    or public.is_survey_closed(survey) then
    raise exception '차단 해제 후 설문이 열리지 않음';
  end if;
end;
$$;

rollback;
