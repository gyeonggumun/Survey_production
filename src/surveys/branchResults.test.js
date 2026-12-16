import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeBranches } from './branchResults.js';

const questions = [
  { id: 'a', type: 'multiple' },
  { id: 'b', prompt: '평가', type: 'single', display_if: { question_id: 'a', option: '방문' } },
  { id: 'c', prompt: '이유', type: 'text', display_if: { question_id: 'b', option: '불만족' } },
  { id: 'd', prompt: '배송', type: 'multiple', display_if: { question_id: 'a', option: '배달' } },
];

test('복수 선택으로 겹치는 경로와 연속 조건을 선택한 기간의 표시 건수로 집계한다', () => {
  const rows = summarizeBranches(questions, { count: 10, allCount: 100, questions: {
    a: { total: 9, counts: { 방문: 8, 배달: 6 } },
    b: { total: 6, counts: { 불만족: 3, 만족: 3 } },
    c: { total: 2 },
    d: { total: 5, counts: { 빠름: 4, 친절: 3 } },
  } });
  assert.equal(rows.size, 3);
  assert.equal(rows.get('b').rate, '75%');
  assert.deepEqual(rows.get('c'), {
    number: 3, prompt: '이유', path: '1번 ‘방문’ → 2번 ‘불만족’',
    shown: 3, answered: 2, missing: 1, skipped: 7, rate: '66.7%',
  });
  assert.equal(rows.get('d').rate, '83.3%');
});

test('표시되지 않은 질문과 표시 후 전원 미응답을 구분한다', () => {
  const rows = summarizeBranches(questions, { count: 4, questions: { a: { counts: { 방문: 2 } } } });
  assert.equal(rows.get('b').rate, '0%');
  assert.equal(rows.get('b').missing, 2);
  assert.equal(rows.get('c').rate, '—');
  assert.equal(rows.get('c').missing, 0);
  assert.equal(rows.get('c').skipped, 4);
});

test('조건이 없는 설문은 경로가 없고 객체 속성명인 선택지도 실제 건수만 사용한다', () => {
  const report = { count: 2, questions: {} };
  assert.equal(summarizeBranches([questions[0]], report).size, 0);
  const rows = summarizeBranches([questions[0], { id: 'e', display_if: { question_id: 'a', option: 'constructor' } }], report);
  assert.equal(rows.get('e').shown, 0);
});
