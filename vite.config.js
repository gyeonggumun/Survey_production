import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { selectSupabaseConfig } from './scripts/supabase-build-config.mjs';

export default defineConfig(({ command, mode }) => {
  const vercelEnv = process.env.VERCEL_ENV ?? process.env.VITE_VERCEL_ENV;
  if (mode === 'vercel' && !vercelEnv) {
    throw new Error('Vercel 시스템 환경 변수를 활성화해 배포 대상을 확인해 주세요.');
  }
  const target = command === 'build' && (vercelEnv === 'production' || vercelEnv === 'preview')
    ? vercelEnv : 'development';
  const connection = selectSupabaseConfig(loadEnv(mode, process.cwd(), 'VITE_'), target);
  if (target === 'preview' && !connection.url) {
    console.warn('Preview용 테스트 DB가 설정되지 않아 계정 없이 체험할 수 있는 화면만 활성화합니다.');
  }

  return {
    plugins: [react()],
    define: { __SUPABASE_CONFIG__: JSON.stringify(connection) },
  };
});
