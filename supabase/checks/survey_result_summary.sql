-- 임시 데이터로 날짜 경계, 스팸 제외와 원본 페이지의 일관성을 확인합니다.
begin;
do $$
declare
  owner uuid := gen_random_uuid();
  other_owner uuid := gen_random_uuid();
  survey uuid := gen_random_uuid();
  basis uuid := gen_random_uuid();
  target uuid := gen_random_uuid();
  text_question uuid := gen_random_uuid();
  response uuid;
begin
  insert into auth.users(id) values (owner), (other_owner);
  insert into public.surveys(id, owner_id, title) values (survey, owner, '집계 점검');
  insert into public.questions(id, survey_id, prompt, type, options, position) values
    (basis, survey, '분류', 'multiple', '["A","B"]', 0),
    (target, survey, '선택', 'multiple', '["X","Y"]', 1),
    (text_question, survey, '의견', 'text', '[]', 2);
  update public.surveys set status = 'published' where id = survey;
  for n in 1..106 loop
    insert into public.responses(survey_id, submitted_at, is_spam)
      values (survey, case n when 105 then '2026-11-30 14:59:59+00'::timestamptz
        when 106 then '2026-12-01 15:00:00+00'::timestamptz else '2026-11-30 15:00:00+00'::timestamptz end, n = 104)
      returning id into response;
    insert into public.answers(response_id, question_id, value) values
      (response, basis, (case n when 1 then '["A","B"]' when 2 then '[]' else '["A"]' end)::jsonb),
      (response, target, (case n when 1 then '["X","Y"]' when 2 then '["Y"]' when 3 then '[]' else '["X"]' end)::jsonb),
      (response, text_question, to_jsonb(case n when 1 then '첫 의견' when 2 then '둘째 의견' when 3 then chr(160) else '' end));
  end loop;
  perform set_config('test_report.owner', owner::text, true);
  perform set_config('test_report.other', other_owner::text, true);
  perform set_config('test_report.survey', survey::text, true);
  perform set_config('test_report.basis', basis::text, true);
  perform set_config('test_report.target', target::text, true);
  perform set_config('test_report.text', text_question::text, true);
end;
$$;
set constraints all immediate;
select set_config('request.jwt.claim.sub', current_setting('test_report.owner'), true);
set local role authenticated;
do $$
declare
  survey uuid := current_setting('test_report.survey')::uuid;
  basis uuid := current_setting('test_report.basis')::uuid;
  target uuid := current_setting('test_report.target')::uuid;
  text_question uuid := current_setting('test_report.text')::uuid;
  begin_at timestamptz := '2026-11-30 15:00:00+00';
  end_at timestamptz := '2026-12-01 15:00:00+00';
  report jsonb;
  groups jsonb;
  page_row record;
  seen uuid[] := '{}';
  cursor_time timestamptz;
  cursor_id uuid;
  page_size integer;
begin
  report := public.get_survey_result_summary(survey, begin_at, end_at, 'Asia/Seoul');
  if not coalesce(report @> '{"count":103,"allCount":105,"days":{"2026-12-01":103}}', false)
     or jsonb_array_length(report->'recent') <> 10
     or report->'questions'->target::text is distinct from '{"total":102,"counts":{"X":101,"Y":2}}'::jsonb
     or report->'questions'->text_question::text->>'total' is distinct from '2' then
    raise exception '기간별 응답, 날짜 추이 또는 질문 집계 불일치';
  end if;
  groups := public.get_survey_group_summary(survey, begin_at, end_at, basis, target);
  if not coalesce(groups @> '[{"label":"A","size":102,"total":101},{"label":"B","size":1,"total":1},{"label":null,"size":1,"total":1}]', false)
     or (select value from public.get_survey_text_answers(survey, begin_at, end_at, text_question, basis, 'B')) is distinct from '"첫 의견"'::jsonb
     or (select value from public.get_survey_text_answers(survey, begin_at, end_at, text_question, basis, null)) is distinct from '"둘째 의견"'::jsonb then
    raise exception '복수 그룹 또는 미분류 의견 불일치';
  end if;
  loop
    page_size := 0;
    for page_row in select * from public.get_survey_export_rows(survey, begin_at, end_at, cursor_time, cursor_id, null)
    loop
      if page_row.id = any(seen) or jsonb_array_length(page_row.answers) <> 3 then
        raise exception '원본 CSV에 중복 또는 누락된 답변이 있음';
      end if;
      seen := array_append(seen, page_row.id);
      cursor_time := page_row.submitted_at;
      cursor_id := page_row.id;
      page_size := page_size + 1;
    end loop;
    exit when page_size = 0;
  end loop;
  if cardinality(seen) <> 103 then raise exception '원본 CSV와 집계 건수가 다름'; end if;
end;
$$;
select set_config('request.jwt.claim.sub', current_setting('test_report.other'), true);
do $$
declare survey uuid := current_setting('test_report.survey')::uuid;
begin
  if public.get_survey_result_summary(survey, null, null, 'UTC') is not null
     or exists (select 1 from public.get_survey_export_rows(survey, null, null, null, null, null)) then
    raise exception '다른 작성자의 분석이나 원본을 조회함';
  end if;
end;
$$;
reset role;
select '기간별 집계·그룹·주관식·원본 페이지 및 소유자 권한 통과' as result;
rollback;
