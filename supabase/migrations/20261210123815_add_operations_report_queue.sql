begin;

create function survey_link_internal.operations_report_queue(p_view text, p_before timestamptz, p_before_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not survey_link_internal.operations_access() or (select auth.jwt()->>'aal') is distinct from 'aal2' then
    raise exception '신고 목록을 조회할 권한이 없습니다.' using errcode = '42501';
  end if;
  if p_view is null or p_view not in ('pending', 'suspended', 'resolved')
    or (p_before is null) <> (p_before_id is null) then
    raise exception '신고 목록 조회 조건을 확인해 주세요.' using errcode = '22023';
  end if;

  return (
    select coalesce(jsonb_agg(to_jsonb(page) order by page.reported_at desc, page.id desc), '[]'::jsonb)
    from (
      select r.id, r.survey_id, s.title, r.reason, r.reported_at, r.decision, r.reviewed_at, r.restored_at,
        (s.trashed_at is null and s.status = 'published'
          and not survey_link_internal.is_survey_closed(s.id)) as can_open
      from survey_link_internal.survey_reports r
      join public.surveys s on s.id = r.survey_id
      where case p_view
        when 'pending' then r.decision is null
        when 'suspended' then r.decision = 'suspended' and r.restored_at is null
        else r.decision = 'dismissed' or r.restored_at is not null
      end
        and (p_before is null or (r.reported_at, r.id) < (p_before, p_before_id))
      order by r.reported_at desc, r.id desc
      limit 21
    ) page
  );
end;
$$;

create function survey_link_internal.operations_review_report(p_report_id uuid, p_action text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not survey_link_internal.operations_access() or (select auth.jwt()->>'aal') is distinct from 'aal2' then
    raise exception '신고를 처리할 권한이 없습니다.' using errcode = '42501';
  end if;
  return survey_link_internal.review_survey_report(p_report_id, p_action, (select auth.uid())::text);
end;
$$;

create function public.operations_report_queue(p_view text, p_before timestamptz, p_before_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select survey_link_internal.operations_report_queue(p_view, p_before, p_before_id);
$$;

create function public.operations_review_report(p_report_id uuid, p_action text)
returns boolean language sql security invoker set search_path = '' as $$
  select survey_link_internal.operations_review_report(p_report_id, p_action);
$$;

revoke all on function public.operations_report_queue(text, timestamptz, uuid), public.operations_review_report(uuid, text),
  survey_link_internal.operations_report_queue(text, timestamptz, uuid), survey_link_internal.operations_review_report(uuid, text)
  from public, anon, authenticated;
grant execute on function public.operations_report_queue(text, timestamptz, uuid), public.operations_review_report(uuid, text),
  survey_link_internal.operations_report_queue(text, timestamptz, uuid), survey_link_internal.operations_review_report(uuid, text)
  to authenticated;

commit;
