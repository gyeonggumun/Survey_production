begin;

create table survey_link_internal.operations_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table survey_link_internal.operations_admins enable row level security;
revoke all on table survey_link_internal.operations_admins from public, anon, authenticated;

create function survey_link_internal.operations_access()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from survey_link_internal.operations_admins
    where user_id = (select auth.uid())
  );
$$;

create function survey_link_internal.operations_metrics(p_days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  first_day date;
  today date := (now() at time zone 'Asia/Seoul')::date;
  since timestamptz;
begin
  if not survey_link_internal.operations_access() or (select auth.jwt()->>'aal') is distinct from 'aal2' then
    raise exception '운영 지표 조회 권한이 없습니다.' using errcode = '42501';
  end if;
  if p_days is null or p_days not in (7, 30) then
    raise exception '조회 기간은 7일 또는 30일이어야 합니다.' using errcode = '22023';
  end if;

  first_day := today - (p_days - 1);
  since := first_day::timestamp at time zone 'Asia/Seoul';
  return (
    with new_surveys as (
      select id, owner_id, (created_at at time zone 'Asia/Seoul')::date as day
      from public.surveys where created_at >= since and created_at <= now()
    ), received as (
      select survey_id, is_spam, (submitted_at at time zone 'Asia/Seoul')::date as day
      from public.responses where submitted_at >= since and submitted_at <= now()
    ), daily_surveys as (
      select day, count(*) as total from new_surveys group by day
    ), daily_responses as (
      select day, count(*) filter (where not is_spam) as total from received group by day
    )
    select jsonb_build_object(
      'first_day', first_day,
      'today', today,
      'calculated_at', now(),
      'new_creators', (select count(distinct owner_id) from new_surveys),
      'new_surveys', (select count(*) from new_surveys),
      'confirmed_signups', (select count(*) from auth.users
        where created_at >= since and created_at <= now() and email_confirmed_at is not null and not is_anonymous),
      'surveys_with_responses', (select count(distinct survey_id) from received where not is_spam),
      'valid_responses', (select count(*) from received where not is_spam),
      'spam_responses', (select count(*) from received where is_spam),
      'pending_reports', (select count(*) from survey_link_internal.survey_reports where decision is null),
      'daily', (
        select jsonb_agg(jsonb_build_object('day', first_day + dates.n,
          'surveys', coalesce(s.total, 0), 'responses', coalesce(r.total, 0)) order by dates.n)
        from generate_series(0, p_days - 1) dates(n)
        left join daily_surveys s on s.day = first_day + dates.n
        left join daily_responses r on r.day = first_day + dates.n
      )
    )
  );
end;
$$;

create function public.operations_access()
returns boolean language sql stable security invoker set search_path = '' as $$
  select survey_link_internal.operations_access();
$$;

create function public.operations_metrics(p_days integer)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select survey_link_internal.operations_metrics(p_days);
$$;

revoke all on function public.operations_access(), public.operations_metrics(integer),
  survey_link_internal.operations_access(), survey_link_internal.operations_metrics(integer)
  from public, anon, authenticated;
grant execute on function public.operations_access(), public.operations_metrics(integer),
  survey_link_internal.operations_access(), survey_link_internal.operations_metrics(integer)
  to authenticated;

commit;
