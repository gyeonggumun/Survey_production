begin;

-- 같은 트랜잭션에서 연속 수정해도 버전이 반드시 앞으로 이동합니다.
create or replace function public.set_survey_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  return new;
end;
$$;

create function public.save_survey_versioned(
  p_survey_id uuid, p_title text, p_description text, p_questions jsonb,
  p_expected_updated_at timestamptz
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  saved public.surveys%rowtype;
  owner uuid := auth.uid();
begin
  if owner is null then
    raise exception '로그인 후 설문을 저장해 주세요.' using errcode = '42501';
  end if;
  if p_survey_id is null then
    insert into public.surveys (owner_id, title, description)
    values (owner, coalesce(nullif(btrim(p_title), ''), '제목 없는 설문'), coalesce(btrim(p_description), ''))
    returning * into saved;
  else
    update public.surveys set title = coalesce(nullif(btrim(p_title), ''), '제목 없는 설문'),
      description = coalesce(btrim(p_description), '')
    where id = p_survey_id and owner_id = owner and updated_at = p_expected_updated_at
    returning * into saved;
    if not found then
      if not exists (select 1 from public.surveys where id = p_survey_id and owner_id = owner) then
        raise exception '설문이 삭제되었거나 수정 권한이 없습니다.' using errcode = '42501';
      end if;
      raise exception '최신 저장본을 확인한 뒤 다시 저장해 주세요.' using errcode = 'PT409';
    end if;
  end if;
  perform public.save_survey_questions(saved.id, p_questions);
  return jsonb_build_object('id', saved.id, 'updated_at', saved.updated_at);
end;
$$;
revoke all on function public.save_survey_versioned(uuid, text, text, jsonb, timestamptz) from public;
grant execute on function public.save_survey_versioned(uuid, text, text, jsonb, timestamptz) to authenticated;

-- 이전 화면에서 새 설문 생성·복제는 허용하고, 버전 없는 기존 설문 수정은 차단합니다.
create or replace function public.save_survey(p_survey_id uuid, p_title text, p_description text, p_questions jsonb)
returns uuid language sql security invoker set search_path = '' as $$
  select (public.save_survey_versioned(p_survey_id, p_title, p_description, p_questions, null)->>'id')::uuid;
$$;

commit;
