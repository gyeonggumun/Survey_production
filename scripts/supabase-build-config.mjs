const productionHost = 'blhxyoloslthrdpiwfks.supabase.co';

function isBrowserKey(key) {
  if (key.startsWith('sb_publishable_')) return true;
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try {
    const payload = Buffer.from(parts[1], 'base64url').toString('utf8');
    return JSON.parse(payload).role === 'anon';
  } catch {
    return false;
  }
}

export function selectSupabaseConfig(env, target) {
  const key = env.VITE_SUPABASE_ANON_KEY?.trim() ?? '';
  let url;
  try {
    url = new URL(env.VITE_SUPABASE_URL?.trim());
  } catch {
    // 연결 정보 없이도 개발·Preview 빌드에서 공개 데모를 사용할 수 있습니다.
  }
  const hostname = url?.hostname.replace(/\.$/, '');
  const isProductionHost = hostname === productionHost;
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(hostname);
  const validUrl = url && !url.username && !url.password && url.href === `${url.origin}/`
    && (url.protocol === 'https:' || (loopback && url.protocol === 'http:'));

  if (target === 'production') {
    if (!validUrl || url.origin !== `https://${productionHost}` || !isBrowserKey(key)) {
      throw new Error('운영 배포에는 지정된 Supabase 프로젝트 URL과 브라우저용 공개 키가 필요합니다.');
    }
  } else if (!validUrl || isProductionHost || (target === 'preview' && loopback) || !isBrowserKey(key)) {
    return { target };
  }

  return { target, url: url.origin, key };
}
