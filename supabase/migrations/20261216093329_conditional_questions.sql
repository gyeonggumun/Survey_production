begin;

alter table public.questions add column display_if jsonb;

-- 순서를 바꾸는 동안에는 임시 위치를 사용하므로 최종 상태에서 앞 질문 참조를 확인합니다.
create function survey_link_internal.validate_question_condition()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  survey_key uuid := case when tg_op = 'DELETE' then old.survey_id else new.survey_id end;
begin
  if tg_op = 'UPDATE' and old.display_if is distinct from new.display_if
    and exists (select 1 from public.responses where survey_id = survey_key) then
    raise exception '응답이 제출된 설문의 질문 구조는 변경할 수 없습니다.' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.questions q
    where (q.survey_id = survey_key or (tg_op = 'UPDATE' and q.survey_id = old.survey_id))
      and q.display_if is not null and not exists (
        select 1 from public.questions parent
        where parent.survey_id = q.survey_id and parent.position < q.position
          and parent.id::text = q.display_if->>'question_id'
          and parent.type in ('single','multiple')
          and jsonb_typeof(q.display_if->'option') = 'string'
          and btrim(q.display_if->>'option') <> ''
          and parent.options @> jsonb_build_array(q.display_if->'option')
          and q.display_if = jsonb_build_object('question_id', parent.id::text, 'option', q.display_if->'option')
      )
  ) then
    raise exception '앞선 객관식 질문과 유효한 선택지를 표시 조건으로 지정해 주세요.' using errcode = '22023';
  end if;
  return null;
end;
$$;
revoke all on function survey_link_internal.validate_question_condition() from public, anon, authenticated;

create constraint trigger check_question_condition
after insert or update or delete on public.questions deferrable initially deferred
for each row execute function survey_link_internal.validate_question_condition();

create or replace function public.save_survey_questions(
  p_survey_id uuid,
  p_questions jsonb
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_owner_id uuid;
  v_question_count integer;
  v_unique_id_count integer;
  v_offset integer;
  v_question_ids uuid[];
  v_question record;
  v_item jsonb;
begin
  if auth.uid() is null then
    raise exception '로그인 후 설문을 저장해 주세요.' using errcode = '42501';
  end if;

  if p_survey_id is null or jsonb_typeof(p_questions) <> 'array' then
    raise exception '설문과 질문 배열을 확인해 주세요.' using errcode = '22023';
  end if;

  if jsonb_array_length(p_questions) > 100 then
    raise exception '설문 질문은 100개까지 저장할 수 있습니다.' using errcode = '22023';
  end if;

  -- 설문 행 잠금으로 같은 설문의 동시 저장 충돌을 직렬화합니다.
  select survey.owner_id into v_owner_id
  from public.surveys as survey
  where survey.id = p_survey_id
  for update;

  if not found or v_owner_id <> auth.uid() then
    raise exception '설문을 찾을 수 없거나 수정 권한이 없습니다.' using errcode = '42501';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_questions) as item(value)
    where jsonb_typeof(item.value) <> 'object'
       or jsonb_typeof(item.value->'id') <> 'string'
       or (item.value->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or jsonb_typeof(item.value->'prompt') <> 'string'
       or jsonb_typeof(item.value->'type') <> 'string'
       or item.value->>'type' not in ('single', 'multiple', 'text')
       or jsonb_typeof(item.value->'required') <> 'boolean'
       or jsonb_typeof(item.value->'options') <> 'array'
  ) then
    raise exception '질문 형식이 올바르지 않습니다.' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_questions) as item(value)
    where length(item.value->>'prompt') > 300
       or exists (
         select 1
         from jsonb_array_elements(item.value->'options') as option_value(value)
         where jsonb_typeof(option_value.value) <> 'string'
            or length(option_value.value #>> '{}') > 120
       )
  ) then
    raise exception '질문은 300자, 선택지는 각각 120자까지 입력할 수 있습니다.' using errcode = '22023';
  end if;

  select count(*), count(distinct (item.value->>'id')::uuid)
  into v_question_count, v_unique_id_count
  from jsonb_array_elements(p_questions) as item(value);

  if v_question_count <> v_unique_id_count then
    raise exception '질문 ID가 중복되었습니다.' using errcode = '22023';
  end if;

  select coalesce(array_agg((item.value->>'id')::uuid), array[]::uuid[])
  into v_question_ids
  from jsonb_array_elements(p_questions) as item(value);

  if exists (
    select 1
    from public.questions as question
    where question.id = any(v_question_ids)
      and question.survey_id <> p_survey_id
  ) then
    raise exception '다른 설문에 속한 질문 ID는 사용할 수 없습니다.' using errcode = '42501';
  end if;

  -- 조건을 모르는 이전 편집기가 저장하며 기존 조건을 지우는 것을 막습니다.
  if exists (
    select 1 from public.questions q join jsonb_array_elements(p_questions) item
      on q.id = (item->>'id')::uuid
    where q.survey_id = p_survey_id and q.display_if is not null and not (item ? 'display_if')
  ) then
    raise exception '표시 조건을 지원하는 최신 편집기에서 다시 열어 주세요.' using errcode = '22023';
  end if;

  -- 질문 순서 이외의 구조 변경은 트리거가 응답 이력을 보호하며 거부합니다.
  -- 미리 검사해 화면에 이해하기 쉬운 오류를 반환합니다.
  if exists (select 1 from public.responses as response where response.survey_id = p_survey_id) then
    for v_question in
      select question.id, question.prompt, question.type, question.required, question.options
      from public.questions as question
      where question.survey_id = p_survey_id
    loop
      select item.value into v_item
      from jsonb_array_elements(p_questions) as item(value)
      where item.value->>'id' = v_question.id::text;

      if v_item is null
         or v_question.prompt is distinct from v_item->>'prompt'
         or v_question.type is distinct from v_item->>'type'
         or v_question.required is distinct from (v_item->>'required')::boolean
         or v_question.options is distinct from v_item->'options' then
        raise exception '응답이 제출된 설문의 질문 구조는 변경할 수 없습니다. 새 설문을 만들어 주세요.'
          using errcode = '23514';
      end if;
    end loop;

    if v_question_count <> (select count(*) from public.questions as question where question.survey_id = p_survey_id) then
      raise exception '응답이 제출된 설문의 질문 구조는 변경할 수 없습니다. 새 설문을 만들어 주세요.'
        using errcode = '23514';
    end if;
  end if;

  -- 기존 위치와 새 질문의 최종 위치가 겹치지 않는 임시 구간으로 이동합니다.
  -- 함수 전체는 단일 트랜잭션입니다.
  select greatest(coalesce(max(question.position), -1), v_question_count - 1) + 1
  into v_offset
  from public.questions as question
  where question.survey_id = p_survey_id;

  if v_offset > 0 then
    update public.questions as question
    set position = question.position + v_offset
    where question.survey_id = p_survey_id;
  end if;

  insert into public.questions (id, survey_id, prompt, type, required, options, display_if, position)
  select (item.value->>'id')::uuid,
         p_survey_id,
         item.value->>'prompt',
         item.value->>'type',
         (item.value->>'required')::boolean,
         item.value->'options',
         nullif(item.value->'display_if', 'null'::jsonb),
         (item.ordinality - 1)::integer
  from jsonb_array_elements(p_questions) with ordinality as item(value, ordinality)
  on conflict (id) do update
  set prompt = excluded.prompt,
      type = excluded.type,
      required = excluded.required,
      options = excluded.options,
      display_if = excluded.display_if,
      position = excluded.position;

  delete from public.questions as question
  where question.survey_id = p_survey_id
    and not (question.id = any(v_question_ids));
end;
$$;

create or replace function survey_link_internal.get_public_survey(p_survey_id uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select case
    when survey_link_internal.is_survey_closed(s.id) then jsonb_build_object('state', 'closed')
    else jsonb_build_object(
      'state', 'open',
      'title', s.title,
      'description', s.description,
      'questions', coalesce((
        select jsonb_agg(jsonb_build_object('id', q.id, 'prompt', q.prompt,
          'type', q.type, 'required', q.required, 'options', q.options) ||
          case when q.display_if is null then '{}'::jsonb else jsonb_build_object('display_if', q.display_if) end
          order by q.position, q.id)
        from public.questions q where q.survey_id = s.id
      ), '[]'::jsonb)
    )
  end
  from public.surveys s
  where s.id = p_survey_id and s.trashed_at is null and s.status in ('published', 'closed');
$$;

create or replace function survey_link_internal.store_survey_response(
  p_survey_id uuid,
  p_answers jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_response_id uuid;
  v_question_count integer;
  v_answer_count integer;
  v_question record;
  v_answer jsonb;
  v_value jsonb;
  v_survey_status text;
  v_visible jsonb := '{}'::jsonb;
begin
  if p_survey_id is null or jsonb_typeof(p_answers) <> 'array' then
    raise exception '유효한 설문과 답변 배열이 필요합니다.' using errcode = '22023';
  end if;

  if jsonb_array_length(p_answers) > 100 then
    raise exception '응답 가능한 질문 수를 초과했습니다.' using errcode = '22023';
  end if;

  -- 질문 저장 RPC와 동일한 설문 행을 잠급니다. 검증부터 답변 저장까지
  -- 질문 수정·발행 취소가 끼어들지 않도록 트랜잭션 종료까지 잠금이 유지됩니다.
  select survey.status
    into v_survey_status
  from public.surveys as survey
  where survey.id = p_survey_id
  for update;

  if not found or v_survey_status is distinct from 'published' then
    raise exception '발행된 설문만 응답할 수 있습니다.' using errcode = '42501';
  end if;

  select count(*) into v_question_count
  from public.questions as question
  where question.survey_id = p_survey_id;

  select count(*) into v_answer_count
  from jsonb_array_elements(p_answers);

  if v_answer_count <> v_question_count then
    raise exception '설문 질문에 맞는 답변이 필요합니다.' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_answers) as item(value)
    where jsonb_typeof(item.value) <> 'object'
       or jsonb_typeof(item.value->'question_id') <> 'string'
       or not (item.value ? 'value')
  ) then
    raise exception '답변 형식이 올바르지 않습니다.' using errcode = '22023';
  end if;

  if (select count(distinct item.value->>'question_id') from jsonb_array_elements(p_answers) as item(value)) <> v_answer_count then
    raise exception '질문 ID가 중복되었습니다.' using errcode = '22023';
  end if;

  for v_question in
    select question.id, question.type, question.required, question.options, question.display_if
    from public.questions as question
    where question.survey_id = p_survey_id
    order by question.position, question.id
  loop
    select item.value into v_answer
    from jsonb_array_elements(p_answers) as item(value)
    where item.value->>'question_id' = v_question.id::text;

    if v_answer is null then
      raise exception '설문 질문과 답변이 일치하지 않습니다.' using errcode = '22023';
    end if;

    v_value := v_answer->'value';

    -- 앞에서 실제로 표시한 질문의 검증된 답변만 다음 조건에 사용합니다.
    if v_question.display_if is not null and not coalesce(
      (v_visible -> (v_question.display_if->>'question_id')) @> (v_question.display_if->'option'), false
    ) then
      if v_value is distinct from (case when v_question.type = 'multiple' then '[]'::jsonb else '""'::jsonb end) then
        raise exception '표시되지 않은 질문에 답변할 수 없습니다.' using errcode = '22023';
      end if;
      continue;
    end if;

    if v_question.required and (
      v_value is null
      or v_value = 'null'::jsonb
      or v_value = '""'::jsonb
      or v_value = '[]'::jsonb
      or (jsonb_typeof(v_value) = 'string' and length(btrim(v_value #>> '{}')) = 0)
    ) then
      raise exception '필수 질문에 답변해야 합니다.' using errcode = '22023';
    end if;

    if v_value is null or v_value = 'null'::jsonb then
      v_value := '""'::jsonb;
    end if;

    if v_question.type = 'text' then
      if jsonb_typeof(v_value) <> 'string' or length(v_value #>> '{}') > 5000 then
        raise exception '주관식 답변은 5000자 이내의 문자열이어야 합니다.' using errcode = '22023';
      end if;
    elsif v_question.type = 'single' then
      if jsonb_typeof(v_value) <> 'string' then
        raise exception '단일 선택 질문의 응답 형식이 올바르지 않습니다.' using errcode = '22023';
      end if;
      if v_value <> '""'::jsonb and not exists (
        select 1 from jsonb_array_elements_text(v_question.options) as option_value(value)
        where option_value.value = v_value #>> '{}'
      ) then
        raise exception '질문에 없는 선택지입니다.' using errcode = '22023';
      end if;
    elsif v_question.type = 'multiple' then
      if jsonb_typeof(v_value) <> 'array' or jsonb_array_length(v_value) > jsonb_array_length(v_question.options) then
        raise exception '복수 선택 질문의 응답 형식이 올바르지 않습니다.' using errcode = '22023';
      end if;
      if exists (
        select 1 from jsonb_array_elements(v_value) as selected(value)
        where jsonb_typeof(selected.value) <> 'string'
           or not exists (
             select 1 from jsonb_array_elements_text(v_question.options) as option_value(value)
             where option_value.value = selected.value #>> '{}'
           )
      ) then
        raise exception '질문에 없는 선택지가 포함되어 있습니다.' using errcode = '22023';
      end if;
      if (select count(*) from jsonb_array_elements(v_value)) <> (
        select count(distinct selected.value #>> '{}') from jsonb_array_elements(v_value) as selected(value)
      ) then
        raise exception '선택지가 중복되었습니다.' using errcode = '22023';
      end if;
    else
      raise exception '지원하지 않는 질문 유형입니다.' using errcode = '22023';
    end if;
    v_visible := v_visible || jsonb_build_object(v_question.id::text, v_value);
  end loop;

  -- 모든 답변 검증을 마친 뒤 응답 본문과 각 답변을 같은 트랜잭션에 저장합니다.
  insert into public.responses (survey_id)
  values (p_survey_id)
  returning id into v_response_id;

  insert into public.answers (response_id, question_id, value)
  select v_response_id,
         (item.value->>'question_id')::uuid,
         item.value->'value'
  from jsonb_array_elements(p_answers) as item(value)
  where v_visible ? (item.value->>'question_id');

  return v_response_id;
end;
$$;

commit;
