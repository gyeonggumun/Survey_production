begin;

create or replace function survey_link_internal.operations_report_queue(p_view text, p_before timestamptz, p_before_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  oldest_first boolean := p_view = 'pending_oldest';
begin
  if not survey_link_internal.operations_access() or (select auth.jwt()->>'aal') is distinct from 'aal2' then
    raise exception '신고 목록을 조회할 권한이 없습니다.' using errcode = '42501';
  end if;
  if p_view is null or p_view not in ('pending', 'pending_oldest', 'suspended', 'resolved')
    or (p_before is null) <> (p_before_id is null) then
    raise exception '신고 목록 조회 조건을 확인해 주세요.' using errcode = '22023';
  end if;

  return (
    select coalesce(jsonb_agg(to_jsonb(page) order by
      case when oldest_first then page.reported_at end asc, case when oldest_first then page.id end asc,
      page.reported_at desc, page.id desc), '[]'::jsonb)
    from (
      select r.id, r.survey_id, s.title, r.reason, r.reported_at, r.decision, r.reviewed_at, r.restored_at,
        (s.trashed_at is null and s.status = 'published'
          and not survey_link_internal.is_survey_closed(s.id)) as can_open
      from survey_link_internal.survey_reports r
      join public.surveys s on s.id = r.survey_id
      where case p_view
        when 'pending' then r.decision is null
        when 'pending_oldest' then r.decision is null
        when 'suspended' then r.decision = 'suspended' and r.restored_at is null
        else r.decision = 'dismissed' or r.restored_at is not null
      end
        and (p_before is null or case when oldest_first
          then (r.reported_at, r.id) > (p_before, p_before_id)
          else (r.reported_at, r.id) < (p_before, p_before_id) end)
      order by case when oldest_first then r.reported_at end asc, case when oldest_first then r.id end asc,
        r.reported_at desc, r.id desc
      limit 21
    ) page
  );
end;
$$;

commit;
