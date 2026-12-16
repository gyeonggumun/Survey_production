begin;
do $test$
declare
  author uuid := gen_random_uuid();
  survey uuid := gen_random_uuid();
  question uuid := gen_random_uuid();
  visit uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  token uuid := gen_random_uuid();
  receipt uuid;
  stats jsonb;
begin
  if has_table_privilege('anon','survey_link_internal.participation','INSERT')
     or has_table_privilege('authenticated','survey_link_internal.participation','SELECT')
     or has_function_privilege('anon','public.get_survey_participation(uuid,timestamptz,timestamptz)','EXECUTE')
     or not has_function_privilege('anon','public.record_survey_visit(uuid,uuid,integer,uuid,uuid)','EXECUTE')
  then raise exception 'unexpected privileges'; end if;
  insert into auth.users(id) values(author);
  perform set_config('request.jwt.claim.sub',author::text,true);
  insert into public.surveys(id,owner_id,title) values(survey,author,'Participation test');
  perform public.save_survey_questions(survey,jsonb_build_array(jsonb_build_object(
    'id',question,'prompt','Details','type','text','required',true,'options','[]'::jsonb)));
  perform public.record_survey_visit(survey,gen_random_uuid(),0,null,null);
  update public.surveys set status='published' where id=survey;
  perform public.record_survey_visit(survey,gen_random_uuid(),1,gen_random_uuid(),null);
  perform public.record_survey_visit(survey,gen_random_uuid(),2,null,token);
  perform public.record_survey_visit(survey,visit,0,null,null);
  perform public.record_survey_visit(survey,visit,1,question,null);
  perform public.record_survey_visit(survey,visit,0,null,null);
  perform public.record_survey_visit(survey,other,0,null,null);
  stats := public.get_survey_participation(survey,null,null);
  if stats is null or not stats @> '{"opened":2,"started":1,"completed":0,"startedIdle":0,"unstartedIdle":0}'
    then raise exception 'opened %',stats; end if;
  update survey_link_internal.participation set opened_at=now()-interval '1 hour',
    active_at=now()-interval '31 minutes' where survey_id=survey;
  stats := public.get_survey_participation(survey,null,null);
  if not stats @> '{"startedIdle":1,"unstartedIdle":1}' or stats->'stops' is distinct from jsonb_build_object(question,1)
    then raise exception 'idle %',stats; end if;
  if public.get_survey_participation(survey,now(),null)->>'opened' <> '0' or
    public.get_survey_participation(survey,null,now()-interval '1 hour')->>'opened' <> '0'
    then raise exception 'period'; end if;
  perform public.record_survey_visit(survey,visit,2,question,null);
  if public.get_survey_participation(survey,null,null)->>'startedIdle' <> '0' then raise exception 'resume'; end if;
  receipt := public.submit_survey_response_once(survey,jsonb_build_array(
    jsonb_build_object('question_id',question,'value','test')),token);
  update public.surveys set status='closed' where id=survey;
  perform public.record_survey_visit(survey,gen_random_uuid(),0,null,null);
  perform public.record_survey_visit(survey,visit,3,null,token);
  perform public.record_survey_visit(survey,other,3,null,token);
  perform public.record_survey_visit(survey,visit,3,null,token);
  stats := public.get_survey_participation(survey,null,null);
  if not stats @> '{"opened":2,"started":1,"completed":1,"startedIdle":0,"unstartedIdle":1,"stops":{}}'
    then raise exception 'completed %',stats; end if;
  update public.responses set is_spam=true where id=receipt;
  if public.get_survey_participation(survey,null,null)->>'opened' <> '1' then raise exception 'spam'; end if;
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  if public.get_survey_participation(survey,null,null) is not null then raise exception 'not owner'; end if;
end;
$test$;
rollback;
