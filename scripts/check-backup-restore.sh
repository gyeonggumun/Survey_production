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
# 템플릿이 만든 빈 public 스키마를 제거해 백업의 CREATE SCHEMA가 적용되도록 합니다.
docker exec "$container" psql -h /var/run/postgresql -U postgres -d "$restore_db" -Xq -v ON_ERROR_STOP=1 \
  -c 'drop schema public'
# 격리 컨테이너의 관리자 역할로 Auth를 포함한 원래 소유자와 접근 권한을 복원합니다.
docker exec -i "$container" pg_restore -h /var/run/postgresql -U supabase_admin -d "$restore_db" \
  --exit-on-error < "$archive"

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

original_counts=$(read_counts postgres)
restored_counts=$(read_counts "$restore_db")
if [[ "$original_counts" != "$restored_counts" ]]; then
  echo '복원 대상의 회원·설문·응답·신고·마이그레이션 건수가 원본과 다릅니다.' >&2
  exit 1
fi

for check in public_survey_lookup survey_result_summary survey_reports; do
  docker exec -i "$container" psql -h /var/run/postgresql -U postgres -d "$restore_db" -Xq -v ON_ERROR_STOP=1 \
    < "supabase/checks/$check.sql" > /dev/null
done
echo '격리 DB 백업 복원 완료. 회원·설문·응답·신고·이력 건수와 공개 조회 권한 및 집계 검증 통과.'
