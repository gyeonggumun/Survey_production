import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const app = new URL(process.env.PRODUCTION_URL ?? 'https://survey-production.vercel.app');
const api = new URL(process.env.SUPABASE_URL ?? 'https://blhxyoloslthrdpiwfks.supabase.co');
const demoPath = process.env.PRODUCTION_DEMO_PATH ?? '/s/a4eb5044-969a-4504-b173-2a0c825cc4af';
const lookup = new URL('/rest/v1/rpc/get_public_survey', api);

async function checkPublicFlow() {
  const demo = new URL(demoPath, app);
  assert(demo.origin === app.origin && /^\/s\/[a-f0-9-]{36}$/i.test(demo.pathname), '운영 점검 설문 주소를 확인해 주세요.');

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    // 운영 점검을 실제 열람이나 이탈로 집계하지 않는다.
    await page.route('**/rest/v1/rpc/record_survey_visit', route => route.fulfill({ status: 204 }));
    const [surveyResponse, navigation] = await Promise.all([
      page.waitForResponse(response => response.url() === lookup.href && response.request().method() === 'POST', { timeout: 15_000 }),
      page.goto(demo.href, { waitUntil: 'domcontentloaded', timeout: 15_000 }),
    ]);
    assert(navigation?.ok(), '운영 공개 설문 경로가 정상 응답하지 않았습니다.');
    assert(surveyResponse.ok(), `공개 설문 조회 실패 (HTTP ${surveyResponse.status()})`);
    const survey = await surveyResponse.json();
    assert(survey?.state === 'open' && survey.title && survey.questions?.length, '공개 점검 설문을 응답 가능한 상태로 읽지 못했습니다.');
    await page.getByRole('heading', { name: survey.title, exact: true }).waitFor({ state: 'visible', timeout: 10_000 });
    await page.getByRole('button', { name: '응답 제출하기', exact: true }).waitFor({ state: 'visible', timeout: 10_000 });
    console.log('공개 설문 조회와 첫 화면 렌더링 확인');

    // 이 키는 운영 페이지의 공개 조회 요청에 사용되는 공개 클라이언트 키입니다.
    const publicKey = await surveyResponse.request().headerValue('apikey');
    assert(publicKey, '공개 클라이언트의 API 키 구성을 확인하지 못했습니다.');
    const auth = await fetch(new URL('/auth/v1/settings', api), {
      headers: { apikey: publicKey },
      signal: AbortSignal.timeout(10_000),
      redirect: 'error',
    });
    assert(auth.ok, `운영 인증 설정 조회 실패 (HTTP ${auth.status})`);
    assert((await auth.json()).external?.email === true, '운영 이메일 인증 제공자가 활성 상태가 아닙니다.');
    console.log('운영 인증 API 및 이메일 제공자 확인');

    // 설문과 제출 키를 모두 비워 기존 설문에 응답을 저장하지 않는 검증 경로입니다.
    const submission = await fetch(new URL('/rest/v1/rpc/submit_survey_response_once', api), {
      method: 'POST',
      headers: { apikey: publicKey, 'content-type': 'application/json' },
      body: JSON.stringify({ p_survey_id: null, p_answers: null, p_submission_key: null }),
      signal: AbortSignal.timeout(10_000),
      redirect: 'error',
    });
    assert(submission.status === 400 && (await submission.json()).code === '22023',
      `운영 제출 API의 유효성 검사가 예상과 다릅니다 (HTTP ${submission.status}).`);
    console.log('운영 제출 API의 미접수 유효성 검사 확인');
  } finally {
    await browser.close();
  }
}

checkPublicFlow().catch(error => {
  console.error('운영 기능 점검 실패:', error.message);
  process.exitCode = 1;
});
