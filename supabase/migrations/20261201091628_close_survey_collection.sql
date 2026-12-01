begin;

alter table public.surveys drop constraint surveys_status_check;
alter table public.surveys add constraint surveys_status_check
  check (status in ('draft', 'published', 'closed'));

-- 기존 조회 정책은 그대로 유지하고 공유 링크에는 마감 여부만 공개합니다.
create schema if not exists survey_link_internal;
create function survey_link_internal.is_survey_closed(p_survey_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists(select 1 from public.surveys where id = p_survey_id and status = 'closed');
$$;
revoke all on function survey_link_internal.is_survey_closed(uuid) from public;
grant usage on schema survey_link_internal to anon, authenticated;
grant execute on function survey_link_internal.is_survey_closed(uuid) to anon, authenticated;

create function public.is_survey_closed(p_survey_id uuid)
returns boolean language sql stable security invoker set search_path = ''
as $$ select survey_link_internal.is_survey_closed(p_survey_id); $$;
revoke all on function public.is_survey_closed(uuid) from public;
grant execute on function public.is_survey_closed(uuid) to anon, authenticated;

commit;
