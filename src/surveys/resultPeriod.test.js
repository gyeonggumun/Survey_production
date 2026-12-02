import assert from 'node:assert/strict';
import test from 'node:test';
import { filterResults, presetPeriod, trendBuckets } from './resultPeriod.js';

const responses = ['2026-10-30T23:59', '2026-11-01T00:00', '2026-11-01T23:59', 'invalid']
  .map((submitted_at, id) => ({ id, submitted_at }));
const answers = responses.map(({ id }) => ({ response_id: id }));

test('기간 양 끝의 응답과 해당 답변만 포함하고 전체 기간은 원본을 유지한다', () => {
  assert.deepEqual(filterResults(responses, answers, '2026-11-01', '2026-11-01'), {
    responses: responses.slice(1, 3), answers: answers.slice(1, 3),
  });
  assert.deepEqual(filterResults(responses, answers, '', ''), { responses, answers });
  assert.deepEqual(filterResults(responses, answers, '2027-01-01', '2027-01-02'), { responses: [], answers: [] });
});

test('프리셋은 오늘을 포함하고 추이는 월 경계와 빈 날짜를 보존한다', () => {
  const today = new Date(2026, 10, 1, 8);
  assert.deepEqual(presetPeriod('week', today), { start: '2026-10-26', end: '2026-11-01' });
  assert.deepEqual(presetPeriod('month', today), { start: '2026-11-01', end: '2026-11-01' });
  assert.deepEqual(trendBuckets(responses, '2026-10-26', '2026-11-01').map(day => day.count), [0,0,0,0,1,0,2]);
  const buckets = trendBuckets(responses, '2026-01-01', '2026-12-31');
  assert.ok(buckets.length <= 31);
  assert.equal(buckets[0].start, '2026-01-01');
  assert.equal(buckets.at(-1).end, '2026-12-31');
  assert.equal(buckets.reduce((sum, bucket) => sum + bucket.count, 0), 3);
});
