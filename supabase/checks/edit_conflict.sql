-- 임시 사용자의 두 편집 탭을 같은 버전에서 시작하고 전체 점검을 롤백합니다.
begin;
select set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
insert into auth.users(id) values (current_setting('request.jwt.claim.sub')::uuid);
set local role authenticated;
do $$
declare
  survey uuid;
  first_version timestamptz;
  saved jsonb;
  questions jsonb := jsonb_build_array(jsonb_build_object(
    'id', gen_random_uuid(), 'type', 'text', 'prompt', '최신 질문', 'required', true, 'options', '[]'::jsonb));
begin
  survey := public.save_survey(null, '초안', '', '[]');
  select updated_at into strict first_version from public.surveys where id = survey;
  saved := public.save_survey_versioned(survey, '첫 탭', '', questions, first_version);
  if (saved->>'updated_at')::timestamptz <= first_version then raise exception '버전 갱신 실패'; end if;
  begin
    perform public.save_survey_versioned(survey, '두 번째 탭', '', '[]', first_version);
    raise exception '오래된 버전 저장 허용';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    perform public.save_survey(survey, '구버전 화면', '', '[]');
    raise exception '버전 없는 수정 허용';
  exception when sqlstate 'PT409' then null;
  end;
  update public.surveys set status = 'published' where id = survey and updated_at = first_version;
  if found then raise exception '오래된 버전 발행 허용'; end if;
  if not exists (select 1 from public.surveys where id = survey and title = '첫 탭' and status = 'draft')
    or not exists (select 1 from public.questions where survey_id = survey and prompt = '최신 질문')
    then raise exception '최신 저장본 손실'; end if;
  saved := public.save_survey_versioned(survey, '다시 편집', '', questions, (saved->>'updated_at')::timestamptz);
  update public.surveys set status = 'published' where id = survey and updated_at = (saved->>'updated_at')::timestamptz;
  if not found then raise exception '최신 버전 발행 실패'; end if;
end;
$$;
rollback;
