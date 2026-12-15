import test from 'node:test';
import assert from 'node:assert/strict';
import { duplicateQuestion, questionLimit, reorderQuestions } from './questionList.js';

const original = { id: 'a', type: 'multiple', prompt: '관심 분야', required: false, options: ['음악', '미술'] };
const questions = [original, { ...original, id: 'b' }, { ...original, id: 'c' }];

test('여러 칸을 이동해도 원래 질문과 나머지 순서를 보존하고 범위 밖 이동은 무시한다', () => {
  const moved = reorderQuestions(questions, 0, 2);
  assert.deepEqual(moved.map(q => q.id), ['b', 'c', 'a']);
  assert.equal(moved[2], original);
  assert.deepEqual(reorderQuestions(moved, 2, 0), questions);
  assert.equal(reorderQuestions(questions, 1, 1), questions);
  assert.equal(reorderQuestions(questions, 0, -1), questions);
  assert.equal(reorderQuestions(questions, 1, 3), questions);
});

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
