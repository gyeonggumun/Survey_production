begin;

create table public.survey_analysis_plans (
  survey_id uuid primary key references public.surveys(id) on delete cascade,
  basis_question_id uuid,
  target_question_id uuid,
  check (
    (basis_question_id is null and target_question_id is null)
    or (basis_question_id is not null and target_question_id is not null
      and basis_question_id <> target_question_id)
  )
);

alter table public.survey_analysis_plans enable row level security;
revoke all on public.survey_analysis_plans from public, anon, authenticated;
grant select, insert, update on public.survey_analysis_plans to authenticated;

create policy "Owners read analysis plans" on public.survey_analysis_plans
for select to authenticated using (exists (
  select 1 from public.surveys s where s.id = survey_id and s.owner_id = (select auth.uid())
));

create policy "Owners insert analysis plans" on public.survey_analysis_plans
for insert to authenticated with check (exists (
  select 1 from public.surveys s where s.id = survey_id and s.owner_id = (select auth.uid())
));

create policy "Owners update analysis plans" on public.survey_analysis_plans
for update to authenticated using (exists (
  select 1 from public.surveys s where s.id = survey_id and s.owner_id = (select auth.uid())
)) with check (exists (
  select 1 from public.surveys s where s.id = survey_id and s.owner_id = (select auth.uid())
));

create function public.save_survey_with_analysis_plan(
  p_survey_id uuid, p_title text, p_description text, p_questions jsonb,
  p_expected_updated_at timestamptz, p_basis_question_id uuid, p_target_question_id uuid
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  saved jsonb;
  saved_id uuid;
begin
  saved := public.save_survey_versioned(
    p_survey_id, p_title, p_description, p_questions, p_expected_updated_at
  );
  saved_id := (saved->>'id')::uuid;

  if (p_basis_question_id is not null or p_target_question_id is not null)
    and not exists (
      select 1 from public.questions basis
      join public.questions target on target.survey_id = basis.survey_id
      where basis.survey_id = saved_id and basis.id = p_basis_question_id
        and target.id = p_target_question_id and basis.id <> target.id
        and basis.type in ('single', 'multiple')
    ) then
    raise exception '기본 비교에 사용할 분류 질문과 비교 질문을 다시 선택해 주세요.' using errcode = '22023';
  end if;

  insert into public.survey_analysis_plans (survey_id, basis_question_id, target_question_id)
  values (saved_id, p_basis_question_id, p_target_question_id)
  on conflict (survey_id) do update set
    basis_question_id = excluded.basis_question_id,
    target_question_id = excluded.target_question_id;

  return saved;
end;
$$;

revoke all on function public.save_survey_with_analysis_plan(uuid, text, text, jsonb, timestamptz, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.save_survey_with_analysis_plan(uuid, text, text, jsonb, timestamptz, uuid, uuid)
  to authenticated;

commit;
