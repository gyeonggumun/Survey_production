# 운영 점검 및 복구 절차

## 현재 상태와 범위

- 앱: `https://survey-production.vercel.app` / Vercel 프로젝트 `survey-production` / GitHub `main` 푸시로 자동 배포.
- DB: Supabase 프로젝트 `blhxyoloslthrdpiwfks` (`survey-maker`). 데이터베이스 변경은 `supabase/migrations/`를 기준으로 **별도 적용**하며 Vercel 배포만으로 반영되지 않습니다.
- Supabase Free 플랜의 프로젝트 백업은 자동 복구 수단으로 간주하지 않습니다. 백업 상태를 대시보드에서 확인하고, 공개 운영 중에는 변경 전·정기 백업과 복원 연습이 필요합니다.
- 이 저장소에는 DB 비밀번호, 서비스 역할 키, 사용자 데이터, 백업 파일을 넣지 않습니다.

### 2026-10-30 연결 점검

- 저장소의 배포 브랜치는 `main`입니다.
- 기존 프로젝트 주소 `blhxyoloslthrdpiwfks.supabase.co`가 DNS에서 조회되지 않았습니다. 대시보드에서 프로젝트의 일시 중지를 확인하고 재개했습니다. 이후 대시보드 상태 `Healthy`, 운영 사이트의 공개 설문 읽기와 비로그인 응답 제출 성공을 확인했습니다. 점검용 설문과 새 응답은 유지했습니다.
- Vercel 대시보드에서 `survey-production`의 기존 프로덕션 배포가 `Ready`이고, Production/Preview에 `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`가 있는 것을 확인했습니다. 배포된 JavaScript의 Supabase URL도 위 프로젝트 ref와 일치합니다. Vercel 연결 앱의 팀 API 권한은 별도로 403을 반환하므로, API 점검은 팀 접근 승인이 반영된 뒤 다시 확인해야 합니다.
- 로컬에는 Git에서 제외되는 `.env`에 프로젝트 URL과 publishable key를 설정했고, 개발 서버에서 같은 공개 설문이 로드되는 것을 확인했습니다. 이 파일의 실제 값은 저장소에 커밋하지 않습니다.
- 모아 설문 SVG 로고를 로그인·대시보드·설문 화면과 파비콘에 적용했습니다. React Router 7 보안 수정 버전과 개발 도구 패치 적용 후 `npm run build`(단위 테스트 11개 포함), `npm audit --audit-level=moderate`, 로컬 공개 설문 경로가 모두 통과했습니다.
- 복구 순서: Supabase 대시보드에서 **동일한 ref**의 프로젝트 상태를 확인하고 중지 상태라면 재개합니다. 다른 프로젝트로 이전했다면 데이터·마이그레이션을 검증한 후 Vercel의 `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`를 새 프로젝트 값으로 갱신하고 재배포합니다. 이어서 `node scripts/check-production.mjs`와 로그인→설문 작성→비로그인 응답→결과 확인을 실행합니다. 기존 데이터의 삭제·초기화는 복구 절차에 포함하지 않습니다.

## DB 변경 전 백업

1. Supabase 대시보드의 해당 프로젝트 ref를 확인합니다. 데이터베이스 접속 정보를 **로컬 환경 변수** `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE`, `PGPASSWORD`에 설정합니다. `pg_dump`와 `pg_restore`가 설치돼 있어야 합니다. 연결은 데이터베이스 직접 연결 또는 세션 풀러를 사용하고 트랜잭션 풀러는 피합니다.
2. 저장소 **밖**의 접근 제한된 암호화 저장소를 선택하고 `./scripts/backup-database.ps1 -OutputDirectory C:\secure-backups\survey-production`을 실행합니다. 이 스크립트는 앱에 필요한 `public`, `auth` 스키마를 custom-format으로 내보내고 아카이브 목록 및 SHA256을 확인합니다. 백업 파일 자체에는 사용자 이메일·응답이 들어갈 수 있습니다.
3. 백업 파일·해시·생성 시각·프로젝트 ref를 별도 안전한 운영 기록에 남깁니다. 복구 연습을 하지 않은 백업은 복구 가능하다고 주장하지 않습니다. Storage 파일을 쓰게 되면 별도 오브젝트 백업 절차도 추가합니다.

## 배포·마이그레이션 순서

1. PR에서 `npm run build`와 관련 테스트 결과를 확인합니다. 새 DB migration은 대상 프로젝트와 SQL, 데이터 영향, 백업을 먼저 점검합니다.
2. `supabase db push --dry-run`으로 적용 목록을 확인한 다음, 필요할 때 실제 마이그레이션을 적용합니다. 앱과 DB가 함께 바뀌면 구버전·신버전 앱 모두에서 작동하는 순서로 나누어 배포합니다.
3. `main` 푸시 후 Vercel 배포가 `Ready`인지 확인합니다. 운영 배포 성공 이벤트가 오면 GitHub Actions의 **설문 발행부터 응답 분석까지** 작업이 실행됩니다. Vercel 접속을 확인하고, 배포한 커밋의 빌드를 격리된 Supabase에서 로그인 → 설문 생성·발행 → 비로그인 응답 → 작성자 결과 확인까지 검사합니다.

이 브라우저 검증은 PR과 수동 실행에서도 사용할 수 있습니다. 로컬에서 실행하려면 Docker에서 `supabase start`를 실행하고 `npx playwright install chromium`으로 브라우저를 설치합니다. `VITE_SUPABASE_URL=http://127.0.0.1:55321`과 로컬 Supabase의 공개 키를 `VITE_SUPABASE_ANON_KEY`로 지정한 뒤 `npm run test:e2e`를 실행합니다. 테스트 계정과 응답은 로컬 DB에 생성되고 인증 메일은 로컬 Mailpit `http://127.0.0.1:55324`에 수신됩니다.

## 운영 가입 확인과 비밀번호 재설정

1. Supabase의 이메일 가입과 이메일 확인을 켠 상태에서, 확인된 발신 주소를 사용하는 메일 발송 서비스의 SMTP 호스트·포트·사용자·비밀번호를 **Auth → Emails → SMTP Settings**에 입력합니다. SMTP 자격 증명은 Supabase에만 보관합니다. 기본 SMTP는 Supabase 팀 외부 주소에 운영 인증 메일을 보낼 수 없습니다.
2. **URL Configuration**에서 Site URL이 `https://survey-production.vercel.app`이고 재설정 주소 `https://survey-production.vercel.app/reset-password`가 허용되었는지 확인합니다. 발송 서비스의 클릭 추적은 인증 링크에 적용하지 않습니다. 메일 발송 한도와 반송 로그는 공급자와 Supabase 양쪽에서 확인합니다.
3. 팀에 등록되지 않은 운영 점검용 주소로 회원가입합니다. 메일을 받은 뒤 확인 링크를 열고 로그인합니다. 비밀번호 재설정 메일을 요청해 새 브라우저에서 링크를 열고, 새 비밀번호 설정 및 다시 로그인까지 확인합니다. 결과는 수신 여부와 성공 시각만 남기고 링크와 토큰은 기록하지 않습니다.

공개 설문 조회 권한 전환은 `20261209120850_add_public_survey_lookup.sql` → 공개 화면 배포 및 기존 링크 확인 → `20261209120851_restrict_public_survey_table_reads.sql` 순서로 진행합니다. 마지막 단계 이후 공개 링크는 `get_public_survey`를 사용합니다. 같은 DB에서 공개 테이블 직접 조회를 사용하는 이전 배포는 롤백 대상으로 사용하기 전에 조회 경로를 확인합니다.

## 장애 대응

1. Vercel Deployments·Functions 로그와 Supabase 프로젝트 상태·Database/Auth 로그를 확인하고 발생 시각 및 영향을 기록합니다. 프런트만 문제라면 직전 정상 Vercel 배포로 롤백할 수 있으나 DB 변경은 자동 롤백되지 않습니다.
2. DB 손상 의심 시 쓰기 작업을 중지하고, 마지막 백업과 이후 변경량을 파악합니다. **운영 DB에 곧바로 복원하지 말고** 별도 테스트 프로젝트에서 아카이브를 복원해 스키마·회원·설문·응답을 검사합니다.
3. 복원 검증 후 사용자 영향과 데이터 손실 가능성을 평가하여 운영 복구를 결정합니다. 원인과 재발 방지 조치를 운영 기록에 남깁니다.

## 주기 점검

- GitHub Actions `운영 화면 접근 점검`은 매일 09:17 KST에 로그인 HTML, 배포된 JavaScript 자산, Supabase API 주소의 DNS/TLS 접근을 확인합니다. API 키 없이 조회할 때 나오는 HTTP 401은 주소 접근 성공으로 처리합니다. 수동 실행도 가능합니다. 다른 Supabase 프로젝트로 이전할 때는 `scripts/check-production.mjs`의 기본 URL도 변경하거나 `SUPABASE_URL` 환경 변수를 설정해야 합니다. **이 점검은 Auth 서비스·로그인·DB 쿼리 성공을 보장하지 않습니다.** 실패 시 Actions 실행 기록을 보고 실제 장애인지 확인합니다.
- 매일: 배포 주소 접근, Vercel 최근 배포 상태, Supabase 프로젝트 상태와 인증/DB 오류를 확인합니다.
- 매주: 응답 수·DB 사용량·오류 증가를 살피고 외부 공개 설문 남용 여부를 확인합니다.
- DB 변경 전과 정해진 주기: 백업 생성·외부 보관 및 테스트 프로젝트 복원 연습을 합니다. 실제 백업 주기·담당자·보존기간은 운영자가 결정해야 합니다.

## 응답 보관과 삭제 요청

- 작성자는 발행 전에 설문 설명에 실제 수집 목적, 보관 기간, 답변 확인·삭제 문의처를 적습니다. 여러 사람이 공유하는 설문에는 개인 연락처 대신 관리용 문의처를 사용합니다.
- 삭제 요청은 설문 주소와 대략적인 제출 시각으로 대상 범위를 좁힙니다. 대상이 불명확하면 운영자가 삭제를 진행하기 전에 작성자와 확인합니다. 요청자에게 기존 답변 원문을 확인 수단으로 다시 보내 달라고 요구하지 않습니다.
- 수집 마감과 휴지통 이동은 응답을 보관합니다. 영구 삭제는 운영자가 대상 응답과 영향을 확인한 뒤 처리하고, 작성자가 이미 내려받은 CSV와 보관 중인 백업의 적용 범위도 각각 확인합니다.

## 공개 설문 신고 운영

- 응답 화면에서 신고 사유를 선택해 접수합니다. 같은 설문과 같은 사유의 미처리 신고는 한 건으로 묶입니다. 신고에는 답변 내용이나 별도 연락처를 받지 않습니다.
- 운영자는 Supabase SQL Editor에서 `survey_link_internal.survey_reports`의 `decision is null` 항목을 확인합니다. 설문 내용은 확인에 필요한 범위에서만 검토합니다.
- 조치할 때 `survey_link_internal.review_survey_report(신고 ID, 조치, 운영자 식별자)`를 호출합니다. 조치는 `dismissed`(종결), `suspended`(접수 차단), `restore`(접수 차단 해제)입니다. 활성 차단이 여러 건이면 각 건의 검토 결과를 확인한 뒤 해제합니다. 기존 설문과 응답은 보관됩니다.
