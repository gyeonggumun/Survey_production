begin;

create table survey_link_internal.activation_tracking (
  singleton boolean primary key default true check (singleton),
  started_at timestamptz not null default now()
);
insert into survey_link_internal.activation_tracking default values;
create table survey_link_internal.survey_first_publications (
  survey_id uuid primary key references public.surveys(id) on delete cascade,
  published_at timestamptz not null default clock_timestamp()
);
alter table survey_link_internal.activation_tracking enable row level security;
alter table survey_link_internal.survey_first_publications enable row level security;
revoke all on table survey_link_internal.activation_tracking, survey_link_internal.survey_first_publications
  from public, anon, authenticated;

create function survey_link_internal.record_first_survey_publication()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into survey_link_internal.survey_first_publications(survey_id)
  values (new.id) on conflict (survey_id) do nothing;
  return new;
end;
$$;
revoke all on function survey_link_internal.record_first_survey_publication() from public, anon, authenticated;

create trigger record_first_survey_publication
after insert or update of status on public.surveys
for each row when (new.status = 'published')
execute function survey_link_internal.record_first_survey_publication();

create function survey_link_internal.operations_activation(p_days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  tracked_since timestamptz;
  cohort_end timestamptz := now() - interval '168 hours';
  cohort_start timestamptz;
begin
  if not survey_link_internal.operations_access() or (select auth.jwt()->>'aal') is distinct from 'aal2' then
    raise exception '운영 지표 조회 권한이 없습니다.' using errcode = '42501';
  end if;
  if p_days is null or p_days not in (7, 30) then
    raise exception '조회 기간은 7일 또는 30일이어야 합니다.' using errcode = '22023';
  end if;
  select started_at into strict tracked_since from survey_link_internal.activation_tracking;
  cohort_start := greatest(tracked_since, cohort_end - p_days * interval '24 hours');

  return (
    with cohort as (
      select u.id, u.created_at as joined, u.created_at + interval '168 hours' as deadline,
        u.email_confirmed_at as verified
      from auth.users u
      where not u.is_anonymous and u.email is not null
        and u.created_at >= cohort_start and u.created_at <= cohort_end
    ), stages as (
      select c.verified between c.joined and c.deadline as confirmed, activity.*
      from cohort c
      cross join lateral (
        select count(*) > 0 as saved,
          count(*) filter (where p.published_at between s.created_at and c.deadline) > 0 as published,
          coalesce(bool_or(p.published_at between s.created_at and c.deadline and exists (
            select 1 from public.responses r where r.survey_id = s.id and not r.is_spam
              and r.submitted_at between p.published_at and c.deadline
          )), false) as received
        from public.surveys s
        left join survey_link_internal.survey_first_publications p on p.survey_id = s.id
        where s.owner_id = c.id and s.created_at between c.verified and c.deadline
      ) activity
    )
    select jsonb_build_object(
      'tracking_started_at', tracked_since, 'cohort_start', cohort_start, 'cohort_end', cohort_end,
      'joined', count(*), 'confirmed', count(*) filter (where confirmed),
      'saved', count(*) filter (where confirmed and saved),
      'published', count(*) filter (where confirmed and published),
      'received', count(*) filter (where confirmed and received)
    ) from stages
  );
end;
$$;

create function public.operations_activation(p_days integer)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select survey_link_internal.operations_activation(p_days);
$$;
revoke all on function public.operations_activation(integer), survey_link_internal.operations_activation(integer)
  from public, anon, authenticated;
grant execute on function public.operations_activation(integer), survey_link_internal.operations_activation(integer)
  to authenticated;

commit;
