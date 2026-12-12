import { expect, test } from '@playwright/test';

test('비로그인 사용자가 홈에서 점검 결과와 조회 실패 안내를 확인한다', async ({ page }) => {
  const endpoint = '**/api/service-status';
  await page.route(endpoint, route => route.fulfill({
    json: { state: 'failed', checkedAt: '2026-12-12T00:17:00.000Z', runId: 42 },
  }));
  await page.goto('/');
  await page.getByRole('link', { name: '서비스 상태', exact: true }).click();
  await expect(page.getByRole('heading', { name: '최근 자동 점검 실패' })).toBeVisible();
  await expect(page.locator('time')).toHaveAttribute('datetime', '2026-12-12T00:17:00.000Z');
  await expect(page.getByRole('link', { name: 'GitHub 점검 기록 보기' })).toHaveAttribute('href', /\/actions\/runs\/42$/);

  await page.unroute(endpoint);
  await page.route(endpoint, route => route.fulfill({ status: 503 }));
  await page.reload();
  await expect(page.getByRole('heading', { name: '점검 결과를 확인할 수 없어요' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'GitHub 점검 기록 보기' })).toHaveAttribute('href', /\/actions\/workflows\/production-smoke\.yml$/);
});
