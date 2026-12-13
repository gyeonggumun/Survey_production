import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { readLocalAuthLink } from './local-auth-mail.js';

test('이메일로 가입을 확인하고 재설정 링크로 새 비밀번호를 사용한다', async ({ page, browser, request }) => {
  const id = randomUUID();
  const email = `auth-${id}@example.com`;
  const password = `Test!9a${id}`;
  const replacement = `New!9a${id}`;

  await page.goto('/auth?mode=signup');
  await page.getByLabel('이메일', { exact: true }).fill(email);
  await page.getByLabel('비밀번호', { exact: true }).fill(password);
  await page.getByLabel('비밀번호 확인', { exact: true }).fill(password);
  await page.getByRole('button', { name: '계정 만들기' }).click();
  await expect(page.getByRole('status').filter({ hasText: '가입 요청을 받았어요' })).toBeVisible();
  await page.getByRole('button', { name: '가입 확인 메일 다시 받기' }).click();
  await expect(page.getByRole('button', { name: /초 뒤에 다시 요청할 수 있어요/ })).toBeDisabled();

  await page.goto(await readLocalAuthLink(request, email, 'signup'));
  await expect(page.getByRole('link', { name: '새 설문 만들기' }).first()).toBeVisible();
  await page.goto('/admin');
  await expect(page.getByRole('alert')).toHaveText('운영 지표를 볼 수 있는 계정이 아닙니다.');
  await expect(page.getByRole('button', { name: '운영 점검', exact: true })).toHaveCount(0);
  await page.goto('/reset-password');
  await expect(page.getByRole('button', { name: '비밀번호 변경하기' })).toHaveCount(0);
  await page.getByRole('link', { name: '새 재설정 링크 요청' }).click();
  await page.getByLabel('이메일', { exact: true }).fill(email);
  await page.getByRole('button', { name: '재설정 링크 보내기' }).click();
  await expect(page.getByRole('status').filter({ hasText: '재설정 링크를 보냈어요' })).toBeVisible();

  const otherBrowser = await browser.newContext();
  try {
    const reset = await otherBrowser.newPage();
    await reset.goto(await readLocalAuthLink(request, email, 'recovery'));
    await expect(reset).toHaveURL(url => url.pathname === '/reset-password' && url.hash === '');
    await reset.getByLabel('비밀번호', { exact: true }).fill(replacement);
    await reset.getByLabel('비밀번호 확인', { exact: true }).fill(replacement);
    await reset.getByRole('button', { name: '비밀번호 변경하기' }).click();
    await expect(reset.getByRole('link', { name: '새 설문 만들기' }).first()).toBeVisible();
  } finally {
    await otherBrowser.close();
  }

  const newLogin = await browser.newContext();
  try {
    const login = await newLogin.newPage();
    await login.goto('/auth');
    await login.getByLabel('이메일', { exact: true }).fill(email);
    await login.getByLabel('비밀번호', { exact: true }).fill(replacement);
    await login.getByRole('button', { name: '로그인', exact: true }).click();
    await expect(login.getByRole('link', { name: '새 설문 만들기' }).first()).toBeVisible();
  } finally {
    await newLogin.close();
  }
});
