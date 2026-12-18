import { getSafeReturnPath } from './authRedirect.js';

export const googlePath = '/auth/google';
const storageKey = 'moa:google-login';

function returnPath(location) {
  const target = getSafeReturnPath(location);
  if (target === '/' || !/^\/(?:surveys|results|admin)(?:\/|$)/.test(target.pathname)) return '/';
  return target.pathname + target.search;
}

export function beginGoogleLogin(location) {
  const target = returnPath(location);
  sessionStorage.setItem(storageKey, JSON.stringify({ target, start: true }));
  // 이 경로에서만 PKCE를 사용하고 이메일 인증 흐름은 그대로 유지한다.
  window.location.assign(googlePath);
}

export async function handleGoogleLogin(auth, location, storage) {
  const pending = JSON.parse(storage.getItem(storageKey));
  storage.removeItem(storageKey);
  const failed = '/auth?google=failed';
  if (!pending || !auth) return failed;
  const params = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.slice(1));
  const error = params.get('error') || hash.get('error');
  if (error) return error === 'access_denied' ? '/auth?google=cancelled' : failed;

  if (pending.start && !location.search && !location.hash) {
    const result = await auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: location.origin + googlePath,
        skipBrowserRedirect: true,
        queryParams: { prompt: 'select_account' },
      },
    });
    if (result.error || !result.data?.url) return failed;
    storage.setItem(storageKey, JSON.stringify({ target: pending.target, start: false }));
    return result.data.url;
  }

  const code = params.get('code');
  if (pending.start || !code) return failed;
  const { data, error: exchangeError } = await auth.exchangeCodeForSession(code);
  if (exchangeError || !data?.session) return failed;
  const url = new URL(pending.target, location.origin);
  if (url.origin !== location.origin) return '/';
  return returnPath({ state: { from: url } });
}
