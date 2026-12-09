begin;

do $$
declare
  owner_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  published_id uuid := gen_random_uuid();
  draft_id uuid := gen_random_uuid();
begin
  insert into auth.users(id) values (owner_id), (other_id);
  insert into public.surveys (id, owner_id, title) values
    (published_id, owner_id, '공개 조회 점검'), (draft_id, owner_id, '초안 조회 점검');
  insert into public.questions (survey_id, prompt, type) values (published_id, '테스트 질문', 'text');
  update public.surveys set status = 'published' where id = published_id;
  perform set_config('lookup.owner', owner_id::text, true);
  perform set_config('lookup.other', other_id::text, true);
  perform set_config('lookup.open', published_id::text, true);
  perform set_config('lookup.draft', draft_id::text, true);
end;
$$;

set local role anon;
do $$
declare
  payload jsonb := public.get_public_survey(current_setting('lookup.open')::uuid);
begin
  if has_table_privilege('public.surveys', 'SELECT') or has_table_privilege('public.questions', 'SELECT') then
    raise exception '익명으로 테이블을 직접 조회할 수 있음';
  end if;
  if not coalesce(payload @> '{"state":"open","title":"공개 조회 점검","questions":[{"prompt":"테스트 질문"}]}', false)
    or payload - array['state', 'title', 'description', 'questions'] <> '{}'::jsonb
    or (payload->'questions'->0) - array['id', 'prompt', 'type', 'required', 'options'] <> '{}'::jsonb
    or public.get_public_survey(current_setting('lookup.draft')::uuid) is not null then
    raise exception '공개 조회 결과 또는 공개 필드가 잘못됨';
  end if;
end;
$$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('lookup.other'), true);
do $$
declare published_id uuid := current_setting('lookup.open')::uuid;
begin
  if exists (select 1 from public.surveys where id = published_id)
    or exists (select 1 from public.questions where survey_id = published_id)
    or public.get_public_survey(published_id) is null then
    raise exception '다른 계정의 공개 링크 조회 범위가 잘못됨';
  end if;
end;
$$;
select set_config('request.jwt.claim.sub', current_setting('lookup.owner'), true);
do $$
declare published_id uuid := current_setting('lookup.open')::uuid;
begin
  if not exists (select 1 from public.surveys where id = published_id)
    or not exists (select 1 from public.questions where survey_id = published_id) then
    raise exception '작성자가 본인 설문 또는 질문을 조회할 수 없음';
  end if;
end;
$$;
rollback;
