import { createClient } from '@supabase/supabase-js';

const { target, url, key } = __SUPABASE_CONFIG__;

export const isSupabaseConfigured = Boolean(url && key);
export const isProductionDeployment = target === 'production';
export const isPreviewDeployment = target === 'preview';

// 연결 정보가 없을 때도 UI 미리보기는 실행할 수 있도록 클라이언트 생성을 미룹니다.
export const supabase = isSupabaseConfigured
  ? createClient(url, key)
  : null;
