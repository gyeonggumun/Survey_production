begin;

create index responses_results_cursor_idx on public.responses (survey_id, submitted_at desc, id desc)
  where not is_spam;

-- 집계와 CSV 조회에 같은 날짜 경계와 스팸 제외 조건을 적용합니다.
create function survey_link_internal.result_responses(p_survey_id uuid, p_from timestamptz, p_before timestamptz)
returns table (id uuid, submitted_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select r.id, r.submitted_at
  from public.responses r
  where r.survey_id = p_survey_id and not r.is_spam
    and r.submitted_at >= coalesce(p_from, '-infinity'::timestamptz)
    and r.submitted_at < coalesce(p_before, 'infinity'::timestamptz);
$$;

create function survey_link_internal.result_answer_present(answer jsonb)
returns boolean language sql immutable security invoker set search_path = ''
as $$
  select case jsonb_typeof(answer)
    when 'string' then btrim(answer #>> '{}', U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF') <> ''
    when 'array' then jsonb_array_length(answer) > 0
    when 'null' then false
    else answer is not null
  end;
$$;

create function survey_link_internal.result_groups(answer jsonb, options jsonb)
returns table (label text)
language sql immutable security invoker set search_path = ''
as $$
  select distinct opt.value
  from jsonb_array_elements_text(options) opt(value)
  where answer = to_jsonb(opt.value) or (jsonb_typeof(answer) = 'array' and answer ? opt.value);
$$;

create function public.get_survey_result_summary(
  p_survey_id uuid, p_from timestamptz, p_before timestamptz, p_timezone text
)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  with eligible as materialized (
    select * from survey_link_internal.result_responses(p_survey_id, p_from, p_before)
  ), filled as materialized (
    select a.question_id, a.value from eligible r join public.answers a on a.response_id = r.id
    where survey_link_internal.result_answer_present(a.value)
  ), totals as (
    select question_id, count(*) as total from filled group by question_id
  ), option_counts as (
    select a.question_id, opt.value #>> '{}' as label, count(*) as total
    from filled a join public.questions q on q.id = a.question_id and q.type in ('single','multiple')
    cross join lateral jsonb_array_elements(
      case jsonb_typeof(a.value) when 'array' then a.value else jsonb_build_array(a.value) end
    ) opt(value)
    where jsonb_typeof(opt.value) = 'string'
    group by a.question_id, opt.value
  ), questions as (
    select t.question_id, jsonb_build_object(
      'total', t.total, 'counts', coalesce((
        select jsonb_object_agg(o.label, o.total) from option_counts o where o.question_id = t.question_id
      ), '{}'::jsonb)
    ) as stats from totals t
  ), days as (
    select (r.submitted_at at time zone p_timezone)::date as day, count(*) as total
    from eligible r group by 1
  ), recent as (
    select * from eligible order by submitted_at desc, id desc limit 10
  )
  select jsonb_build_object(
    'count', (select count(*) from eligible),
    'allCount', case when p_from is null and p_before is null then (select count(*) from eligible)
      else (select count(*) from public.responses where survey_id = p_survey_id and not is_spam) end,
    'days', coalesce((select jsonb_object_agg(day, total) from days), '{}'::jsonb),
    'recent', coalesce((select jsonb_agg(recent order by submitted_at desc, id desc) from recent), '[]'::jsonb),
    'questions', coalesce((select jsonb_object_agg(question_id, stats) from questions), '{}'::jsonb)
  )
  where exists (select 1 from public.surveys s where s.id = p_survey_id and s.owner_id = (select auth.uid()));
$$;

create function public.get_survey_group_summary(
  p_survey_id uuid, p_from timestamptz, p_before timestamptz, p_basis_id uuid, p_target_id uuid
)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  with selected_questions as (
    select basis.options
    from public.questions basis
    join public.questions target on target.survey_id = basis.survey_id and target.id = p_target_id
    where basis.survey_id = p_survey_id and basis.id = p_basis_id
      and basis.type in ('single','multiple') and basis.id <> target.id
  ), members as materialized (
    select g.label, a.value
    from survey_link_internal.result_responses(p_survey_id, p_from, p_before) r
    cross join selected_questions q
    left join public.answers b on b.response_id = r.id and b.question_id = p_basis_id
    left join public.answers a on a.response_id = r.id and a.question_id = p_target_id
    left join lateral survey_link_internal.result_groups(b.value, q.options) g on true
  ), totals as (
    select label, count(*) as size, count(*) filter (where survey_link_internal.result_answer_present(value)) as total
    from members group by label
  ), option_counts as (
    select m.label, opt.value #>> '{}' as option_label, count(*) as total
    from members m
    cross join lateral jsonb_array_elements(
      case jsonb_typeof(m.value) when 'array' then m.value else jsonb_build_array(m.value) end
    ) opt(value)
    join public.questions target on target.id = p_target_id and target.type in ('single','multiple')
    where jsonb_typeof(opt.value) = 'string' and survey_link_internal.result_answer_present(m.value)
    group by m.label, opt.value
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'label', t.label, 'size', t.size, 'total', t.total, 'counts', coalesce((
      select jsonb_object_agg(o.option_label, o.total) from option_counts o where o.label is not distinct from t.label
    ), '{}'::jsonb)
  )), '[]'::jsonb) from totals t
  where exists (select 1 from public.surveys s where s.id = p_survey_id and s.owner_id = (select auth.uid()));
$$;

create function public.get_survey_text_answers(
  p_survey_id uuid, p_from timestamptz, p_before timestamptz,
  p_question_id uuid, p_basis_id uuid, p_group text, p_offset integer default 0
)
returns table (id uuid, value jsonb, submitted_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select r.id, a.value, r.submitted_at
  from public.responses r
  join public.answers a on a.response_id = r.id and a.question_id = p_question_id
  join public.questions q on q.id = a.question_id and q.survey_id = p_survey_id and q.type = 'text'
  where r.survey_id = p_survey_id and not r.is_spam
    and r.submitted_at >= coalesce(p_from, '-infinity'::timestamptz)
    and r.submitted_at < coalesce(p_before, 'infinity'::timestamptz)
    and exists (select 1 from public.surveys s where s.id = p_survey_id and s.owner_id = (select auth.uid()))
    and survey_link_internal.result_answer_present(a.value)
    and (p_basis_id is null or exists (
      select 1 from public.questions basis
      left join public.answers b on b.response_id = r.id and b.question_id = basis.id
      where basis.id = p_basis_id and basis.survey_id = p_survey_id and basis.type in ('single','multiple')
        and case when p_group is null then
          not exists (select 1 from survey_link_internal.result_groups(b.value, basis.options))
        else exists (select 1 from survey_link_internal.result_groups(b.value, basis.options) g where g.label = p_group) end
    ))
  order by r.submitted_at desc, r.id desc
  offset greatest(p_offset, 0) limit 20;
$$;

create function public.get_survey_export_rows(
  p_survey_id uuid, p_from timestamptz, p_before timestamptz,
  p_after_time timestamptz, p_after_id uuid, p_question_ids uuid[]
)
returns table (id uuid, submitted_at timestamptz, answers jsonb)
language sql stable security invoker set search_path = ''
as $$
  with page as materialized (
    select r.id, r.submitted_at
    from public.responses r
    where r.survey_id = p_survey_id and not r.is_spam
      and r.submitted_at >= coalesce(p_from, '-infinity'::timestamptz)
      and r.submitted_at < coalesce(p_before, 'infinity'::timestamptz)
      and exists (select 1 from public.surveys s where s.id = p_survey_id and s.owner_id = (select auth.uid()))
      and (p_after_time is null or (r.submitted_at, r.id) < (p_after_time, p_after_id))
    order by r.submitted_at desc, r.id desc
    limit 50
  )
  select p.id, p.submitted_at, coalesce((
    select jsonb_agg(jsonb_build_object('response_id', a.response_id, 'question_id', a.question_id, 'value', a.value))
    from public.answers a
    where a.response_id = p.id and (p_question_ids is null or a.question_id = any(p_question_ids))
  ), '[]'::jsonb)
  from page p order by p.submitted_at desc, p.id desc;
$$;

revoke all on function survey_link_internal.result_responses(uuid, timestamptz, timestamptz),
  survey_link_internal.result_answer_present(jsonb), survey_link_internal.result_groups(jsonb, jsonb),
  public.get_survey_result_summary(uuid, timestamptz, timestamptz, text),
  public.get_survey_group_summary(uuid, timestamptz, timestamptz, uuid, uuid),
  public.get_survey_text_answers(uuid, timestamptz, timestamptz, uuid, uuid, text, integer),
  public.get_survey_export_rows(uuid, timestamptz, timestamptz, timestamptz, uuid, uuid[])
  from public, anon, authenticated;
grant execute on function survey_link_internal.result_responses(uuid, timestamptz, timestamptz),
  survey_link_internal.result_answer_present(jsonb), survey_link_internal.result_groups(jsonb, jsonb),
  public.get_survey_result_summary(uuid, timestamptz, timestamptz, text),
  public.get_survey_group_summary(uuid, timestamptz, timestamptz, uuid, uuid),
  public.get_survey_text_answers(uuid, timestamptz, timestamptz, uuid, uuid, text, integer),
  public.get_survey_export_rows(uuid, timestamptz, timestamptz, timestamptz, uuid, uuid[])
  to authenticated;

commit;
