import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';
import { readLocalAuthLink } from './local-auth-mail.js';

async function delayResultQuery(page, path, action) {
  let delayed;
  await page.route(path, route => { delayed = route; }, { times: 1 });
  await action();
  await expect.poll(() => Boolean(delayed)).toBe(true);
  await page.clock.fastForward(16_000);
  await expect(page.getByRole('alert').filter({ hasText: '조회 시간이 길어지고 있어요' })).toBeVisible();
  await delayed.abort('failed').catch(() => {});
  return delayed.request();
}

test('작성자가 발행한 설문에 비로그인으로 응답하면 분석에 반영된다', async ({ page, browser, baseURL, request }) => {
  const testId = randomUUID();
  const email = `survey-${testId}@example.com`;
  const password = `Test!9a${testId}`;
  const title = `자동 점검 설문 ${testId.slice(0, 8)}`;
  const prompt = '설문을 시작하고 답변을 제출하기까지 어떤 안내가 도움이 되었나요? 선택한 이유를 떠올리고 가장 가까운 답을 골라 주세요.';
  const option = '선택지 1';
  const collectionPurpose = '수집 목적: 설문 이용 경험 개선';
  const client = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const registration = await client.auth.signUp({ email, password });
  expect(registration.error, '테스트 계정 준비').toBeNull();
  expect(registration.data.session, '이메일 확인 전에는 세션이 없어야 함').toBeNull();
  const confirmation = await request.get(await readLocalAuthLink(request, email, 'signup'), { maxRedirects: 0 });
  expect([302, 303]).toContain(confirmation.status());
  expect((await client.auth.signInWithPassword({ email, password })).error).toBeNull();

  await test.step('작성자가 로그인해 설문을 저장하고 발행한다', async () => {
    await page.clock.install();
    await page.goto('/auth');
    await page.getByLabel('이메일', { exact: true }).fill(email);
    await page.getByLabel('비밀번호', { exact: true }).fill(password);
    await page.getByRole('button', { name: '로그인', exact: true }).click();
    await test.step('작업 화면의 코드 요청이 실패해도 새로고침으로 해당 화면을 연다', async () => {
      const workspaceChunk = /\/assets\/SurveyFlow-[^/]+\.js$/;
      await page.route(workspaceChunk, route => route.abort());
      await page.getByRole('link', { name: '새 설문 만들기' }).first().click();
      const loadError = page.getByRole('alert').filter({ hasText: '화면을 불러오지 못했어요' });
      await expect(loadError).toBeVisible();
      await page.unroute(workspaceChunk);
      await loadError.getByRole('button', { name: '새로고침' }).click();
      await expect(page.getByRole('heading', { name: '새 설문 만들기' })).toBeVisible();
    });
    await page.getByLabel('설문 설명').fill(collectionPurpose);
    await page.getByLabel('질문 내용', { exact: true }).fill(prompt);
    await page.getByRole('button', { name: '방문 유형·만족도 질문 추가' }).click();
    await page.getByRole('button', { name: '만족도 1~5점 질문 추가' }).click();
    await page.getByLabel('설문 제목').fill(title);
    await expect(page.getByText(`${title.length}/120자`, { exact: true })).toBeVisible();

    await test.step('질문을 독립적으로 복제하고 드래그와 방향키로 순서를 바꾼다', async () => {
      const undo = page.getByRole('button', { name: '실행 취소', exact: true });
      const questions = page.getByLabel('질문 내용', { exact: true });
      const grip = number => page.getByRole('button', { name: `${number}번 질문 순서 변경`, exact: true });
      await page.getByRole('button', { name: '2번 질문 복제' }).click();
      await expect(questions).toHaveCount(5);
      await expect(questions.nth(2)).toBeFocused();
      await expect(questions.nth(2)).toHaveValue('방문 유형은 무엇인가요?');
      expect(await questions.nth(2).getAttribute('id')).not.toBe(await questions.nth(1).getAttribute('id'));
      await page.getByLabel('3번 질문 선택지 1', { exact: true }).fill('복제한 선택지');
      await expect(page.getByLabel('2번 질문 선택지 1', { exact: true })).toHaveValue('첫 방문');
      await undo.click();
      await undo.click();
      await expect(questions).toHaveCount(4);

      await grip(1).evaluate(node => node.scrollIntoView({ block: 'start' }));
      await grip(1).dragTo(grip(2));
      await expect(questions.nth(1)).toHaveValue(prompt);
      await expect(grip(2)).toBeFocused();
      await grip(2).press('ArrowUp');
      await expect(questions.first()).toHaveValue(prompt);
      await expect(page.getByRole('combobox', { name: '그룹을 나눌 질문' }).locator('option:checked'))
        .toHaveText('방문 유형은 무엇인가요?');
    });

    await test.step('질문을 삭제하고 되돌리면 선택지와 비교 설정이 함께 복원된다', async () => {
      const undo = page.getByRole('button', { name: '실행 취소', exact: true });
      const redo = page.getByRole('button', { name: '다시 실행', exact: true });
      const questions = page.getByLabel('질문 내용', { exact: true });
      const basis = page.getByRole('combobox', { name: '그룹을 나눌 질문' }).locator('option:checked');
      await page.getByRole('button', { name: '2번 질문 삭제', exact: true }).click();
      await expect(questions).toHaveCount(3);
      await undo.click();
      await expect(questions).toHaveCount(4);
      await expect(page.getByLabel('2번 질문 선택지 1', { exact: true })).toHaveValue('첫 방문');
      await expect(basis).toHaveText('방문 유형은 무엇인가요?');
      await redo.click();
      await expect(questions).toHaveCount(3);
      await page.keyboard.press('Control+z');
      await expect(basis).toHaveText('방문 유형은 무엇인가요?');
      await page.keyboard.press('Control+Shift+z');
      await expect(questions).toHaveCount(3);
      await undo.click();
      await page.getByRole('button', { name: '2번 질문 위로 이동', exact: true }).click();
      await expect(redo).toBeDisabled();
      await expect(questions.first()).toHaveValue('방문 유형은 무엇인가요?');
      await undo.click();
      await expect(questions.first()).toHaveValue(prompt);
    });

    await page.getByRole('button', { name: '미리보기', exact: true }).click();
    const preview = page.getByRole('region', { name: '응답자 미리보기' });
    const card = preview.getByRole('article');
    await expect(preview.getByRole('heading', { name: title })).toBeVisible();
    await expect(preview.getByRole('heading', { name: '응답을 제출하기 전에' })).toBeVisible();
    const wide = await card.boundingBox();
    await preview.getByRole('button', { name: '휴대폰' }).click();
    await expect(preview.getByRole('button', { name: '휴대폰' })).toHaveAttribute('aria-pressed', 'true');
    await expect(card).toHaveCSS('padding-left', '16px');
    expect((await card.boundingBox()).width).toBeLessThan(wide.width);
    await preview.getByText('5', { exact: true }).click();
    await expect(preview.getByRole('radio', { name: '5', exact: true })).toBeChecked();
    await expect(preview.getByRole('status')).toContainText('1개 완료');
    await preview.getByRole('button', { name: '넓게' }).click();
    await expect(preview.getByRole('radio', { name: '5', exact: true })).toBeChecked();
    await expect(preview.getByRole('button', { name: '응답 제출하기' })).toBeDisabled();
    await page.getByRole('button', { name: '편집으로 돌아가기' }).click();
    await expect(page.getByLabel('설문 제목')).toHaveValue(title);
    await test.step('저장 확인이 지연되면 새 탭에서도 편집본을 복구한다', async () => {
      let delayed;
      await page.route('**/rest/v1/rpc/save_survey_with_collection_limits', route => { delayed = route; }, { times: 1 });
      await page.getByRole('button', { name: '임시 저장', exact: true }).click();
      await expect.poll(() => Boolean(delayed)).toBe(true);
      await page.clock.fastForward(26_000);
      await expect(page.getByRole('alert')).toContainText('서버 저장 여부를 확인하지 못했어요');
      await delayed.abort('failed').catch(() => {});
      await expect(page.getByRole('link', { name: '내 편집본 내려받기' })).toBeVisible();
      const reopened = await page.context().newPage();
      try {
        await reopened.goto(page.url());
        await expect(reopened.getByText('임시 저장한 편집 내용을 복원했어요.')).toBeVisible();
        await expect(reopened.getByLabel('설문 제목')).toHaveValue(title);
        await expect(reopened.getByLabel('질문 내용', { exact: true }).first()).toHaveValue(prompt);
        await expect(reopened.getByLabel('설문 설명')).toHaveValue(collectionPurpose);
      } finally {
        await reopened.close();
      }
    });
    await page.getByRole('button', { name: '임시 저장', exact: true }).click();
    await expect(page).toHaveURL(/\/surveys\/[a-f0-9-]+\/edit$/);
    await expect(page.getByLabel('설문 제목')).toHaveValue(title);
    await expect(page.getByRole('button', { name: '실행 취소', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: '다시 실행', exact: true })).toBeDisabled();

    await test.step('응답 수를 조회할 수 없어도 질문 수정분을 보존하고 다시 복원한다', async () => {
      const question = page.getByLabel('질문 내용', { exact: true }).first();
      const edited = '복구할 질문';
      await question.fill(edited);
      await expect(page.getByText(/이 브라우저에 자동 임시 저장됨/)).toBeVisible();
      await page.route('**/rest/v1/responses?*', route => route.fulfill({ status: 403 }), { times: 1 });
      await page.reload();
      await expect(page.getByRole('alert')).toContainText('편집본 복원을 보류했어요');
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('link', { name: '내 편집본 내려받기' }).click(),
      ]);
      const buffer = await readFile(await download.path());
      const backup = JSON.parse(buffer.toString('utf8'));
      expect(backup.questions[0].prompt).toBe(edited);
      await page.getByRole('button', { name: '다시 불러오기' }).click();
      await expect(question).toHaveValue(edited);
      await question.fill(prompt);

      await test.step('내려받은 편집본을 원본과 독립된 새 설문으로 저장한다', async () => {
        const copy = await page.context().newPage();
        try {
          await copy.goto('/surveys/new');
          await copy.getByText('JSON 백업에서 복원', { exact: true }).click();
          const input = copy.getByLabel('편집본 선택');
          const file = { name: download.suggestedFilename(), mimeType: 'application/json', buffer };
          await input.setInputFiles({ ...file, buffer: Buffer.from('{}') });
          await expect(copy.getByRole('alert')).toContainText('질문 형식');
          await input.setInputFiles(file);
          await expect(copy.getByRole('status').filter({ hasText: '비교 설정 포함' })).toContainText(title);
          const copyTitle = copy.getByLabel('설문 제목');
          await expect(copyTitle).toHaveValue('');
          await copy.getByRole('button', { name: '새 설문으로 복원' }).click();
          await expect(copyTitle).toHaveValue(title);
          await expect(input).toHaveCount(0);
          const copyQuestion = copy.getByLabel('질문 내용', { exact: true }).first();
          await expect(copyQuestion).toHaveValue(edited);
          await expect(copyQuestion).not.toHaveAttribute('id', 'question-' + backup.questions[0].id);
          await copyTitle.fill('백업 복원 ' + testId.slice(0, 8));
          await copy.getByLabel('3번 질문 표시 기준', { exact: true }).selectOption({ label: '2. 방문 유형은 무엇인가요?' });
          await copy.getByLabel('3번 질문 표시 선택지', { exact: true }).selectOption('첫 방문');
          await copy.getByLabel('4번 질문 표시 기준', { exact: true }).selectOption({ label: '3. 이번 방문에 얼마나 만족하셨나요?' });
          await copy.getByLabel('4번 질문 표시 선택지', { exact: true }).selectOption('불만족');
          await copy.getByRole('button', { name: '임시 저장', exact: true }).click();
          await expect(copy).toHaveURL(/\/surveys\/[a-f0-9-]+\/edit$/);
          expect(copy.url()).not.toBe(page.url());
          await copy.reload();
          await expect(copyQuestion).toHaveValue(edited);
          await expect(copy.getByRole('combobox', { name: '그룹을 나눌 질문' }).locator('option:checked'))
            .toHaveText('방문 유형은 무엇인가요?');
          await expect(copy.getByLabel('4번 질문 표시 선택지', { exact: true })).toHaveValue('불만족');
          await copy.getByRole('button', { name: '미리보기', exact: true }).click();
          const score = copy.getByRole('radio', { name: '5', exact: true });
          await expect(score).toHaveCount(0);
          await copy.getByText('첫 방문', { exact: true }).click();
          await copy.getByText('불만족', { exact: true }).click();
          await expect(score).toBeVisible();
          await copy.getByRole('button', { name: '편집으로 돌아가기' }).click();
          const copyId = new URL(copy.url()).pathname.split('/')[2];
          await copy.getByRole('button', { name: '발행하기', exact: true }).click();
          await expect(copy.getByRole('button', { name: '응답 수집 마감' })).toBeVisible();
          await copy.goto('/s/' + copyId);
          await copy.getByText(option, { exact: true }).click();
          await copy.getByText('첫 방문', { exact: true }).click();
          await copy.getByText('불만족', { exact: true }).click();
          await copy.getByText('5', { exact: true }).click();
          await copy.getByText('만족', { exact: true }).click();
          await expect(score).toHaveCount(0);
          await copy.getByText('불만족', { exact: true }).click();
          await expect(score).not.toBeChecked();
          await copy.getByText('만족', { exact: true }).click();
          await copy.getByRole('button', { name: '응답 제출하기' }).click();
          await expect(copy.getByRole('heading', { name: '응답을 제출했어요' })).toBeVisible();
          await copy.goto('/surveys/' + copyId + '/responses');
          await expect(copy.getByText('표시 조건에 따라 건너뜀', { exact: true })).toBeVisible();
          await copy.getByRole('link', { name: '요약 분석' }).click();
          const paths = copy.getByRole('region', { name: '선택 경로별 응답 분포' });
          const rows = paths.getByRole('listitem');
          await expect(rows).toHaveCount(2);
          await expect(rows.first()).toContainText('표시 1건 · 응답률 100%');
          await expect(rows.last()).toContainText('2번 ‘첫 방문’ → 3번 ‘불만족’');
          await expect(rows.last()).toContainText('표시 0건 · 응답률 —');
          await expect(rows.last()).toContainText('표시 후 미응답 0건');
          await expect(rows.last()).toContainText('조건에 따라 건너뜀 1건');
          await rows.last().getByRole('link').click();
          await expect(copy.getByText('이 기간에 표시 조건을 충족한 제출 건이 없어요.')).toBeInViewport();
          await expect(question).toHaveValue(prompt);
        } finally {
          await copy.close();
        }
      });
    });

    const draftId = new URL(page.url()).pathname.split('/')[2];
    await page.goto(`/results/${draftId}`);
    const publishAction = page.getByRole('link', { name: '편집 화면에서 발행하기' });
    const share = page.getByRole('complementary', { name: '설문 공개 링크' });
    await expect(publishAction).toBeVisible();
    await expect(share).toHaveCount(0);
    await page.getByRole('link', { name: '개별 응답 보기' }).click();
    await expect(publishAction).toBeVisible();
    await expect(share).toHaveCount(0);
    await publishAction.click();
    await page.getByRole('button', { name: '발행하기', exact: true }).click();
    await expect(page.getByRole('link', { name: '링크 열기' })).toBeVisible();
  });

  const shareUrl = new URL(await page.getByRole('link', { name: '링크 열기' }).getAttribute('href'));
  expect(shareUrl.origin).toBe(baseURL);
  expect(shareUrl.pathname).toMatch(/^\/s\/[a-f0-9-]+$/);

  await test.step('응답이 없을 때 수집 중인 설문만 두 결과 화면에서 링크를 안내한다', async () => {
    const share = page.getByRole('complementary', { name: '설문 공개 링크' });
    const publicLink = share.getByRole('link', { name: '링크 열기' });
    await page.getByRole('link', { name: '응답 결과 보기' }).click();
    await expect(publicLink).toHaveAttribute('href', shareUrl.href);
    await page.getByRole('link', { name: '요약 분석' }).click();
    await expect(publicLink).toHaveAttribute('href', shareUrl.href);

    await page.getByRole('link', { name: '설문 편집', exact: true }).click();
    const deadline = page.getByLabel('마감 시각 (한국 시간)');
    const save = page.getByRole('button', { name: '변경 내용 저장', exact: true });
    await deadline.fill('2000-01-01T12:00');
    await save.click();
    await expect(page.getByText('시간 마감', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: '응답 결과 보기' }).click();
    const checkCollection = page.getByRole('link', { name: '수집 상태 확인', exact: true });
    await expect(checkCollection).toBeVisible();
    await expect(share).toHaveCount(0);
    await page.getByRole('link', { name: '요약 분석' }).click();
    await expect(checkCollection).toBeVisible();
    await expect(share).toHaveCount(0);

    await checkCollection.click();
    await deadline.fill('');
    await save.click();
    await expect(page.getByText('수집 중', { exact: true })).toBeVisible();
  });

  await test.step('휴대폰 너비에서 응답 링크를 복사하고 자동 복사가 차단되면 주소를 직접 선택한다', async () => {
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    try {
      const share = page.getByRole('complementary', { name: '설문 공개 링크' });
      const address = share.getByRole('textbox', { name: '설문 응답 링크 주소' });
      await expect(address).toHaveValue(shareUrl.href);
      await expect(address).toHaveJSProperty('readOnly', true);
      const box = await share.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);

      await page.evaluate(() => {
        let clipboardText;
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
          writeText: async text => { clipboardText = text; },
          readText: async () => clipboardText,
        } });
      });
      await share.getByRole('button', { name: '링크 복사' }).click();
      await expect(share.getByRole('button', { name: '복사했어요' })).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(shareUrl.href);

      await page.evaluate(() => {
        navigator.clipboard.writeText = async () => { throw new DOMException('복사 권한 없음', 'NotAllowedError'); };
      });
      await share.getByRole('button', { name: /^(링크 복사|복사했어요)$/ }).click();
      await expect(share.getByRole('status')).toContainText('선택된 주소를 직접 복사해 주세요.');
      await expect(address).toBeFocused();
      expect(await address.evaluate(input => [input.selectionStart, input.selectionEnd])).toEqual([0, shareUrl.href.length]);
    } finally {
      await page.setViewportSize(viewport);
    }
  });

  await test.step('세션을 공유하지 않는 브라우저에서 공개 설문에 응답한다', async () => {
    const guest = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    let releaseFirstRequest;
    const holdFirstRequest = new Promise(resolve => { releaseFirstRequest = resolve; });
    try {
      const respondent = await guest.newPage();
      await respondent.clock.install();
      const calls = [];
      const otherPageRequests = [];
      respondent.on('request', request => {
        const path = new URL(request.url()).pathname;
        if (/\/assets\/(?:App|SurveyFlow|OperationsPage|AuthPage|WelcomePages|HelpPage|ServiceStatusPage)-[^/]+\.js$/.test(path)) {
          otherPageRequests.push(path);
        }
      });
      respondent.on('response', response => {
        const url = new URL(response.url());
        if (url.pathname.startsWith('/rest/v1/')) calls.push(`${url.pathname} ${response.status()}`);
      });
      respondent.on('pageerror', error => calls.push(error.message));
      await respondent.goto(shareUrl.href);
      try {
        await expect(respondent.getByRole('heading', { name: title, exact: true })).toBeVisible();
      } catch (error) {
        const screen = await respondent.locator('main').innerText({ timeout: 2_000 }).catch(() => '공개 설문 화면이 열리지 않음');
        throw new Error(`공개 설문 화면: ${screen.slice(0, 350)}\nAPI 및 화면 오류: ${calls.join(', ')}`, { cause: error });
      }
      await expect(respondent.getByRole('article')).toHaveCSS('padding-left', '16px');
      expect(await respondent.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      await expect(respondent.getByText(collectionPurpose, { exact: true })).toBeVisible();
      await expect(respondent.getByRole('link', { name: '응답 데이터 안내 (새 탭)' })).toHaveAttribute('href', '/response-data');
      await respondent.getByText('이 설문 신고하기', { exact: true }).click();
      await respondent.getByLabel('신고 사유').selectOption('phishing');
      await respondent.getByRole('button', { name: '신고 접수', exact: true }).click();
      await expect(respondent.getByRole('status').filter({ hasText: '신고를 접수했어요' })).toBeVisible();
      const firstAnswer = respondent.getByRole('radio', { name: option, exact: true });
      await respondent.getByRole('button', { name: '미응답 필수 질문으로 이동' }).click();
      await expect(firstAnswer).toBeFocused();
      await expect(firstAnswer).toHaveAccessibleDescription('필수 질문이에요. 선택지를 하나 골라 주세요.');
      await firstAnswer.press('Space');
      await expect(firstAnswer).toBeChecked();
      await respondent.getByRole('button', { name: '응답 제출하기' }).click();
      await expect(respondent.getByRole('radio', { name: '첫 방문' })).toBeFocused();
      let delayedSurvey;
      await respondent.route('**/rest/v1/rpc/get_public_survey', route => {
        delayedSurvey = route;
      }, { times: 1 });
      await respondent.reload();
      await expect.poll(() => Boolean(delayedSurvey)).toBe(true);
      await respondent.clock.fastForward(16_000);
      await expect(respondent.getByRole('alert')).toContainText('설문을 불러오는 데 시간이 오래 걸려요');
      await expect(respondent.getByRole('link', { name: '서비스 상태 확인' })).toHaveAttribute('href', '/status');
      await delayedSurvey.abort('failed').catch(() => {});
      await respondent.getByRole('button', { name: '다시 불러오기' }).click();
      await expect(respondent.getByRole('heading', { name: title, exact: true })).toBeFocused();
      await expect(firstAnswer).toBeChecked();
      await expect(respondent.getByText('이 탭에서 작성하던 답변을 복원했어요.')).toBeVisible();
      await respondent.getByText('첫 방문', { exact: true }).click();
      await respondent.getByText('만족', { exact: true }).click();
      await respondent.getByText('5', { exact: true }).click();
      await expect(respondent.getByRole('radio', { name: '5', exact: true })).toBeChecked();
      const attempts = [];
      await respondent.route('**/rest/v1/rpc/submit_survey_response_once', async route => {
        attempts.push(route.request().postDataJSON());
        if (attempts.length === 1) {
          await holdFirstRequest;
          return route.abort('failed').catch(() => {});
        }
        if (attempts.length === 2) return route.fulfill({
          status: 429,
          json: { code: 'PT429', message: '새 응답이 몰리고 있습니다.' },
        });
        return route.continue();
      });
      await respondent.getByRole('button', { name: '응답 제출하기' }).click();
      const edit = respondent.getByRole('button', { name: '답변 수정하기' });
      const retry = respondent.getByRole('button', { name: '같은 답변으로 다시 제출' });
      await expect(respondent.getByRole('heading', { name: '응답을 제출하고 있어요' })).toBeFocused();
      await expect(retry).toHaveCount(0);
      await expect.poll(() => attempts.length).toBe(1);
      await respondent.clock.fastForward(26_000);
      await expect(respondent.getByRole('status').filter({ hasText: '접수 여부를 확인할 수 없어요' })).toBeVisible();
      const help = respondent.getByRole('link', { name: '응답 도움말 (새 탭)' });
      await expect(help).toHaveAttribute('href', '/help#submission');
      await expect(help).toHaveAttribute('target', '_blank');
      releaseFirstRequest();
      await expect(edit).toHaveCount(0);
      await retry.click();
      await expect(edit).toBeVisible();
      expect(attempts[1]).toEqual(attempts[0]);
      await edit.click();
      await expect(respondent.getByRole('radio', { name: '첫 방문' })).toBeChecked();
      await respondent.getByText('재방문', { exact: true }).click();
      const completion = respondent.waitForResponse(response =>
        response.url().endsWith('/rpc/record_survey_visit') && response.request().method() === 'POST' &&
        Boolean(response.request().postDataJSON().p_submission_key));
      await respondent.getByRole('button', { name: '응답 제출하기' }).click();
      await expect(respondent.getByRole('heading', { name: '응답을 제출했어요' })).toBeFocused();
      expect((await completion).ok()).toBeTruthy();
      expect(attempts[2].p_submission_key).not.toBe(attempts[1].p_submission_key);
      expect(attempts[2].p_answers).toEqual(attempts[1].p_answers.map(answer =>
        answer.value === '첫 방문' ? { ...answer, value: '재방문' } : answer));
      expect(otherPageRequests).toEqual([]);

      await respondent.goto('/response-data');
      await expect(respondent.getByRole('heading', { name: '응답 데이터 안내' })).toBeVisible();
      expect(otherPageRequests).toContainEqual(expect.stringMatching(/\/assets\/WelcomePages-[^/]+\.js$/));
    } finally {
      releaseFirstRequest();
      await guest.close();
    }
  });

  await test.step('작성자가 저장된 응답과 집계 결과를 확인한다', async () => {
    await page.getByRole('link', { name: '응답 결과 보기' }).click();
    await expect(page.getByRole('heading', { name: '응답 결과', exact: true })).toBeVisible();
    await expect(page.getByText(option, { exact: true })).toBeVisible();

    const summary = page.waitForResponse(response =>
      response.url().endsWith('/rest/v1/rpc/get_survey_result_summary') && response.request().method() === 'POST');
    await page.getByRole('link', { name: '요약 분석' }).click();
    const result = await summary;
    expect(result.ok(), '마이그레이션으로 설치한 분석 RPC').toBeTruthy();
    expect(await result.json()).toMatchObject({ count: 1, allCount: 1 });
    await expect(page.getByRole('region', { name: '응답 기간 필터' }).getByRole('status')).toHaveText('전체 기간 · 응답 1건');
    const participation = page.getByRole('region', { name: '참여와 이탈' });
    for (const stage of ['설문 열람', '응답 시작', '제출 완료']) {
      await expect(participation.getByRole('listitem').filter({ hasText: stage })).toContainText('1건 · 100%');
    }
    await expect(participation).toContainText('작성 중 이탈 0건');
    const question = page.getByRole('article').filter({ has: page.getByRole('heading', { name: prompt }) });
    await expect(question.getByText('100%', { exact: false })).toBeVisible();
    await expect(page.getByText('평균 5.0 / 5점', { exact: true })).toBeVisible();
  });

  await test.step('CSV 준비를 취소한 뒤 실제 파일을 다시 내려받는다', async () => {
    const path = '**/rest/v1/rpc/get_survey_export_rows';
    let release;
    const paused = new Promise(resolve => { release = resolve; });
    const holdSecondPage = async route => {
      if (route.request().postDataJSON().p_after_id) await paused;
      await route.continue().catch(() => {});
    };
    await page.route(path, holdSecondPage);
    const exportButton = page.getByRole('button', { name: '응답 CSV 내려받기', exact: true });
    try {
      await exportButton.click();
      await expect(page.getByRole('status').filter({ hasText: 'CSV 준비 중 · 1건 처리' })).toBeVisible();
      await page.getByRole('button', { name: '준비 취소', exact: true }).click();
      await expect(page.getByRole('status').filter({ hasText: 'CSV 준비를 취소했어요.' })).toBeVisible();
    } finally {
      release();
      await page.unroute(path, holdSecondPage);
    }
    const [download] = await Promise.all([page.waitForEvent('download'), exportButton.click()]);
    expect(download.suggestedFilename().replaceAll(' ', '_')).toBe(`${title.replaceAll(' ', '_')}-응답.csv`);
    const csv = await readFile(await download.path(), 'utf8');
    expect(csv.startsWith('\uFEFF"응답 ID","제출 시각"')).toBeTruthy();
    expect(csv.trimEnd().split('\r\n')).toHaveLength(2);
    expect(csv).toContain('"재방문"');
  });

  await test.step('다른 기기에서 같은 계정으로 저장된 비교 설정을 연다', async () => {
    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      const results = await mobile.newPage();
      await results.clock.install();
      await results.goto('/auth');
      await results.getByLabel('이메일', { exact: true }).fill(email);
      await results.getByLabel('비밀번호', { exact: true }).fill(password);
      await results.getByRole('button', { name: '로그인', exact: true }).click();
      await expect(results.getByRole('link', { name: '새 설문 만들기' }).first()).toBeVisible();
      await results.goto(page.url());
      await expect(results.getByRole('combobox', { name: '그룹을 나눌 질문' })
        .locator('option:checked')).toHaveText('방문 유형은 무엇인가요?');
      await expect(results.getByRole('combobox', { name: '비교할 질문' })
        .locator('option:checked')).toHaveText('이번 방문에 얼마나 만족하셨나요?');

      const period = results.getByRole('combobox', { name: '분석 기간' });
      const path = '**/rest/v1/rpc/get_survey_result_summary';
      const delayed = await delayResultQuery(results, path, () => period.selectOption('week'));
      const retry = results.waitForRequest(path);
      await results.getByRole('button', { name: '다시 불러오기', exact: true }).click();
      expect((await retry).postDataJSON()).toEqual(delayed.postDataJSON());
      await expect(period).toHaveValue('week');
      await expect(results.getByRole('region', { name: '응답 기간 필터' }).getByRole('status')).toContainText('응답 1건');
    } finally {
      await mobile.close();
    }
  });

  await test.step('새 응답이 들어와도 보던 목록을 이어서 탐색한다', async () => {
    const surveyId = shareUrl.pathname.split('/').at(-1);
    const { data: questions, error } = await client.from('questions').select('id, options').eq('survey_id', surveyId);
    expect(error).toBeNull();
    async function addResponse() {
      const receipt = await client.rpc('submit_survey_response_once', {
        p_survey_id: surveyId,
        p_answers: questions.map(question => ({ question_id: question.id, value: question.options[0] })),
        p_submission_key: randomUUID(),
      });
      expect(receipt.error).toBeNull();
      return receipt.data;
    }
    for (let i = 0; i < 20; i++) await addResponse();

    async function loadRows(action) {
      const response = page.waitForResponse(result => {
        const url = new URL(result.url());
        return url.pathname === '/rest/v1/responses' && url.searchParams.get('limit') === '21';
      });
      await action();
      const result = await response;
      expect(result.ok()).toBeTruthy();
      return (await result.json()).map(row => row.id);
    }
    const first = await loadRows(() => page.getByRole('link', { name: '개별 응답 보기' }).click());
    expect(first).toHaveLength(21);
    const nextPage = page.getByRole('button', { name: '다음', exact: true });
    await expect(nextPage).toBeVisible();
    const newest = await addResponse();
    await delayResultQuery(page, '**/rest/v1/answers?*', () => nextPage.click());
    expect(await loadRows(() => page.getByRole('button', { name: '다시 불러오기', exact: true }).click())).toEqual([first.at(-1)]);
    expect(await loadRows(() => page.getByRole('button', { name: '이전', exact: true }).click())).toEqual(first);
    const refreshed = await loadRows(() => page.getByRole('button', { name: '목록 새로고침' }).click());
    expect(refreshed[0]).toBe(newest);
  });

  await test.step('응답 수 한도와 마감 시각이 각각 공개 접수를 차단한다', async () => {
    const surveyId = shareUrl.pathname.split('/').at(-1);
    const { data: questions } = await client.from('questions').select('id, options').eq('survey_id', surveyId);
    const submit = () => client.rpc('submit_survey_response_once', {
      p_survey_id: surveyId,
      p_answers: questions.map(question => ({ question_id: question.id, value: question.options[0] })),
      p_submission_key: randomUUID(),
    });
    const save = page.getByRole('button', { name: '변경 내용 저장', exact: true });
    const max = page.getByLabel('최대 응답 수');
    const deadline = page.getByLabel('마감 시각 (한국 시간)');
    await page.getByRole('link', { name: '설문 편집' }).click();
    await expect(page.getByRole('button', { name: '1번 질문 복제', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: '1번 질문 순서 변경', exact: true })).toBeEnabled();
    await max.fill('22');
    await save.click();
    await expect(page.getByText('설문과 질문을 저장했어요.', { exact: true })).toBeVisible();
    await expect(page.getByText('응답 수 도달', { exact: true })).toBeVisible();
    expect((await submit()).error?.code).toBe('42501');
    const guest = await browser.newContext();
    try {
      const closed = await guest.newPage();
      await closed.goto(shareUrl.href);
      await expect(closed.getByRole('heading', { name: '현재 응답을 받지 않아요' })).toBeVisible();
    } finally {
      await guest.close();
    }

    await max.fill('');
    await deadline.fill('2026-01-01T12:00');
    await save.click();
    await expect(page.getByText('설문과 질문을 저장했어요.', { exact: true })).toBeVisible();
    const { data: stored } = await client.from('surveys').select('closes_at, max_responses').eq('id', surveyId).single();
    expect(stored.max_responses).toBeNull();
    expect(new Date(stored.closes_at).toISOString()).toBe('2026-01-01T03:00:00.000Z');
    expect((await submit()).error?.code).toBe('42501');
    await expect(page.getByText('시간 마감', { exact: true })).toBeVisible();

    const counted = await client.from('surveys').select('responses(count)').eq('id', surveyId).single();
    expect(counted.error).toBeNull();
    expect(counted.data.responses).toEqual([{ count: 22 }]);

    await page.getByRole('link', { name: '내 설문', exact: true }).first().click();
    const search = page.getByRole('searchbox', { name: '설문 검색' });
    const closedFilter = page.getByRole('button', { name: '수집 마감', exact: true });
    await search.fill(title);
    await closedFilter.click();
    const surveyRow = page.getByRole('article').filter({ hasText: title });
    await expect(surveyRow.getByText('시간 마감', { exact: true })).toBeVisible();
    await surveyRow.getByRole('link', { name: `${title} 수정` }).click();

    await test.step('편집 화면에서 돌아오거나 새로고침해도 설문 목록의 검색과 필터를 복원한다', async () => {
      await page.getByRole('link', { name: '목록으로 돌아가기' }).click();
      await expect(search).toHaveValue(title);
      await expect(closedFilter).toHaveAttribute('aria-pressed', 'true');
      await page.reload();
      await expect(search).toHaveValue(title);
      await expect(closedFilter).toHaveAttribute('aria-pressed', 'true');
      await expect(surveyRow).toBeVisible();

      const trash = page.getByRole('link', { name: '휴지통', exact: true });
      const back = page.getByRole('link', { name: '내 설문으로', exact: true });
      await trash.click();
      await expect(search).toHaveValue('');
      await search.fill('휴지통 검색 확인');
      await back.click();
      await expect(search).toHaveValue(title);
      await expect(closedFilter).toHaveAttribute('aria-pressed', 'true');
      await trash.click();
      await expect(search).toHaveValue('휴지통 검색 확인');
      await back.click();
      await expect(page).toHaveURL(url => url.pathname === '/surveys' && !url.searchParams.has('view'));
      await expect(search).toHaveValue(title);
      await expect(surveyRow).toBeVisible();

      const noMatch = '검색에 일치하지 않는 설문 이름';
      await search.fill(noMatch);
      await expect(search).toHaveValue(noMatch);
      await expect(page.getByRole('heading', { name: '검색 결과가 없어요' })).toBeVisible();
      await page.getByRole('button', { name: '필터 초기화' }).click();
      await expect(search).toHaveValue('');
      await expect(page.getByRole('button', { name: '전체', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await surveyRow.getByRole('link', { name: `${title} 수정` }).click();
    });

    await deadline.fill('');
    await save.click();
    await expect(page.getByText('수집 중', { exact: true })).toBeVisible();
    expect((await submit()).error).toBeNull();
    await page.getByRole('button', { name: '응답 수집 마감', exact: true }).click();
    await expect(page.getByText('수동 마감', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '응답 수집 재개', exact: true }).click();
    await expect(page.getByText('수집 중', { exact: true })).toBeVisible();
  });
});
