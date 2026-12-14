import { expect, test } from '@playwright/test';

test('로그인 없이 도움말을 읽고 계정 복구 화면을 연다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('link', { name: '가입 없이 체험하기' }).click();
  await expect(page.getByRole('heading', { name: /설문에 답하고/ })).toBeVisible();
  await page.getByRole('link', { name: '소개로 돌아가기' }).click();
  await page.getByRole('link', { name: '도움말', exact: true }).click();
  await expect(page.getByRole('heading', { name: '모아 설문 도움말' })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await page.getByRole('navigation', { name: '도움말 항목' }).getByRole('link', { name: '응답 확인·삭제' }).click();
  await expect(page.getByRole('heading', { name: '응답 확인·삭제' })).toBeFocused();
  await expect(page.getByRole('link', { name: '응답 데이터 안내' })).toHaveAttribute('href', '/response-data');

  await page.getByRole('link', { name: '가입 확인 메일 다시 받기' }).click();
  await expect(page.getByRole('heading', { name: '가입 확인 메일을 다시 보내요' })).toBeVisible();
  await page.getByRole('link', { name: '계정 도움말' }).click();
  await expect(page).toHaveURL(/\/help#account$/);
  await expect(page.getByRole('heading', { name: '계정과 로그인' })).toBeFocused();
  await page.getByRole('link', { name: '비밀번호 재설정 요청' }).click();
  await expect(page.getByRole('heading', { name: '비밀번호를 다시 설정해요' })).toBeVisible();
});
