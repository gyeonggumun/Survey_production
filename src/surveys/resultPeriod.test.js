import assert from 'node:assert/strict';
import test from 'node:test';
import { filterResults, presetPeriod, readResultPeriod, resultPeriodBounds, trendBuckets, writeResultPeriod } from './resultPeriod.js';

const responses = ['2026-10-30T23:59', '2026-11-01T00:00', '2026-11-01T23:59', 'invalid']
  .map((submitted_at, id) => ({ id, submitted_at }));
const answers = responses.map(({ id }) => ({ response_id: id }));

test('URL은 프리셋과 직접 선택한 날짜를 복원하고 전체 기간으로 돌아가면 날짜를 지운다', () => {
  const today = new Date(2026, 10, 1, 8);
  const params = new URLSearchParams('period=week');
  assert.deepEqual(readResultPeriod(params, today), { preset: 'week', start: '2026-10-26', end: '2026-11-01', invalid: false });
  const custom = { start: '2026-10-31', end: '2026-11-01' };
  const next = writeResultPeriod(params, 'custom', custom);
  assert.deepEqual(readResultPeriod(new URLSearchParams(next.toString()), today), { preset: 'custom', ...custom, invalid: false });
  assert.equal(writeResultPeriod(next, 'all').toString(), '');
  assert.equal(readResultPeriod(new URLSearchParams('period=unknown'), today).preset, 'all');
});

test('잘못된 직접 선택 기간은 전체 기간으로 처리하지 않는다', () => {
  for (const range of ['start=2026-02-30&end=2026-03-04', 'start=2026-11-02&end=2026-11-01', 'end=2026-11-01']) {
    const period = readResultPeriod(new URLSearchParams(`period=custom&${range}`));
    assert.equal(period.preset, 'custom');
    assert.equal(period.invalid, true);
  }
});

test('DB 조회 범위가 현지 자정과 종료일 다음 자정으로 분석의 날짜 경계와 일치한다', () => {
  const { from, before } = resultPeriodBounds('2026-11-01', '2026-11-01');
  const rows = [-1, 0, Date.parse(before) - Date.parse(from) - 1, Date.parse(before) - Date.parse(from)]
    .map((offset, id) => ({ id, submitted_at: new Date(Date.parse(from) + offset).toISOString() }));
  assert.equal(from, new Date(2026, 10, 1).toISOString());
  assert.equal(before, new Date(2026, 10, 2).toISOString());
  assert.deepEqual(filterResults(rows, [], '2026-11-01', '2026-11-01').responses, rows.slice(1, 3));
});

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
