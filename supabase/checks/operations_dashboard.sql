begin;

do $$
declare
  operator_id uuid := gen_random_uuid();
  regular_id uuid := gen_random_uuid();
begin
  insert into auth.users(id) values (operator_id), (regular_id);
  insert into survey_link_internal.operations_admins(user_id) values (operator_id);
  perform set_config('operations_test.admin', operator_id::text, true);
  perform set_config('operations_test.regular', regular_id::text, true);
end;
$$;

set local role anon;
do $$
begin
  if has_function_privilege('public.operations_metrics(integer)', 'EXECUTE')
    or has_function_privilege('public.operations_access()', 'EXECUTE') then
    raise exception '비로그인 방문자가 운영 함수에 접근할 수 있음';
  end if;
end;
$$;
reset role;

set local role authenticated;
do $$
declare
  operator_id text := current_setting('operations_test.admin');
  regular_id text := current_setting('operations_test.regular');
  result jsonb;
begin
  if has_table_privilege('survey_link_internal.operations_admins', 'SELECT')
    or has_table_privilege('survey_link_internal.operations_admins', 'INSERT') then
    raise exception '로그인 계정이 운영자 명단에 접근할 수 있음';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', regular_id, 'aal', 'aal2')::text, true);
  if public.operations_access() then raise exception '일반 계정이 운영자로 확인됨'; end if;
  begin
    perform public.operations_metrics(7);
    raise exception '일반 계정이 지표를 조회함';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', operator_id, 'aal', 'aal1')::text, true);
  if not public.operations_access() then raise exception '등록된 운영자를 확인할 수 없음'; end if;
  begin
    perform public.operations_metrics(7);
    raise exception '2단계 인증 전 운영자가 지표를 조회함';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', operator_id, 'aal', 'aal2')::text, true);
  result := public.operations_metrics(7);
  if jsonb_array_length(result->'daily') is distinct from 7
    or not coalesce(result ?& array['new_creators', 'valid_responses', 'pending_reports'], false) then
    raise exception '운영 지표 응답 또는 날짜 구간이 잘못됨';
  end if;
end;
$$;

reset role;
delete from survey_link_internal.operations_admins where user_id = current_setting('operations_test.admin')::uuid;
set local role authenticated;
do $$
begin
  begin
    perform public.operations_metrics(7);
    raise exception '회수된 계정이 기존 세션으로 운영 지표를 조회함';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
