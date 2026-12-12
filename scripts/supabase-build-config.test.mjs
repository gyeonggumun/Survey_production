import assert from 'node:assert/strict';
import test from 'node:test';
import { selectSupabaseConfig } from './supabase-build-config.mjs';

const productionUrl = 'https://blhxyoloslthrdpiwfks.supabase.co';
const previewUrl = 'https://survey-testing.supabase.co';
const localUrl = 'http://127.0.0.1:55321';
const key = 'sb_publishable_test_key';
const env = (url, browserKey = key) => ({ VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: browserKey });

test('운영 배포에 운영 프로젝트와 공개 키가 필요하다', () => {
  assert.deepEqual(selectSupabaseConfig(env(`${productionUrl}/`), 'production'), { target: 'production', url: productionUrl, key });
  assert.throws(() => selectSupabaseConfig(env(previewUrl), 'production'), /운영 배포/);
  assert.throws(() => selectSupabaseConfig(env(productionUrl, ''), 'production'), /공개 키/);
});

test('로컬 및 Preview에 운영 프로젝트 정보가 주입돼도 연결을 만들지 않는다', () => {
  for (const target of ['development', 'preview']) {
    assert.deepEqual(selectSupabaseConfig(env(productionUrl), target), { target });
    assert.deepEqual(selectSupabaseConfig(env(`${productionUrl}./`), target), { target });
    assert.deepEqual(selectSupabaseConfig({}, target), { target });
  }
});

test('로컬 CLI와 별도의 Preview 프로젝트를 공개 키로 연결한다', () => {
  const anonKey = `header.${Buffer.from('{"role":"anon"}').toString('base64url')}.signature`;
  assert.deepEqual(selectSupabaseConfig(env(localUrl, anonKey), 'development'), { target: 'development', url: localUrl, key: anonKey });
  assert.deepEqual(selectSupabaseConfig(env(previewUrl), 'preview'), { target: 'preview', url: previewUrl, key });
  assert.deepEqual(selectSupabaseConfig(env(localUrl), 'preview'), { target: 'preview' });
});

test('서버용 키를 브라우저 설정에 포함하지 않는다', () => {
  const serviceRoleKey = `header.${Buffer.from('{"role":"service_role"}').toString('base64url')}.signature`;
  assert.deepEqual(selectSupabaseConfig(env(previewUrl, 'sb_secret_test'), 'preview'), { target: 'preview' });
  assert.throws(() => selectSupabaseConfig(env(productionUrl, serviceRoleKey), 'production'), /공개 키/);
});
