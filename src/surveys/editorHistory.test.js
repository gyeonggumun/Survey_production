import test from 'node:test';
import assert from 'node:assert/strict';
import { editorHistory, editorValues, startHistory } from './editorHistory.js';

const edit = (state, patch, group, at) => editorHistory(state, { type: 'edit', patch, group, at });
const undo = state => editorHistory(state, { type: 'undo' });
const redo = state => editorHistory(state, { type: 'redo' });

test('같은 항목의 연속 입력만 합치고 입력 간격과 항목이 바뀌면 단계를 나눈다', () => {
  let state = edit(startHistory(), { title: '설' }, 'title', 100);
  state = edit(state, { title: '설문' }, 'title', 250);
  state = edit(state, { title: '설문 조사' }, 'title', 1500);
  state = edit(state, { description: '안내' }, 'description', 1510);
  assert.equal(state.past.length, 3);
  assert.equal(undo(state).present.description, '');
  assert.equal(undo(undo(state)).present.title, '설문');
  assert.equal(undo(undo(undo(state))).present.title, '');
  assert.equal(redo(undo(state)).present.description, '안내');
});

test('백업 복원, 질문 이동과 삭제를 각각 되돌리고 다른 수정 후 다시 실행 기록을 지운다', () => {
  const questions = [{ id: 'a' }, { id: 'b' }];
  const imported = editorValues({ questions, plan: { basisId: 'a', targetId: 'b' }, limits: { maximum: '25' } });
  const restored = edit(startHistory(), imported);
  const reordered = edit(restored, { questions: [...questions].reverse() });
  const deleted = edit(reordered, { questions: [questions[1]] });
  assert.deepEqual(undo(deleted).present, reordered.present);
  assert.deepEqual(undo(undo(deleted)).present, imported);
  assert.deepEqual(undo(restored).present, editorValues());
  const changed = edit(undo(deleted), { maximum: '50' });
  assert.equal(redo(changed), changed);
  assert.equal(undo(changed).present.maximum, '25');
});

test('최근 50단계만 보관하고 저장, 불러오기, 변경사항 폐기 시 기존 기록을 비운다', () => {
  let state = startHistory();
  for (let i = 1; i <= 55; i++) state = edit(state, { title: String(i) });
  assert.equal(state.past.length, 50);
  for (let i = 0; i < 50; i++) state = undo(state);
  assert.equal(state.present.title, '5');
  assert.equal(undo(state), state);
  const reset = editorHistory(redo(state), { type: 'reset', draft: { title: '저장본' } });
  assert.equal(reset.present.title, '저장본');
  assert.equal(undo(reset), reset);
  assert.equal(redo(reset), reset);
});
