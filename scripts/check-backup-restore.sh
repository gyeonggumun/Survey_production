#!/usr/bin/env bash
set -euo pipefail

container=supabase_db_moa-survey-e2e
restore_db=survey_restore_rehearsal
archive=$(mktemp)
trap 'rm -f -- "$archive"' EXIT

docker exec "$container" pg_dump -h /var/run/postgresql -U postgres -d postgres \
  --format=custom --schema=public --schema=auth --schema=extensions \
  --schema=survey_link_internal --schema=supabase_migrations > "$archive"

docker exec "$container" createdb -h /var/run/postgresql -U postgres --template=template0 "$restore_db"
docker exec -i "$container" pg_restore -h /var/run/postgresql -U postgres -d "$restore_db" \
  --clean --if-exists --no-owner --exit-on-error < "$archive"

read_counts() {
  docker exec -i "$container" psql -h /var/run/postgresql -U postgres -d "$1" -XqAt -v ON_ERROR_STOP=1 <<'SQL'
select (select count(*) from auth.users),
       (select count(*) from public.surveys),
       (select count(*) from public.questions),
       (select count(*) from public.responses),
       (select count(*) from public.answers),
       (select count(*) from survey_link_internal.survey_reports),
       (select count(*) from supabase_migrations.schema_migrations);
SQL
}

if [[ "$(read_counts postgres)" != "$(read_counts "$restore_db")" ]]; then
  echo '복원 대상의 회원·설문·응답·신고·마이그레이션 건수가 원본과 다릅니다.' >&2
  exit 1
fi

for check in public_survey_lookup survey_result_summary survey_reports; do
  docker exec -i "$container" psql -h /var/run/postgresql -U postgres -d "$restore_db" -Xq -v ON_ERROR_STOP=1 \
    < "supabase/checks/$check.sql" > /dev/null
done
echo '격리 DB 백업 복원 완료. 회원·설문·응답·신고·이력 건수와 공개 조회 권한 및 집계 검증 통과.'
