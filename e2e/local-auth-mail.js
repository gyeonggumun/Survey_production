import { expect } from '@playwright/test';

export async function readLocalAuthLink(request, email, type) {
  let link;
  await expect.poll(async () => {
    const response = await request.get('http://127.0.0.1:55324/view/latest.html', {
      params: { query: `to:${email}` },
    });
    if (!response.ok()) return false;
    const content = await response.text();
    for (const match of content.matchAll(/href=["'](http[^"']+)["']/gi)) {
      const url = new URL(match[1].replaceAll('&amp;', '&'));
      if (url.origin === 'http://127.0.0.1:55321' && url.pathname === '/auth/v1/verify' && url.searchParams.get('type') === type) {
        link = url.href;
        return true;
      }
    }
    return false;
  }, { message: `격리 환경에서 ${type} 인증 메일 수신` }).toBe(true);
  return link;
}
