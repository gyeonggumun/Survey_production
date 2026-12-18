import { test, expect } from '@playwright/test';

const googleButton = page => page.getByRole('button', { name: 'Google로 계속하기' });

test('Google 설정이 없거나 조회 실패 시 이메일 인증을 유지한다', async ({ page }) => {
  for (const status of [200, 503]) {
    await page.route('**/auth/v1/settings', route => route.fulfill({
      status, json: { external: { google: false } },
    }), { times: 1 });
    await Promise.all([page.waitForResponse('**/auth/v1/settings'), page.goto('/auth')]);
    await expect(page.getByLabel('이메일', { exact: true })).toBeEnabled();
    await expect(googleButton(page)).toHaveCount(0);
  }
});

test('가입 메일 발송이 제한되면 사용 가능한 가입 방법을 안내한다', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.route('**/auth/v1/signup*', route => route.fulfill({
    status: 403, json: { code: 403, error_code: 'email_address_not_authorized', msg: 'restricted' },
  }));
  for (const google of [true, false]) {
    await page.route('**/auth/v1/settings', route => route.fulfill({
      json: { external: { google } },
    }), { times: 1 });
    await Promise.all([page.waitForResponse('**/auth/v1/settings'), page.goto('/auth?mode=signup')]);
    await expect(googleButton(page)).toHaveCount(google ? 1 : 0);
    await expect(page.getByText(/확인 메일의 링크를 열면 완료돼요.*Google로 가입하면/)).toHaveCount(google ? 1 : 0);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.getByLabel('이메일', { exact: true }).fill('signup@example.com');
    await page.getByLabel('비밀번호', { exact: true }).fill('Testing!1234');
    await page.getByLabel('비밀번호 확인', { exact: true }).fill('Testing!1234');
    await page.getByRole('button', { name: '계정 만들기' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('인증 메일을 보낼 수 없어요');
    await expect(alert).toContainText(google ? 'Google로 계속하기' : '계정 도움말');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});

test('Google 인증을 취소하면 오류 원문과 인증 정보를 지우고 다시 로그인할 수 있다', async ({ page, baseURL }) => {
  await page.route('**/auth/v1/settings', route => route.fulfill({ json: { external: { google: true } } }));
  await page.route('**/auth/v1/authorize*', route => route.fulfill({
    status: 302, headers: { location: baseURL + '/auth/google#error=access_denied&error_description=private' },
  }));
  await page.goto('/auth?mode=signup');
  // 회원가입에서 시작한 뒤 로그인 화면에서 재시도할 때도 계정 선택을 요청한다.
  for (let attempt = 0; attempt < 2; attempt++) {
    const authorization = page.waitForRequest('**/auth/v1/authorize*');
    await googleButton(page).click();
    expect(new URL((await authorization).url()).searchParams.get('prompt')).toBe('select_account');
    await expect(page).toHaveURL(baseURL + '/auth?google=cancelled');
    await expect(page.getByRole('alert')).toContainText('Google 로그인을 취소했어요');
    await expect(googleButton(page)).toBeEnabled();
  }
  await page.getByRole('button', { name: '비밀번호를 잊으셨나요?' }).click();
  await expect(googleButton(page)).toHaveCount(0);
});

test('Google 로그인은 PKCE를 사용하고 요청한 설문 목록으로 돌아간다', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const user = { id: 'a4eb5044-969a-4504-b173-2a0c825cc4af', email: 'mock@example.com', user_metadata: {}, app_metadata: {} };
  await page.route('**/auth/v1/settings', route => route.fulfill({ json: { external: { google: true } } }));
  await page.route('**/auth/v1/authorize*', route => route.fulfill({
    status: 302, headers: { location: baseURL + '/auth/google?code=example' },
  }));
  await page.route('**/auth/v1/user', route => route.fulfill({ json: user }));
  await page.route('**/rest/v1/**', route => route.fulfill({ json: [] }));
  const exchanges = [];
  await page.route('**/auth/v1/token*', route => {
    exchanges.push(route.request().postDataJSON());
    return route.fulfill({ json: { user, access_token: 'mock', refresh_token: 'mock', token_type: 'bearer', expires_in: 3600 } });
  });
  await page.goto('/surveys?filter=draft');
  await expect(googleButton(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const authorization = page.waitForRequest('**/auth/v1/authorize*');
  await googleButton(page).click();
  const params = new URL((await authorization).url()).searchParams;
  expect(params.get('provider')).toBe('google');
  expect(params.get('prompt')).toBe('select_account');
  expect(params.get('redirect_to')).toBe(baseURL + '/auth/google');
  expect(params.get('code_challenge_method')?.toLowerCase()).toBe('s256');
  await expect(page).toHaveURL(baseURL + '/surveys?filter=draft');
  expect(exchanges).toHaveLength(1);
  expect(exchanges[0].auth_code).toBe('example');
  expect(exchanges[0].code_verifier).toBeTruthy();
});
