import assert from 'node:assert/strict';
import test from 'node:test';
import { GET } from '../api/service-status.js';
import { summarizeCheckRuns, unavailableStatus } from '../src/lib/serviceStatus.js';

const now = Date.parse('2026-12-12T12:00:00Z');
const run = {
  id: 42, head_branch: 'main', event: 'schedule', status: 'completed', conclusion: 'success', updated_at: '2026-12-12T10:00:00Z',
};

test('취소된 점검이나 Preview 기록을 빼고 최근 완료 결과를 선택한다', () => {
  const runs = [
    { ...run, id: 43, conclusion: 'cancelled', updated_at: '2026-12-12T11:45:00Z' },
    { ...run, id: 44, head_branch: 'codex/preview', updated_at: '2026-12-12T11:59:00Z' },
    run,
    { ...run, id: 41, conclusion: 'timed_out', updated_at: '2026-12-12T11:00:00Z' },
  ];
  assert.deepEqual(summarizeCheckRuns(runs, now), { state: 'failed', runId: 41, checkedAt: '2026-12-12T11:00:00.000Z' });
  assert.equal(summarizeCheckRuns([run], now).state, 'passed');
});

test('30시간이 지난 기록과 유효한 기록이 없는 경우를 구분한다', () => {
  assert.equal(summarizeCheckRuns([{ ...run, updated_at: '2026-12-11T06:00:00Z' }], now).state, 'stale');
  assert.deepEqual(summarizeCheckRuns([{ ...run, updated_at: 'invalid' }], now), unavailableStatus);
});

test('GitHub 조회 실패 시 확인 불가 결과를 짧게 캐시한다', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }));
  const response = await GET();
  assert.deepEqual(await response.json(), unavailableStatus);
  assert.equal(response.headers.get('Vercel-CDN-Cache-Control'), 'max-age=30');
});
