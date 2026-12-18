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
2. 저장소 **밖**의 접근 제한된 암호화 저장소를 선택하고 `./scripts/backup-database.ps1 -OutputDirectory C:\secure-backups\survey-production`을 실행합니다. 앱과 Auth, 확장, 내부 신고 및 마이그레이션 이력을 접근 권한과 함께 custom-format으로 내보내고 아카이브 목록 및 SHA256을 확인합니다. 백업 파일 자체에는 사용자 이메일·응답이 들어갈 수 있습니다.
3. 백업 파일·해시·생성 시각·프로젝트 ref를 별도 안전한 운영 기록에 남깁니다. 복구 연습을 하지 않은 백업은 복구 가능하다고 주장하지 않습니다. Storage 파일을 쓰게 되면 별도 오브젝트 백업 절차도 추가합니다.

## 배포·마이그레이션 순서

1. PR에서 `npm run build`와 관련 테스트 결과를 확인합니다. DB 마이그레이션이 바뀌면 **이전 앱과 새 DB 호환성** 검사에서 기준 브랜치의 앱으로 설문 발행, 공개 응답, 작성자 결과 조회까지 확인합니다. 적용할 대상 프로젝트와 SQL, 데이터 영향, 백업도 점검합니다.
2. `supabase db push --dry-run`으로 적용 목록을 확인한 다음, 필요할 때 실제 마이그레이션을 적용합니다. 앱과 DB가 함께 바뀌면 구버전·신버전 앱 모두에서 작동하는 순서로 나누어 배포합니다.
3. `main` 푸시 후 Vercel 배포가 `Ready`인지 확인합니다. 운영 배포 성공 이벤트가 오면 GitHub Actions의 **설문 발행부터 응답 분석까지** 작업이 실행됩니다. Vercel 접속을 확인하고, 배포한 커밋의 빌드를 격리된 Supabase에서 로그인 → 설문 생성·발행 → 비로그인 응답 → 작성자 결과 확인까지 검사합니다.

운영 프로젝트를 이전할 때는 `scripts/supabase-build-config.mjs`의 운영 호스트와 Production 환경 변수, 운영 점검 스크립트의 대상 주소를 함께 갱신합니다. Preview에 테스트 프로젝트를 연결할 때는 운영과 같은 마이그레이션을 적용하고 테스트용 Auth 주소와 이동 URL을 설정합니다. 이 보호는 변경 이후 빌드에 적용되므로 이전 Preview 배포의 접근 상태도 Vercel에서 확인합니다.

실제로 운영 중인 Vercel 배포를 기준으로 점검하려면 GitHub Actions의 **이전 앱과 새 DB 호환성**을 수동 실행합니다. 마이그레이션이 있는 브랜치를 선택하고 `baseline_sha`에 Vercel이 표시하는 이전 운영 커밋의 전체 SHA를 입력합니다. `main` 푸시에 마이그레이션 변경이 포함되면 푸시 전 `main` 커밋을 기준으로 자동 검사합니다. 이 검사는 새 스키마가 적용된 격리 DB와 합성 데이터를 사용합니다. 운영 데이터 변환 검증과 백업 복원 연습은 별도 절차입니다.

이 브라우저 검증은 PR과 수동 실행에서도 사용할 수 있습니다. 로컬에서 실행하려면 Docker에서 `supabase start`를 실행하고 `npx playwright install chromium webkit`으로 브라우저를 설치합니다. `VITE_SUPABASE_URL=http://127.0.0.1:55321`과 로컬 Supabase의 공개 키를 `VITE_SUPABASE_ANON_KEY`로 지정한 뒤 `npm run test:e2e`를 실행합니다. 공개 설문 흐름은 Chromium과 WebKit의 휴대폰 크기에서 검증합니다. 테스트 계정과 응답은 로컬 DB에 생성되고 인증 메일은 로컬 Mailpit `http://127.0.0.1:55324`에 수신됩니다.

### 동시 응답 점검

- `npx playwright test concurrent-submissions.spec.js --project=chromium`으로 격리 DB의 동시 제출 검증을 실행합니다. 서로 다른 응답 24건, 한도가 5건인 설문의 동시 요청 12건, 같은 제출 키의 동시 요청 8건에서 접수 ID와 저장된 답변을 비교합니다.
- 실행 로그에서 사례별 API 성공 건수·요청 시간 p95·전체 소요 시간을 확인합니다. 같은 제출 키의 재시도가 성공해도 저장 건수는 접수 ID 기준으로 한 번만 셉니다. 소요 시간은 실행 환경별 관측값이며 운영 환경의 성능은 별도 기준으로 측정합니다.
- CI의 SQL 점검에서는 최근 1분 내 유효 여부와 관계없이 저장된 응답 60건에 도달하면 새 접수가 제한되고, 이전 접수 확인은 계속되는지 검증합니다.

## Google 로그인 연결과 확인

1. [Google Auth Platform](https://console.cloud.google.com/auth/clients)에서 모아 설문 전용 웹 애플리케이션 클라이언트를 설정합니다. 허용 JavaScript 원본은 `https://survey-production.vercel.app`, 승인된 리디렉션 URI는 `https://blhxyoloslthrdpiwfks.supabase.co/auth/v1/callback`입니다. 기본 프로필과 이메일 인증 범위만 사용합니다.
2. [Supabase URL 설정](https://supabase.com/dashboard/project/blhxyoloslthrdpiwfks/auth/url-configuration)에 `https://survey-production.vercel.app/auth/google`을 정확히 허용합니다. [인증 제공자](https://supabase.com/dashboard/project/blhxyoloslthrdpiwfks/auth/providers)에서 Google 클라이언트 ID와 보안 비밀번호를 등록하고 활성화합니다. 보안 비밀번호는 Supabase에만 입력하고 저장소, Vite 환경 변수, 로그, 채팅에 남기지 않습니다.
3. 로그아웃한 브라우저에서 `/surveys`를 열고 ‘Google로 계속하기’를 누릅니다. 같은 탭에서 인증하고 설문 목록으로 복귀하는지, 새로고침 후에도 로그인 상태가 유지되는지 확인합니다. 로그아웃한 후 인증 취소와 이메일 로그인도 확인합니다.

Google 제공자를 끄거나 설정 조회가 실패하면 Google 버튼을 숨깁니다. CI에서는 가상 인증 응답으로 PKCE 코드 교환과 취소를 확인하므로 실계정 검증은 별도로 진행합니다. [Supabase 공식 설정 안내](https://supabase.com/docs/guides/auth/social-login/auth-google)

## 운영 가입 확인과 비밀번호 재설정

Google 계정으로 로그인한 뒤 내 설문 목록을 새로고침하고 기존 설문의 응답 결과까지 확인했습니다. 점검 당시 Google 앱은 테스트 상태였습니다.

운영 Supabase에서 사용자 지정 SMTP 활성화와 저장된 설정을 확인했습니다. 발신자 이름은 모아 설문, 서버는 `smtp.gmail.com`, 포트는 `465`이며 같은 사용자에게 다시 보내는 간격은 60초입니다. 발신 주소와 앱 비밀번호는 저장소에 기록하지 않습니다. 설정 저장만으로는 외부 메일 수신을 확인할 수 없으므로 아래 3단계에서 가입 확인과 재설정을 각각 검증합니다.

Gmail은 개인용 메일 서비스이므로 스팸 분류와 발송 제한에 유의합니다. [Google 앱 비밀번호](https://support.google.com/accounts/answer/185833?hl=ko)는 2단계 인증이 필요하며 Google 계정 비밀번호 변경 시 취소됩니다. 발송 인증에 실패하면 전용 계정에서 앱 비밀번호를 새로 발급해 [Supabase SMTP 설정](https://supabase.com/dashboard/project/blhxyoloslthrdpiwfks/auth/smtp)에 교체한 뒤 수신을 다시 확인합니다.

[`email_address_not_authorized`](https://supabase.com/docs/guides/auth/debugging/error-codes)은 기본 발송 서비스의 수신 주소 제한입니다. 재전송으로 해결되지 않습니다. 새 사용자는 Google로 가입할 수 있습니다. 기존 사용자는 다른 주소로 새 계정을 만들면 기존 설문에 접근할 수 없으므로 원래 로그인 방법을 안내합니다.

1. Supabase의 이메일 가입과 이메일 확인을 켠 상태에서, 확인된 발신 주소를 사용하는 메일 발송 서비스의 SMTP 호스트·포트·사용자·비밀번호를 **Auth → Emails → SMTP Settings**에 입력합니다. SMTP 자격 증명은 Supabase에만 보관합니다. 기본 SMTP는 Supabase 팀 외부 주소에 운영 인증 메일을 보낼 수 없습니다.
2. **URL Configuration**에서 Site URL이 `https://survey-production.vercel.app`이고 재설정 주소 `https://survey-production.vercel.app/reset-password`가 허용되었는지 확인합니다. 발송 서비스의 클릭 추적은 인증 링크에 적용하지 않습니다. 메일 발송 한도와 반송 로그는 공급자와 Supabase 양쪽에서 확인합니다.
3. 팀에 등록되지 않은 운영 점검용 주소로 회원가입합니다. 메일을 받은 뒤 확인 링크를 열고 로그인합니다. 비밀번호 재설정 메일을 요청해 새 브라우저에서 링크를 열고, 새 비밀번호 설정 및 다시 로그인까지 확인합니다. 결과는 수신 여부와 성공 시각만 남기고 링크와 토큰은 기록하지 않습니다.

공개 설문 조회 권한 전환은 `20261209120850_add_public_survey_lookup.sql` → 공개 화면 배포 및 기존 링크 확인 → `20261209120851_restrict_public_survey_table_reads.sql` 순서로 진행합니다. 마지막 단계 이후 공개 링크는 `get_public_survey`를 사용합니다. 같은 DB에서 공개 테이블 직접 조회를 사용하는 이전 배포는 롤백 대상으로 사용하기 전에 조회 경로를 확인합니다.

## 장애 대응

1. Vercel Deployments·Functions 로그와 Supabase 프로젝트 상태·Database/Auth 로그를 확인하고 발생 시각 및 영향을 기록합니다. 프런트만 문제라면 직전 정상 Vercel 배포로 롤백할 수 있으나 DB 변경은 자동 롤백되지 않습니다.
2. DB 손상 의심 시 쓰기 작업을 중지하고, 마지막 백업과 이후 변경량을 파악합니다. **운영 DB에 곧바로 복원하지 말고** 별도 테스트 프로젝트에서 아카이브를 복원해 스키마·회원·설문·응답을 검사합니다.
3. 복원 검증 후 사용자 영향과 데이터 손실 가능성을 평가하여 운영 복구를 결정합니다. 원인과 재발 방지 조치를 운영 기록에 남깁니다.

## 주기 점검

- GitHub Actions `운영 공개 설문과 인증 점검`은 매일 09:17 KST, 운영 배포 성공 후, 수동 실행 시 수행합니다. 로그인 페이지와 배포 자산 외에 공개 점검 설문의 질문 표시, 이메일 인증 설정 API, 제출 API의 입력 검증을 운영 주소에서 확인합니다. 실제 로그인·이메일 수신·응답 저장은 격리 환경의 브라우저 테스트에서 점검합니다.
- [서비스 상태](https://survey-production.vercel.app/status)는 마지막으로 완료된 운영 점검 결과와 한국 시각을 표시합니다. 기록이 30시간 이상 오래되면 지연으로 표시합니다. 앱 주소에 접속할 수 없을 때는 [GitHub 운영 점검 기록](https://github.com/gyeonggumun/Survey_production/actions/workflows/production-smoke.yml)에서 결과를 직접 확인합니다.
- 운영 점검 실패는 Actions 실행 기록으로 확인합니다. 담당자는 GitHub 알림 설정에서 Actions 실패 알림과 수신 경로를 확인합니다. 예약 실행 알림은 일정을 설정한 계정에 전달됩니다.
- 운영 DB 변경 시 저장소의 `supabase/migrations/`와 대상 프로젝트의 `supabase_migrations.schema_migrations`를 대조합니다. 공개 점검은 운영 공개 RPC 계약을 확인하므로 관리자 권한이 필요한 전체 마이그레이션 목록 대조는 별도로 진행합니다.
- CI에서 테스트 회원과 응답으로 만든 백업을 새 격리 DB에 복원해 회원·설문·응답·신고·마이그레이션 건수와 조회 권한을 비교합니다. 실제 운영 백업은 별도 승인된 복원 환경에서 주기적으로 복원하고 소요 시간과 복구 시점을 기록합니다.
- 매일: 배포 주소 접근, Vercel 최근 배포 상태, Supabase 프로젝트 상태와 인증/DB 오류를 확인합니다.
- 매주: 응답 수·DB 사용량·오류 증가를 살피고 외부 공개 설문 남용 여부를 확인합니다.
- DB 변경 전과 정해진 주기: 백업 생성·외부 보관 및 테스트 프로젝트 복원 연습을 합니다. 실제 백업 주기·담당자·보존기간은 운영자가 결정해야 합니다.

### 사용량과 한도

1. 운영 계정으로 로그인하고 2단계 인증을 완료한 뒤 `/admin`의 **운영 점검**에서 각 대시보드를 엽니다.
2. Vercel에서 `survey-production`의 최근 30일 **Fast Data Transfer**와 **Function Invocations**를 전주 기록과 비교합니다. 필요하면 팀 Usage에서 현재 플랜의 사용량과 할당량을 확인합니다. [Vercel 사용량](https://vercel.com/gyeonggumuns-projects/survey-production/usage) · [Vercel 사용량 안내](https://vercel.com/docs/pricing/manage-and-optimize-usage)
3. Supabase에서 `survey-maker`의 현재 청구 주기 **Database Size**, **Egress**, **Monthly Active Users**를 기록합니다. DB 크기의 프로젝트 한도와 전송량·인증의 조직 한도를 구분해 확인하고, 급증 시 프로젝트별 사용량을 대조합니다. [Supabase 사용량](https://supabase.com/dashboard/org/rnkukomctudmpjxbwojk/usage?projectRef=blhxyoloslthrdpiwfks) · [Supabase 사용량 안내](https://supabase.com/kb/troubleshooting/understanding-the-usage-summary-on-the-dashboard-D7Gnle)

## 응답 보관과 삭제 요청

- 공개 도움말은 계정 복구, 응답 재시도, 작성자를 통한 응답 확인·삭제, 공개 설문 신고 경로를 안내합니다. [모아 설문 도움말](https://survey-production.vercel.app/help)
- 작성자는 발행 전에 설문 설명에 실제 수집 목적, 보관 기간, 답변 확인·삭제 문의처를 적습니다. 여러 사람이 공유하는 설문에는 개인 연락처 대신 관리용 문의처를 사용합니다.
- 삭제 요청은 설문 주소와 대략적인 제출 시각으로 대상 범위를 좁힙니다. 대상이 불명확하면 운영자가 삭제를 진행하기 전에 작성자와 확인합니다. 요청자에게 기존 답변 원문을 확인 수단으로 다시 보내 달라고 요구하지 않습니다.
- 수집 마감과 휴지통 이동은 응답을 보관합니다. 영구 삭제는 운영자가 대상 응답과 영향을 확인한 뒤 처리하고, 작성자가 이미 내려받은 CSV와 보관 중인 백업의 적용 범위도 각각 확인합니다.

## 공개 설문 신고 운영

- 응답 화면에서 신고 사유를 선택해 접수합니다. 같은 설문과 같은 사유의 미처리 신고는 한 건으로 묶입니다. 신고에는 답변 내용이나 별도 연락처를 받지 않습니다.
- 운영자는 2단계 인증 후 `/admin`의 **설문 신고 관리**에서 미처리·차단 중·처리 완료 신고를 확인합니다. 조치와 확인을 누르면 현재 운영자 계정 ID가 처리 이력에 남습니다. 설문 내용은 확인에 필요한 범위에서만 검토합니다.
- 미처리 목록의 **오래된 순**은 전체 대기열에서 접수 시각이 이른 신고부터 표시합니다. 각 신고의 접수 시각과 대기 시간을 함께 확인할 수 있습니다.
- 브라우저 자동 점검은 격리된 Supabase에서 운영자 2단계 인증과 신고 정렬·종결·공개 차단·차단 해제를 확인합니다. 비로그인 응답자는 차단 중 설문 내용이 숨겨지는지, 해제 후 **응답 상태 다시 확인**으로 같은 링크에서 답변을 이어서 제출할 수 있는지 검증합니다. 배포 후 해당 커밋의 GitHub Actions **프로젝트 검증**에서 결과를 볼 수 있습니다.
- 조치할 때 `survey_link_internal.review_survey_report(신고 ID, 조치, 운영자 식별자)`를 호출합니다. 조치는 `dismissed`(종결), `suspended`(접수 차단), `restore`(접수 차단 해제)입니다. 활성 차단이 여러 건이면 각 건의 검토 결과를 확인한 뒤 해제합니다. 기존 설문과 응답은 보관됩니다.

## 관리자 지표

- 운영자 등록은 승인된 모아 설문 계정의 Auth UUID를 확인한 후 Supabase 운영 담당자가 `survey_link_internal.operations_admins(user_id)`에 추가합니다. 권한 회수는 해당 명단에서 제거합니다. 집계 함수는 호출마다 명단과 세션의 2단계 인증 수준을 확인합니다.
- 등록된 사용자로 로그인한 뒤 `/admin`을 엽니다. 처음에는 인증 앱으로 QR 코드 또는 설정 키를 등록하고, 인증 앱에 표시된 6자리 코드를 입력합니다. 설정 키와 인증 코드는 공유하지 않습니다.
- 집계 기간은 한국 시간으로 오늘을 포함한 7일 또는 30일입니다. 이메일 확인 가입은 해당 기간에 생성된 현재 이메일 확인 계정을, 설문을 생성한 계정은 해당 기간에 설문을 만든 고유 계정을 셉니다. 유효·스팸 응답은 조회 시점의 분류를 반영하며 미처리 신고는 전체 기간의 현재 대기 건수입니다. 수치는 서비스 전체 집계이며 테스트·데모 데이터를 식별하는 기준이 마련되기 전에는 해당 데이터도 포함될 수 있습니다.
- 제작자 사용 흐름은 기록 시작 이후 가입한 계정 중 가입 후 168시간이 지난 계정만 분모에 포함합니다. 기간 선택은 집계 대상 가입일의 범위를 조정합니다. 가입 후 168시간 안에 본인 이메일 확인, 새 설문 저장, 첫 발행, 해당 설문의 유효 응답 수신을 순서대로 확인합니다. 기존 설문의 첫 발행 시각을 추정하지 않으며, 스팸 전환·복원과 실제 데이터 삭제는 이후 집계에 반영됩니다.
