begin;

do $$
declare
  operator_id uuid := gen_random_uuid();
  creator_id uuid := gen_random_uuid();
  fixture_survey uuid := gen_random_uuid();
  joined_at timestamptz := now() - interval '8 days';
  first_publish timestamptz := joined_at + interval '2 hours';
begin
  update survey_link_internal.activation_tracking set started_at = now() - interval '9 days';
  insert into auth.users (id, email, created_at, email_confirmed_at) values
    (operator_id, 'fixture-operator@example.com', now(), now()),
    (creator_id, 'fixture-creator@example.com', joined_at, joined_at + interval '10 minutes');
  insert into survey_link_internal.operations_admins(user_id) values (operator_id);
  insert into public.surveys(id, owner_id, title, created_at)
    values (fixture_survey, creator_id, '제작자 분석 점검', joined_at + interval '1 hour');
  insert into public.questions(survey_id, prompt, type) values (fixture_survey, '의견', 'text');
  update public.surveys set status = 'published' where id = fixture_survey;
  update survey_link_internal.survey_first_publications set published_at = first_publish where survey_id = fixture_survey;
  update public.surveys set status = 'closed' where id = fixture_survey;
  update public.surveys set status = 'published' where id = fixture_survey;
  if not exists (select 1 from survey_link_internal.survey_first_publications p
    where p.survey_id = fixture_survey and p.published_at = first_publish) then
    raise exception '재발행이 최초 발행 시각을 변경함';
  end if;
  insert into public.responses(survey_id, submitted_at, is_spam)
  values (fixture_survey, first_publish + interval '1 hour', true),
         (fixture_survey, joined_at + interval '170 hours', false);
  perform set_config('activation_test.operator', operator_id::text, true);
  perform set_config('activation_test.survey', fixture_survey::text, true);
end;
$$;

set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('activation_test.operator'), 'aal', 'aal1')::text, true);
do $$
begin
  if has_table_privilege('survey_link_internal.survey_first_publications', 'SELECT') then
    raise exception '일반 로그인 역할이 발행 시각을 직접 조회함';
  end if;
  begin
    perform public.operations_activation(7);
    raise exception '2단계 인증 전 운영자가 퍼널을 조회함';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('activation_test.operator'), 'aal', 'aal2')::text, true);
do $$
begin
  if not public.operations_activation(7) @> '{"joined":1,"confirmed":1,"saved":1,"published":1,"received":0}' then
    raise exception '관찰 기간, 신규 가입, 스팸 제외 조건이 일치하지 않음';
  end if;
end;
$$;

reset role;
update public.responses set is_spam = false
where survey_id = current_setting('activation_test.survey')::uuid and is_spam;

set local role authenticated;
do $$
begin
  if not public.operations_activation(7) @> '{"received":1}' then
    raise exception '7일 안에 받은 유효 응답이 누락됨';
  end if;
end;
$$;

rollback;
