begin;

create table survey_link_internal.survey_reports (
  id uuid primary key default gen_random_uuid(),
  survey_id uuid not null references public.surveys(id) on delete cascade,
  reason text not null check (reason in ('phishing', 'personal_data', 'spam', 'other')),
  reported_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by text,
  decision text check (decision in ('dismissed', 'suspended')),
  restored_at timestamptz,
  restored_by text,
  check ((decision is null and reviewed_at is null and reviewed_by is null) or
         (decision is not null and reviewed_at is not null and nullif(btrim(reviewed_by), '') is not null)),
  check ((restored_at is null and restored_by is null) or
         (decision is not distinct from 'suspended' and restored_at >= reviewed_at
          and restored_at is not null and nullif(btrim(restored_by), '') is not null))
);

alter table survey_link_internal.survey_reports enable row level security;
revoke all on table survey_link_internal.survey_reports from public, anon, authenticated;
create unique index survey_reports_open_reason_idx on survey_link_internal.survey_reports (survey_id, reason)
  where decision is null;
create index survey_reports_active_suspensions_idx on survey_link_internal.survey_reports (survey_id)
  where decision = 'suspended' and restored_at is null;

create function survey_link_internal.review_survey_report(p_report_id uuid, p_action text, p_operator text)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if nullif(btrim(p_operator), '') is null or p_action is null
    or p_action not in ('dismissed', 'suspended', 'restore') then
    raise exception '처리 유형과 운영자 이름을 확인해 주세요.' using errcode = '22023';
  end if;

  perform 1 from public.surveys s join survey_link_internal.survey_reports r on r.survey_id = s.id
    where r.id = p_report_id for update of s;

  if p_action = 'restore' then
    update survey_link_internal.survey_reports
    set restored_at = clock_timestamp(), restored_by = btrim(p_operator)
    where id = p_report_id and decision = 'suspended' and restored_at is null;
  else
    update survey_link_internal.survey_reports
    set decision = p_action, reviewed_at = clock_timestamp(), reviewed_by = btrim(p_operator)
    where id = p_report_id and decision is null;
  end if;
  return found;
end;
$$;
revoke all on function survey_link_internal.review_survey_report(uuid, text, text)
  from public, anon, authenticated;

create function survey_link_internal.report_public_survey(p_survey_id uuid, p_reason text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_reason is null or p_reason not in ('phishing', 'personal_data', 'spam', 'other')
    or not exists (
      select 1 from public.surveys where id = p_survey_id and trashed_at is null and status in ('published', 'closed')
    ) then
    raise exception '이 설문은 신고할 수 없어요.' using errcode = '22023';
  end if;
  insert into survey_link_internal.survey_reports (survey_id, reason) values (p_survey_id, p_reason)
    on conflict (survey_id, reason) where decision is null do nothing;
  return true;
end;
$$;

create function public.report_public_survey(p_survey_id uuid, p_reason text)
returns boolean language sql security invoker set search_path = '' as $$
  select survey_link_internal.report_public_survey(p_survey_id, p_reason);
$$;

revoke all on function public.report_public_survey(uuid, text), survey_link_internal.report_public_survey(uuid, text)
  from public, anon, authenticated;
grant execute on function public.report_public_survey(uuid, text), survey_link_internal.report_public_survey(uuid, text)
  to anon, authenticated;

create or replace function survey_link_internal.is_survey_closed(p_survey_id uuid)
returns boolean language sql security definer set search_path = '' as $$
  select exists (
    select 1 from public.surveys s
    where s.id = p_survey_id and (
      s.status = 'closed' or (s.status = 'published' and (
        exists (select 1 from survey_link_internal.survey_reports r
          where r.survey_id = s.id and r.decision = 'suspended' and r.restored_at is null)
        or s.closes_at <= clock_timestamp()
        or case when s.max_responses is null then false else exists (
          select 1 from public.responses r where r.survey_id = s.id
          offset (s.max_responses - 1) limit 1
        ) end
      ))
    )
  );
$$;

commit;
