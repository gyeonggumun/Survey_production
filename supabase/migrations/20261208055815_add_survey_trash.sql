begin;

alter table public.surveys
  add column trashed_at timestamptz,
  add constraint surveys_trashed_unpublished_check check (trashed_at is null or status <> 'published');

create index surveys_owner_trash_idx on public.surveys (owner_id, trashed_at desc)
  where trashed_at is not null;

-- 질문과 응답의 정책도 이 상위 설문 조회 조건을 따릅니다.
alter policy "Owners and published surveys can be read" on public.surveys
  using (trashed_at is null and (owner_id = (select auth.uid()) or status = 'published'));
alter policy "Owners can create surveys" on public.surveys
  with check (trashed_at is null and owner_id = (select auth.uid()));
alter policy "Owners can update surveys" on public.surveys
  using (trashed_at is null and owner_id = (select auth.uid()))
  with check (trashed_at is null and owner_id = (select auth.uid()));

drop policy "Owners can delete surveys" on public.surveys;
revoke delete on public.surveys from public, anon, authenticated;

create function survey_link_internal.set_survey_trashed(p_survey_id uuid, p_trashed boolean)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  owner uuid := auth.uid();
  survey public.surveys%rowtype;
begin
  if owner is null or p_trashed is null then
    raise exception '휴지통을 변경할 수 없습니다.' using errcode = '42501';
  end if;

  -- 제출과 편집이 사용하는 설문 행을 잠가 상태 전환과 응답 저장을 직렬화합니다.
  select * into survey from public.surveys where id = p_survey_id and owner_id = owner for update;
  if not found then
    raise exception '설문을 찾을 수 없거나 권한이 없습니다.' using errcode = '42501';
  end if;

  if (survey.trashed_at is not null) is distinct from p_trashed then
    update public.surveys
    set trashed_at = case when p_trashed then clock_timestamp() end,
        status = case when p_trashed and status = 'published' then 'closed' else status end
    where id = p_survey_id
    returning status into survey.status;
  end if;
  return survey.status;
end;
$$;

create function survey_link_internal.list_trashed_surveys()
returns table (id uuid, title text, description text, status text, trashed_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.title, s.description, s.status, s.trashed_at
  from public.surveys as s
  where s.owner_id = (select auth.uid()) and s.trashed_at is not null;
$$;

create function public.set_survey_trashed(p_survey_id uuid, p_trashed boolean)
returns text language sql security invoker set search_path = ''
as $$ select survey_link_internal.set_survey_trashed(p_survey_id, p_trashed); $$;

create function public.list_trashed_surveys()
returns table (id uuid, title text, description text, status text, trashed_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from survey_link_internal.list_trashed_surveys(); $$;

revoke all on function survey_link_internal.set_survey_trashed(uuid, boolean),
  survey_link_internal.list_trashed_surveys(), public.set_survey_trashed(uuid, boolean),
  public.list_trashed_surveys() from public, anon, authenticated;
grant execute on function survey_link_internal.set_survey_trashed(uuid, boolean),
  survey_link_internal.list_trashed_surveys(), public.set_survey_trashed(uuid, boolean),
  public.list_trashed_surveys() to authenticated;

commit;
