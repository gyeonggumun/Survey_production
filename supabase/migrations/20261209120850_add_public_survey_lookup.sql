begin;

create function survey_link_internal.get_public_survey(p_survey_id uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select case
    when survey_link_internal.is_survey_closed(s.id) then jsonb_build_object('state', 'closed')
    else jsonb_build_object(
      'state', 'open',
      'title', s.title,
      'description', s.description,
      'questions', coalesce((
        select jsonb_agg(jsonb_build_object('id', q.id, 'prompt', q.prompt,
          'type', q.type, 'required', q.required, 'options', q.options)
          order by q.position, q.id)
        from public.questions q where q.survey_id = s.id
      ), '[]'::jsonb)
    )
  end
  from public.surveys s
  where s.id = p_survey_id and s.trashed_at is null and s.status in ('published', 'closed');
$$;

create function public.get_public_survey(p_survey_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select survey_link_internal.get_public_survey(p_survey_id);
$$;

revoke all on function public.get_public_survey(uuid), survey_link_internal.get_public_survey(uuid)
  from public, anon, authenticated;
grant execute on function public.get_public_survey(uuid), survey_link_internal.get_public_survey(uuid)
  to anon, authenticated;

commit;
