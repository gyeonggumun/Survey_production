begin;

-- 설문마다 임의 방문 키 한 개에 최신 진행 상태만 남긴다.
create table survey_link_internal.participation (
  survey_id uuid not null references public.surveys(id) on delete cascade,
  visit_id uuid not null,
  opened_at timestamptz not null default now(),
  active_at timestamptz not null default now(),
  step integer not null check (step >= 0),
  last_question uuid references public.questions(id) on delete set null,
  response_id uuid unique references public.responses(id) on delete cascade,
  primary key (survey_id, visit_id)
);
create index participation_period on survey_link_internal.participation(survey_id, opened_at);
create index participation_question on survey_link_internal.participation(last_question) where last_question is not null;
alter table survey_link_internal.participation enable row level security;
revoke all on survey_link_internal.participation from public, anon, authenticated;

create function survey_link_internal.record_survey_visit(
  p_survey_id uuid, p_visit_id uuid, p_step integer, p_question_id uuid, p_submission_key uuid
) returns void language plpgsql security definer set search_path = '' as $$
declare
  receipt uuid;
begin
  if p_visit_id is null or p_step is null or p_step < 0 then return; end if;
  if p_submission_key is not null then
    -- 마지막 제출로 자동 마감된 경우에도 접수된 응답으로만 완료를 인정한다.
    select id into receipt from public.responses
      where survey_id = p_survey_id and submission_key = p_submission_key;
    if receipt is null or p_question_id is not null then return; end if;
  else
    if not exists (select 1 from public.surveys s where s.id = p_survey_id
      and s.status = 'published' and s.trashed_at is null)
      or survey_link_internal.is_survey_closed(p_survey_id) then return; end if;
    if (p_step = 0) <> (p_question_id is null) then return; end if;
    if p_question_id is not null and not exists (
      select 1 from public.questions where id = p_question_id and survey_id = p_survey_id
    ) then return; end if;
  end if;

  if receipt is null and not exists (select 1 from survey_link_internal.participation
    where survey_id = p_survey_id and visit_id = p_visit_id) then
    perform pg_advisory_xact_lock(hashtextextended('participation:' || p_survey_id::text, 0));
    if exists (select 1 from survey_link_internal.participation where survey_id = p_survey_id
      and opened_at > clock_timestamp() - interval '1 minute' offset 179 limit 1) then return; end if;
  end if;

  insert into survey_link_internal.participation as v
    (survey_id, visit_id, step, last_question, response_id)
  values (p_survey_id, p_visit_id, p_step, p_question_id, receipt)
  on conflict (survey_id, visit_id) do update
    set active_at = greatest(v.active_at, now()), step = excluded.step,
        last_question = excluded.last_question, response_id = excluded.response_id
    where v.response_id is null and (receipt is not null or excluded.step > v.step);
exception when unique_violation then
  -- 같은 제출 재시도는 다른 방문으로 중복 집계하지 않는다.
  return;
end;
$$;

create function public.record_survey_visit(
  p_survey_id uuid, p_visit_id uuid, p_step integer, p_question_id uuid, p_submission_key uuid
) returns void language sql security invoker set search_path = '' as $$
  select survey_link_internal.record_survey_visit(p_survey_id,p_visit_id,p_step,p_question_id,p_submission_key);
$$;

create function survey_link_internal.get_survey_participation(
  p_survey_id uuid, p_from timestamptz, p_before timestamptz
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.surveys where id = p_survey_id and owner_id = auth.uid())
    then return null; end if;
  return (
    with visits as (
      select v.response_id is not null as done, v.step > 0 or v.response_id is not null as started,
        v.response_id is null and v.active_at <= now() - interval '30 minutes' as idle,
        v.last_question
      from survey_link_internal.participation v
      left join public.responses r on r.id = v.response_id
      where v.survey_id = p_survey_id and r.is_spam is not true
        and (p_from is null or v.opened_at >= p_from)
        and (p_before is null or v.opened_at < p_before)
    ), stops as (
      select last_question, count(*) as n from visits
      where idle and started and last_question is not null group by last_question
    )
    select jsonb_build_object(
      'opened', count(*), 'started', count(*) filter (where started),
      'completed', count(*) filter (where done),
      'unstartedIdle', count(*) filter (where idle and not started),
      'startedIdle', count(*) filter (where idle and started),
      'stops', coalesce((select jsonb_object_agg(last_question,n) from stops), '{}'::jsonb)
    ) from visits
  );
end;
$$;

create function public.get_survey_participation(p_survey_id uuid, p_from timestamptz, p_before timestamptz)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select survey_link_internal.get_survey_participation(p_survey_id,p_from,p_before);
$$;

revoke all on function public.record_survey_visit(uuid,uuid,integer,uuid,uuid),
  survey_link_internal.record_survey_visit(uuid,uuid,integer,uuid,uuid),
  public.get_survey_participation(uuid,timestamptz,timestamptz),
  survey_link_internal.get_survey_participation(uuid,timestamptz,timestamptz) from public, anon, authenticated;
grant execute on function public.record_survey_visit(uuid,uuid,integer,uuid,uuid),
  survey_link_internal.record_survey_visit(uuid,uuid,integer,uuid,uuid) to anon, authenticated;
grant execute on function public.get_survey_participation(uuid,timestamptz,timestamptz),
  survey_link_internal.get_survey_participation(uuid,timestamptz,timestamptz) to authenticated;

commit;
