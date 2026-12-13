begin;

do $$
declare
  owner_id uuid := gen_random_uuid();
  operator_id uuid := gen_random_uuid();
  survey_id uuid := gen_random_uuid();
begin
  insert into auth.users(id) values (owner_id), (operator_id);
  insert into survey_link_internal.operations_admins(user_id) values (operator_id);
  insert into public.surveys(id, owner_id, title) values (survey_id, owner_id, '신고 점검 설문');
  insert into public.questions(survey_id, prompt, type) values (survey_id, '의견', 'text');
  update public.surveys set status = 'published' where id = survey_id;
  perform set_config('report_test.survey', survey_id::text, true);
  perform set_config('report_test.owner', owner_id::text, true);
  perform set_config('report_test.operator', operator_id::text, true);
end;
$$;

set local role anon;
do $$
declare survey uuid := current_setting('report_test.survey')::uuid;
begin
  if has_table_privilege('survey_link_internal.survey_reports', 'SELECT')
    or has_function_privilege('public.operations_report_queue(text,timestamptz,uuid)', 'EXECUTE')
    or has_function_privilege('public.operations_review_report(uuid,text)', 'EXECUTE')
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

select public.report_public_survey(current_setting('report_test.survey')::uuid, 'spam');
select set_config('report_test.report', id::text, true)
from survey_link_internal.survey_reports
where survey_id = current_setting('report_test.survey')::uuid and reason = 'spam';

with surveys as (
  insert into public.surveys(owner_id, title)
  select current_setting('report_test.owner')::uuid, '대기열 점검' from generate_series(1, 22)
  returning id
), reports as (
  insert into survey_link_internal.survey_reports(survey_id, reason, reported_at)
  select id, 'other', '2020-01-01T00:00:00Z' from surveys
  returning id
)
select set_config('report_test.old_ids', array_agg(id order by id)::text, true) from reports;

set local role authenticated;
do $$
declare
  report_id uuid := current_setting('report_test.report')::uuid;
  report jsonb;
  old_ids uuid[] := current_setting('report_test.old_ids')::uuid[];
  oldest_page jsonb;
  next_page jsonb;
  last_visible jsonb;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('report_test.owner'), 'aal', 'aal2')::text, true);
  begin
    perform public.operations_report_queue('pending', null, null);
    raise exception '일반 작성자가 신고 목록을 열 수 있음';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('report_test.operator'), 'aal', 'aal1')::text, true);
  begin
    perform public.operations_report_queue('pending_oldest', null, null);
    raise exception '2단계 인증 전 운영자가 오래된 신고 목록을 열 수 있음';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operations_review_report(report_id, 'suspended');
    raise exception '2단계 인증 전 운영자가 차단함';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('report_test.operator'), 'aal', 'aal2')::text, true);
  oldest_page := public.operations_report_queue('pending_oldest', null, null);
  if jsonb_array_length(oldest_page) <> 21
    or (select array_agg((item->>'id')::uuid order by entry_no) from jsonb_array_elements(oldest_page) with ordinality as entries(item, entry_no))
      is distinct from old_ids[1:21] then
    raise exception '오래된 미처리 신고가 접수 시각과 ID 순서로 정렬되지 않음';
  end if;
  last_visible := oldest_page->19;
  next_page := public.operations_report_queue('pending_oldest', (last_visible->>'reported_at')::timestamptz, (last_visible->>'id')::uuid);
  if (next_page->0->>'id')::uuid is distinct from old_ids[21]
    or (next_page->1->>'id')::uuid is distinct from old_ids[22] then
    raise exception '접수 시각이 같은 신고가 다음 페이지에서 누락되거나 중복됨';
  end if;
  select item into report from jsonb_array_elements(public.operations_report_queue('pending', null, null)) item
    where item->>'id' = report_id::text;
  if not coalesce(report @> '{"reason":"spam","can_open":true}', false)
    or report - array['id','survey_id','title','reason','reported_at','decision','reviewed_at','restored_at','can_open'] <> '{}'::jsonb then
    raise exception '신고 큐의 공개 범위가 잘못됨';
  end if;
  if not public.operations_review_report(report_id, 'suspended') then raise exception '운영자가 차단하지 못함'; end if;
  if public.operations_review_report(report_id, 'dismissed') then raise exception '이미 처리한 신고를 덮어씀'; end if;
  if not public.operations_report_queue('suspended', null, null) @> jsonb_build_array(jsonb_build_object('id', report_id, 'can_open', false)) then
    raise exception '차단된 신고가 목록에 나타나지 않음';
  end if;
  if not public.operations_review_report(report_id, 'restore') then raise exception '운영자가 차단을 해제하지 못함'; end if;
end;
$$;
reset role;

do $$
begin
  if not exists (select 1 from survey_link_internal.survey_reports
    where id = current_setting('report_test.report')::uuid
      and reviewed_by = current_setting('report_test.operator') and restored_by = reviewed_by and restored_at is not null) then
    raise exception '운영자 처리 이력이 기록되지 않음';
  end if;
end;
$$;

rollback;
