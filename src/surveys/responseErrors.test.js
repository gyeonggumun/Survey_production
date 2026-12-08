import test from 'node:test';
import assert from 'node:assert/strict';
import { submissionIssue } from './responseErrors.js';
import { responseDraftEntries, restoreResponseDraft } from './responseDraft.js';

test('서버가 답변을 거절하면 실패 원인에 맞는 다음 동작을 제공한다', () => {
  assert.equal(submissionIssue({ code: 'PT429' }).action, 'rate-limited');
  assert.equal(submissionIssue({ code: '22023' }).action, 'reload');
  const unavailable = submissionIssue({ code: 'PGRST202', message: 'missing submit_survey_response in schema cache' });
  assert.equal(unavailable.action, 'retry');
  assert.doesNotMatch(unavailable.message, /submit_survey_response|schema cache/);
  assert.match(submissionIssue(new TypeError('Failed to fetch')).message, /접수 여부/);
});

test('질문 재조회 후 탭 저장소 없이도 유효한 입력만 이어서 작성할 수 있다', () => {
  const questions = [
    { id: 'memo', prompt: '의견', type: 'text' },
    { id: 'type', prompt: '유형', type: 'multiple', options: ['A', 'B'] },
  ];
  const draft = responseDraftEntries(questions, { memo: '기존 의견', type: ['A', 'B'] });
  const updated = [questions[0], { ...questions[1], options: ['B', 'C'] }];
  assert.deepEqual(restoreResponseDraft('survey', updated, draft), { memo: '기존 의견', type: ['B'] });
});
