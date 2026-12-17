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

test('Google 인증을 취소하면 오류 원문과 인증 정보를 지우고 다시 로그인할 수 있다', async ({ page, baseURL }) => {
  await page.route('**/auth/v1/settings', route => route.fulfill({ json: { external: { google: true } } }));
  await page.route('**/auth/v1/authorize*', route => route.fulfill({
    status: 302, headers: { location: baseURL + '/auth/google#error=access_denied&error_description=private' },
  }));
  await page.goto('/auth?mode=signup');
  await googleButton(page).click();
  await expect(page).toHaveURL(baseURL + '/auth?google=cancelled');
  await expect(page.getByRole('alert')).toContainText('Google 로그인을 취소했어요');
  await expect(googleButton(page)).toBeEnabled();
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
  expect(params.get('redirect_to')).toBe(baseURL + '/auth/google');
  expect(params.get('code_challenge_method')?.toLowerCase()).toBe('s256');
  await expect(page).toHaveURL(baseURL + '/surveys?filter=draft');
  expect(exchanges).toHaveLength(1);
  expect(exchanges[0].auth_code).toBe('example');
  expect(exchanges[0].code_verifier).toBeTruthy();
});
