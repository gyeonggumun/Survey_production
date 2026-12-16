import test from 'node:test';
import assert from 'node:assert/strict';
import { createSurveyVisit } from './surveyVisit.js';

test('같은 탭에서 방문을 재사용하고 질문별로 입력을 묶어, 접수 성공 후 방문 키를 비운다', async t => {
  const storage = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
    else delete globalThis.sessionStorage;
  });
  const calls = [];
  const client = { rpc(name, params) { calls.push(params); } };
  const first = createSurveyVisit(client, 'survey');
  await first.open();
  await first.edit('a');
  await first.edit('a');
  const next = createSurveyVisit(client, 'survey');
  await next.open();
  await next.edit('b');
  await next.complete('receipt-key');
  await next.complete('receipt-key');
  assert.deepEqual(calls.map(c => c.p_step), [0, 1, 0, 2, 2]);
  assert.equal(new Set(calls.map(c => c.p_visit_id)).size, 1);
  assert.equal(storage.size, 0);
  assert.deepEqual(calls[1], { p_survey_id: 'survey', p_visit_id: calls[0].p_visit_id,
    p_step: 1, p_question_id: 'a', p_submission_key: null });
  assert.equal(calls.at(-1).p_submission_key, 'receipt-key');
  await createSurveyVisit(client, 'survey').open();
  assert.notEqual(calls.at(-1).p_visit_id, calls[0].p_visit_id);
});

test('통계 연결과 저장소가 없어도 입력과 제출 흐름에 오류를 전달하지 않는다', async () => {
  const visit = createSurveyVisit({ rpc() { throw new Error('offline'); } }, 'survey');
  await visit.open();
  await visit.edit('question');
  await visit.complete('submission');
});
