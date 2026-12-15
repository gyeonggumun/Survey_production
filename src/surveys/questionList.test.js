import test from 'node:test';
import assert from 'node:assert/strict';
import { duplicateQuestion, questionLimit } from './questionList.js';

const original = { id: 'a', type: 'multiple', prompt: '관심 분야', required: false, options: ['음악', '미술'] };
const questions = [original, { ...original, id: 'b' }, { ...original, id: 'c' }];

test('복제본은 원본 바로 다음에 독립된 ID와 선택지로 추가한다', () => {
  const copy = duplicateQuestion(questions, 0, 'copy');
  assert.deepEqual(copy.map(q => q.id), ['a', 'copy', 'b', 'c']);
  assert.deepEqual(copy[1], { ...original, id: 'copy' });
  assert.notEqual(copy[1].options, original.options);
  assert.equal(questions.length, 3);
});

test('질문이 100개이거나 복제 대상이 없으면 추가하지 않는다', () => {
  const full = Array(questionLimit).fill(original);
  assert.equal(duplicateQuestion(full, 0, 'copy'), full);
  assert.equal(duplicateQuestion([], 0, 'copy').length, 0);
});
