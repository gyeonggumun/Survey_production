import test from 'node:test';
import assert from 'node:assert/strict';
import { getRequiredProgress } from './requiredProgress.js';

const questions = [
  { id: 'memo', type: 'text', required: false },
  { id: 'channel', type: 'single', required: true },
  { id: 'reason', type: 'text', required: true },
  { id: 'topics', type: 'multiple', required: true },
];

test('필수 답변만 세고 공백과 빈 복수 선택은 질문 순서대로 누락 처리한다', () => {
  const { total, completed, missingIds } = getRequiredProgress(questions, {
    memo: '선택 질문 답변', channel: '검색', reason: '  ', topics: [],
  });
  assert.equal(total, 3);
  assert.equal(completed, 1);
  assert.deepEqual([...missingIds], ['reason', 'topics']);
});

test('복원된 답변을 즉시 반영하고 마지막 선택을 해제하면 완료 수가 줄어든다', () => {
  const answers = { channel: '검색', reason: '편리해요', topics: ['가격', '기능'] };
  assert.equal(getRequiredProgress(questions, answers).completed, 3);
  assert.equal(getRequiredProgress(questions, { ...answers, topics: [] }).completed, 2);
});

test('필수 질문이 없는 설문은 입력 없이 제출할 수 있다', () => {
  assert.deepEqual(getRequiredProgress([questions[0]], {}), { total: 0, completed: 0, missingIds: new Set() });
});
