import { createClient } from '@supabase/supabase-js';
import { googlePath } from '../auth/googleAuth.js';

const { target, url, key } = __SUPABASE_CONFIG__;

export const isSupabaseConfigured = Boolean(url && key);
export const isProductionDeployment = target === 'production';
export const isPreviewDeployment = target === 'preview';

// 연결 정보가 없을 때도 UI 미리보기는 실행할 수 있도록 클라이언트 생성을 미룹니다.
export const supabase = isSupabaseConfigured
  ? createClient(url, key, window.location.pathname === googlePath
    ? { auth: { flowType: 'pkce', detectSessionInUrl: false } } : undefined)
  : null;

export async function googleLoginEnabled(signal) {
  if (!isSupabaseConfigured) return false;
  const response = await fetch(new URL('/auth/v1/settings', url), {
    headers: { apikey: key }, signal, redirect: 'error', cache: 'no-store',
  });
  return response.ok && (await response.json()).external?.google === true;
}
