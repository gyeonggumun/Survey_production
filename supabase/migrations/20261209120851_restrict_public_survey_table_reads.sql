begin;

revoke select on table public.surveys, public.questions from public, anon;

alter policy "Owners and published surveys can be read" on public.surveys
  to authenticated using (trashed_at is null and owner_id = (select auth.uid()));

alter policy "Owners and published survey questions can be read" on public.questions
  to authenticated using (exists (
    select 1 from public.surveys s
    where s.id = questions.survey_id and s.owner_id = (select auth.uid())
  ));

commit;
