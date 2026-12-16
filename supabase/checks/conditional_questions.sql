begin;
do $$
declare
  owner_key uuid := gen_random_uuid();
  survey_key uuid := gen_random_uuid();
  first_id uuid := gen_random_uuid();
  next_id uuid := gen_random_uuid();
  rule jsonb := jsonb_build_object('question_id',first_id,'option','yes');
  items jsonb;
  answers_input jsonb;
  receipt uuid;
begin
  insert into auth.users(id) values(owner_key);
  perform set_config('request.jwt.claim.sub',owner_key::text,true);
  insert into public.surveys(id,owner_id,title) values(survey_key,owner_key,'Branch test');
  items := jsonb_build_array(
    jsonb_build_object('id',first_id,'prompt','Choose','type','multiple','required',true,'options',jsonb_build_array('yes','no')),
    jsonb_build_object('id',next_id,'prompt','Details','type','text','required',true,'options','[]'::jsonb,'display_if',rule));
  perform public.save_survey_questions(survey_key,items);
  update public.surveys set status='published' where id=survey_key;
  set constraints all immediate;
  set constraints all deferred;
  if public.get_public_survey(survey_key)#>'{questions,1,display_if}' is distinct from rule then
    raise exception 'condition missing';
  end if;
  begin
    perform public.save_survey_questions(survey_key,jsonb_build_array(items->1,items->0));
    set constraints all immediate;
    raise exception 'forward reference accepted';
  exception when sqlstate '22023' then null;
  end;
  answers_input := jsonb_build_array(jsonb_build_object('question_id',first_id,'value',jsonb_build_array('no')),
    jsonb_build_object('question_id',next_id,'value',''));
  receipt := public.submit_survey_response_once(survey_key,answers_input,gen_random_uuid());
  if (select count(*) from public.answers where response_id=receipt) <> 1 then raise exception 'hidden answer stored'; end if;
  begin
    perform public.submit_survey_response(survey_key,jsonb_set(answers_input,'{1,value}','"stale"'));
    raise exception 'hidden answer accepted';
  exception when sqlstate '22023' then null;
  end;
  answers_input := jsonb_set(answers_input,'{0,value}','["yes","no"]');
  begin
    perform public.submit_survey_response(survey_key,answers_input);
    raise exception 'missing required answer accepted';
  exception when sqlstate '22023' then null;
  end;
  receipt := public.submit_survey_response(survey_key,jsonb_set(answers_input,'{1,value}','"details"'));
  if (select count(*) from public.answers where response_id=receipt) <> 2 then raise exception 'visible answer missing'; end if;
  begin
    update public.questions set display_if=null where id=next_id;
    set constraints all immediate;
    raise exception 'condition changed after submission';
  exception when sqlstate '23514' then null;
  end;
end;
$$;
set constraints all immediate;
rollback;
