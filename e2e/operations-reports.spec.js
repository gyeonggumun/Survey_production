import { execFileSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';
import { readLocalAuthLink } from './local-auth-mail.js';

function runFixtureSql(operatorId, input) {
  execFileSync('docker', [
    'exec', '-i', 'supabase_db_moa-survey-e2e', 'psql', '-U', 'postgres', '-d', 'postgres',
    '-v', 'ON_ERROR_STOP=1', '-v', `operator_id=${operatorId}`,
  ], { input, timeout: 10_000 });
}

function authenticatorCode(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const key = [];
  let bits = 0;
  let value = 0;
  for (const character of secret.toUpperCase().replace(/=+$/, '')) {
    const digit = alphabet.indexOf(character);
    if (digit < 0) throw new Error('테스트 인증 앱 설정 키를 읽지 못했습니다.');
    value = (value << 5) | digit;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      key.push((value >>> bits) & 0xff);
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac('sha1', Buffer.from(key)).update(counter).digest();
  const offset = hash.at(-1) & 0x0f;
  const code = (hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

test('운영자가 2단계 인증 후 신고를 처리하고 응답자는 기존 링크를 다시 열 수 있다', async ({ page, browser, request }) => {
  const id = randomUUID();
  const email = `operator-${id}@example.com`;
  const password = `Test!9a${id}`;
  const client = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const registration = await client.auth.signUp({ email, password });
  expect(registration.error, '격리 운영자 계정 준비').toBeNull();
  const operatorId = registration.data.user.id;
  const suffix = operatorId.slice(0, 8);
  const oldestTitle = `자동 점검 대기 신고 ${suffix}`;
  const newestTitle = `자동 점검 신규 신고 ${suffix}`;

  try {
    const confirmation = await request.get(await readLocalAuthLink(request, email, 'signup'), { maxRedirects: 0 });
    expect([302, 303]).toContain(confirmation.status());

    runFixtureSql(operatorId, `
      begin;
      insert into survey_link_internal.operations_admins(user_id) values (:'operator_id');
      insert into public.surveys(owner_id, title) values
        (:'operator_id', '자동 점검 대기 신고 ' || left(:'operator_id', 8)),
        (:'operator_id', '자동 점검 신규 신고 ' || left(:'operator_id', 8));
      insert into public.questions(survey_id, prompt, type)
        select id, '의견', 'text' from public.surveys where owner_id = :'operator_id';
      update public.surveys set status = 'published' where owner_id = :'operator_id';
      insert into survey_link_internal.survey_reports(survey_id, reason, reported_at)
        select id, 'spam', now() - case when title like '자동 점검 대기 신고 %' then interval '49 hours' else interval '5 minutes' end
        from public.surveys where owner_id = :'operator_id';
      commit;
    `);

    await test.step('격리 운영자 계정으로 로그인하고 인증 앱을 등록한다', async () => {
      await page.goto('/admin');
      await page.getByLabel('이메일', { exact: true }).fill(email);
      await page.getByLabel('비밀번호', { exact: true }).fill(password);
      const accessRequests = [];
      const isAccessRequest = url => new URL(url).pathname === '/rest/v1/rpc/operations_access';
      page.on('response', response => {
        if (isAccessRequest(response.url())) accessRequests.push(String(response.status()));
      });
      page.on('requestfailed', failed => {
        if (isAccessRequest(failed.url())) accessRequests.push(failed.failure()?.errorText ?? '요청 실패');
      });
      await page.getByRole('button', { name: '로그인', exact: true }).click();
      await expect(page).toHaveURL(url => url.pathname === '/admin');
      try {
        await expect(page.getByRole('heading', { name: '운영자 2단계 인증' })).toBeVisible();
      } catch (error) {
        const route = new URL(page.url()).pathname;
        const alerts = await page.getByRole('alert').allTextContents();
        throw new Error(`운영자 인증 화면 진입 실패 (${route}): ${alerts.join(' / ')} [권한 조회 ${accessRequests.join(', ') || '응답 없음'}]`, { cause: error });
      }
      await expect(page.getByRole('navigation', { name: '관리자 메뉴' })).toHaveCount(0);
      await page.getByRole('button', { name: '인증 앱 등록' }).click();
      const secret = await page.locator('main code').innerText();
      await page.getByLabel('인증 앱 코드').fill(authenticatorCode(secret));
      await page.getByRole('button', { name: '운영 지표 열기' }).click();
      await expect(page.getByRole('heading', { name: '일별 설문과 유효 응답' })).toBeVisible();
    });

    await page.getByRole('button', { name: '설문 신고 관리' }).click();
    const queue = page.getByRole('region', { name: '설문 신고 관리' });
    const titles = queue.getByRole('heading', { level: 3 }).filter({ hasText: suffix });
    const sort = queue.getByLabel('접수 순서');
    const oldest = queue.getByRole('article').filter({ has: page.getByRole('heading', { name: oldestTitle, exact: true }) });
    const newest = queue.getByRole('article').filter({ has: page.getByRole('heading', { name: newestTitle, exact: true }) });

    await test.step('최신순과 오래된 순에서 접수 순서와 대기 시간을 확인한다', async () => {
      await expect(sort).toHaveValue('newest');
      await expect(titles).toHaveText([newestTitle, oldestTitle]);
      await sort.selectOption('oldest');
      await expect(titles).toHaveText([oldestTitle, newestTitle]);
      await expect(oldest.getByText('대기 2일 1시간', { exact: true })).toBeVisible();
      await expect(newest.getByText('대기 1시간 미만', { exact: true })).toBeVisible();
    });

    await test.step('종결한 신고가 처리 완료 목록으로 이동하는지 확인한다', async () => {
      await oldest.getByRole('button', { name: '신고 종결', exact: true }).click();
      await oldest.getByRole('button', { name: '신고 종결 확인' }).click();
      await expect(queue.getByRole('status').filter({ hasText: '신고 처리 내역을 저장했어요.' })).toBeVisible();
      await expect(titles).toHaveText([newestTitle]);
      await queue.getByLabel('신고 상태').selectOption('resolved');
      await expect(sort).toHaveCount(0);
      await expect(titles).toHaveText([oldestTitle]);
      await expect(oldest.getByText(/신고 종결 ·/)).toBeVisible();
    });

    const guest = await browser.newContext();
    const owner = await page.context().newPage();
    try {
      const respondent = await guest.newPage();
      const answer = respondent.getByRole('textbox', { name: '의견', exact: true });
      const publicTitle = respondent.getByRole('heading', { name: newestTitle, exact: true });
      const unavailable = respondent.getByRole('heading', { name: '현재 응답을 받지 않아요' });
      const recheck = respondent.getByRole('button', { name: '응답 상태 다시 확인' });
      const submit = respondent.getByRole('button', { name: '응답 제출하기' });
      const draft = '수집이 다시 열리면 제출할 의견입니다.';
      const ownerRow = owner.getByRole('article').filter({ has: owner.getByRole('link', { name: newestTitle, exact: true }) });
      const ownerFilter = owner.getByRole('group', { name: '설문 상태 필터' });
      const refreshOwnerList = owner.getByRole('button', { name: '목록 새로고침' });
      await owner.goto('/surveys');
      await expect(ownerRow.getByText('수집 중', { exact: true })).toBeVisible();

      await test.step('신고 차단이 공개 응답 화면과 작성자 설문 목록에 반영된다', async () => {
        await queue.getByLabel('신고 상태').selectOption('pending');
        const link = newest.getByRole('link', { name: '공개 설문 열기 (새 탭)' });
        await respondent.goto(await link.getAttribute('href'));
        await expect(publicTitle).toBeVisible();
        await answer.fill(draft);

        await newest.getByRole('button', { name: '공개 차단', exact: true }).click();
        await newest.getByRole('button', { name: '공개 차단 확인' }).click();
        await expect(titles).toHaveCount(0);
        await respondent.reload();
        await expect(unavailable).toBeVisible();
        await expect(publicTitle).toHaveCount(0);
        await expect(answer).toHaveCount(0);
        await expect(submit).toHaveCount(0);
        await recheck.click();
        await expect(unavailable).toBeFocused();

        await refreshOwnerList.click();
        await expect(ownerRow.getByText('공개 응답 제한', { exact: true })).toBeVisible();
        await ownerFilter.getByRole('button', { name: '발행됨', exact: true }).click();
        await expect(ownerRow).toHaveCount(0);
        await ownerFilter.getByRole('button', { name: '수집 마감', exact: true }).click();
        await expect(ownerRow.getByText('공개 응답 제한', { exact: true })).toBeVisible();
      });

      await test.step('차단 해제 후 기존 링크에서 답변을 복원해 제출한다', async () => {
        await queue.getByLabel('신고 상태').selectOption('suspended');
        await newest.getByRole('button', { name: '차단 해제', exact: true }).click();
        await newest.getByRole('button', { name: '차단 해제 확인' }).click();
        await expect(titles).toHaveCount(0);
        await queue.getByLabel('신고 상태').selectOption('resolved');
        await expect(newest.getByText(/차단 해제 ·/)).toBeVisible();

        await recheck.click();
        await expect(publicTitle).toBeFocused();
        await expect(answer).toHaveValue(draft);
        await submit.click();
        await expect(respondent.getByRole('heading', { name: '응답을 제출했어요' })).toBeVisible();

        await refreshOwnerList.click();
        await ownerFilter.getByRole('button', { name: '발행됨', exact: true }).click();
        await expect(ownerRow.getByText('수집 중', { exact: true })).toBeVisible();
      });
    } finally {
      await Promise.all([guest.close(), owner.close()]);
    }
  } finally {
    runFixtureSql(operatorId, "delete from auth.users where id = :'operator_id';");
  }
});
