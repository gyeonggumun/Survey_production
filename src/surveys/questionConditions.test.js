import test from 'node:test';
import assert from 'node:assert/strict';
import { branchState, conditionError } from './questionConditions.js';
import { readEditorBackup, hasLockedQuestionChanges } from './editorDraft.js';
import { createSurveyCopyPayload } from './surveyCopy.js';
import { duplicateQuestion } from './questionList.js';
import { restoreResponseDraft, responseDraftEntries } from './responseDraft.js';
import { getRequiredProgress } from './requiredProgress.js';

const questions = [
  { id: 'a', prompt: '방문', type: 'single', options: ['예', '아니요'], required: true },
  { id: 'b', prompt: '이용', type: 'multiple', options: ['매장', '포장'], required: true,
    display_if: { question_id: 'a', option: '예' } },
  { id: 'c', prompt: '의견', type: 'text', options: [], required: true,
    display_if: { question_id: 'b', option: '매장' } },
];
const all = { a: '예', b: ['포장', '매장'], c: '의견입니다' };

test('앞 질문이 숨겨지면 연결된 하위 답변도 필수 검사와 임시 복원에서 빠진다', () => {
  assert.equal(conditionError(questions), '');
  assert.equal(branchState(questions, {}).visible.length, 1);
  assert.equal(branchState(questions, all).visible.length, 3);
  assert.equal(branchState(questions, { ...all, b: ['포장'] }).visible.length, 2);
  const stale = { ...all, a: '아니요' };
  const { visible, values } = branchState(questions, stale);
  assert.deepEqual(values, { a: '아니요' });
  assert.equal(getRequiredProgress(visible, values).total, 1);
  assert.deepEqual(restoreResponseDraft('id', questions, responseDraftEntries(questions, stale)), values);
});

test('앞에 없는 질문이나 유효하지 않은 선택지는 기준으로 지정할 수 없다', () => {
  assert.ok(conditionError([...questions].reverse()));
  assert.ok(conditionError([{ ...questions[0], options: ['그렇다'] }, ...questions.slice(1)]));
  assert.ok(conditionError([{ ...questions[0], type: 'text' }, ...questions.slice(1)]));
  assert.equal(hasLockedQuestionChanges(questions, [questions[0], { ...questions[1], display_if: null }, questions[2]]), true);
});

test('질문 복제는 같은 기준을 유지하고 설문 복제 및 백업 복원은 새 질문을 연결한다', async () => {
  assert.deepEqual(duplicateQuestion(questions, 1, 'extra')[2].display_if, questions[1].display_if);
  const survey = { title: '조건부 설문', description: '', questions };
  let id = 0;
  const next = () => String(++id);
  const copy = createSurveyCopyPayload(survey, questions, next).p_questions;
  const imported = await readEditorBackup(new File([JSON.stringify(survey)], 'test.json'), next);
  for (const rows of [copy, imported.questions]) {
    assert.equal(rows[1].display_if.question_id, rows[0].id);
    assert.equal(rows[2].display_if.question_id, rows[1].id);
    assert.equal(conditionError(rows), '');
  }
});
