import test from 'node:test';
import assert from 'node:assert/strict';
import { compareGroups, submissionDays } from './groupAnalytics.js';

test('overlapping fields, missing groups and skipped target answers have distinct counts', () => {
  const responses = ['1','2','3'].map(id => ({ id }));
  const rows = compareGroups({ id: 'industry', options: ['교육','유통','금융'] },
    { id: 'want', type: 'multiple', options: ['지원','배송'] }, [
      { response_id: '1', question_id: 'industry', value: ['교육','유통','교육'] },
      { response_id: '2', question_id: 'industry', value: ['교육'] },
      { response_id: '1', question_id: 'want', value: ['지원','배송'] },
      { response_id: '3', question_id: 'want', value: ['지원'] },
    ], responses);
  assert.deepEqual(rows.map(row => [row.label, row.size, row.summary.total]), [
    ['교육', 2, 1], ['유통', 1, 1], ['금융', 0, 0], [null, 1, 1],
  ]);
  assert.deepEqual(rows[0].summary.options.map(option => option.percentage), [100,100]);
});

test('submission trend spans a month boundary and fills gaps', () => {
  const days = submissionDays(['2026-11-01T10:00','2026-10-30T11:00','2026-11-01T12:00','invalid']
    .map(submitted_at => ({ submitted_at })));
  assert.deepEqual(days.map(day => day.count), [0,0,0,0,1,0,2]);
});
