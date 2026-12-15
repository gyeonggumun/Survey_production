import test from 'node:test';
import assert from 'node:assert/strict';
import { clearEditorDraft, editorDraftKey, hasLockedQuestionChanges, readEditorBackup, readEditorDraft, storeEditorDraft } from './editorDraft.js';
import { restoreResponseDraft, saveResponseDraft } from './responseDraft.js';
import { readPendingSubmission, storePendingSubmission } from './pendingSubmission.js';

function useStorage(t, name) {
  const data = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value: {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else delete globalThis[name];
  });
}

test('미확인 제출은 설문별로 같은 키와 원래 답변을 복구하고 접수 후 지운다', t => {
  useStorage(t, 'sessionStorage');
  const request = { key: crypto.randomUUID(), answers: [{ question_id: 'memo', value: '첫 답변' }] };
  storePendingSubmission('first', request);
  const restored = readPendingSubmission('first');
  assert.deepEqual(restored, request);
  assert.equal(readPendingSubmission('second'), null);
  storePendingSubmission('first', null);
  assert.equal(readPendingSubmission('first'), null);
});

const backup = {
  title: '방문 조사', description: '안내',
  questions: [
    { id: 'a', type: 'multiple', prompt: '방문 목적', required: true, options: ['식사', '쇼핑'] },
    { id: 'b', type: 'text', prompt: '', required: false, options: [] },
  ],
  plan: { basisId: 'a', targetId: 'b' },
  limits: { closesAt: '2027-01-02T15:30', maximum: '500' },
};

test('백업을 새 질문 ID로 복원하고 비교 설정과 수집 조건만 이어받는다', async () => {
  const file = new File([JSON.stringify({ ...backup, id: 'old', status: 'published', responses: ['제외'] })], '백업.json');
  let next = 0;
  const restored = await readEditorBackup(file, () => String(++next));
  assert.deepEqual(restored, {
    ...backup, questions: backup.questions.map((item, index) => ({ ...item, id: String(index + 1) })),
    plan: { basisId: '1', targetId: '2' },
  });
});

test('손상되거나 너무 큰 파일, 잘못 연결된 질문과 수집 조건은 복원하지 않는다', async () => {
  const restore = value => readEditorBackup(new File([JSON.stringify({ ...backup, ...value })], '편집본.json'), () => 'new');
  await assert.rejects(readEditorBackup(new File(['{'], '편집본.json')), /JSON 형식/);
  await assert.rejects(readEditorBackup({ name: '편집본.json', size: 2097153 }), /2MB/);
  await assert.rejects(restore({ questions: [backup.questions[0], backup.questions[0]] }), /2번 질문/);
  await assert.rejects(restore({ questions: Array(101).fill(backup.questions[0]) }), /100개/);
  await assert.rejects(restore({ questions: [{ ...backup.questions[0], options: [false] }] }), /질문 형식/);
  await assert.rejects(restore({ plan: { basisId: 'a', targetId: 'missing' } }), /비교 설정/);
  await assert.rejects(restore({ limits: { closesAt: '2027-02-29T00:00' } }), /마감 시각/);
  await assert.rejects(restore({ limits: { maximum: '1000001' } }), /최대 응답/);
});

test('편집 초안은 계정과 설문별로 복구하고 저장한 버전만 지운다', t => {
  useStorage(t, 'localStorage');
  const key = editorDraftKey('alice', null);
  const base = JSON.stringify({ title: '', description: '', questions: [], plan: null });
  const snapshot = JSON.stringify({ ...JSON.parse(base), title: '고객 만족도' });
  assert.equal(storeEditorDraft(key, { base, snapshot, at: 123 }), 'browser');
  assert.equal(readEditorDraft(editorDraftKey('bob', null)), null);
  assert.equal(readEditorDraft(editorDraftKey('alice', 'existing')), null);
  clearEditorDraft(key, base);
  assert.equal(readEditorDraft(key).draft.title, '고객 만족도');
  clearEditorDraft(key, snapshot);
  assert.equal(readEditorDraft(key), null);
});

test('저장소 용량이 부족하면 실제 복구 가능한 위치를 알리고 오래된 탭 버전을 건너뛴다', t => {
  useStorage(t, 'sessionStorage');
  useStorage(t, 'localStorage');
  const key = editorDraftKey('alice', 'survey');
  const base = JSON.stringify({ title: '처음', description: '', questions: [] });
  const record = title => ({ base, snapshot: JSON.stringify({ ...JSON.parse(base), title }), at: 1 });
  const full = () => { throw new Error('quota'); };
  const write = localStorage.setItem;
  localStorage.setItem = full;
  assert.equal(storeEditorDraft(key, record('탭만 성공')), 'tab');
  assert.equal(readEditorDraft(key).storage, 'tab');
  sessionStorage.setItem = full;
  assert.equal(storeEditorDraft(key, record('둘 다 실패')), null);
  assert.equal(readEditorDraft(key).draft.title, '탭만 성공');
  localStorage.setItem = write;
  assert.equal(storeEditorDraft(key, record('브라우저만 성공')), 'browser');
  assert.equal(readEditorDraft(key).draft.title, '브라우저만 성공');
  assert.equal(readEditorDraft(key).storage, 'browser');
});

test('응답이 들어온 설문에서 순서만 바뀐 편집본과 질문이 바뀐 편집본을 구분한다', () => {
  const first = { id: 'a', type: 'single', prompt: '선택', required: true, options: ['예', '아니요'] };
  const second = { ...first, id: 'b' };
  const current = [first, second];
  assert.equal(hasLockedQuestionChanges(current, [second, first]), false);
  assert.equal(hasLockedQuestionChanges(current, [second]), true);
  assert.equal(hasLockedQuestionChanges(current, [{ ...first, options: ['네', '아니요'] }, second]), true);
});

test('다른 탭이 공유 초안을 갱신해도 현재 탭의 편집본부터 복구한다', t => {
  useStorage(t, 'sessionStorage');
  useStorage(t, 'localStorage');
  const key = editorDraftKey('alice', 'survey');
  const base = JSON.stringify({ title: '최초', description: '', questions: [], plan: null });
  const snapshot = JSON.stringify({ ...JSON.parse(base), title: '내 탭' });
  const other = JSON.stringify({ ...JSON.parse(base), title: '다른 탭' });
  storeEditorDraft(key, { base, snapshot, at: 1 });
  localStorage.setItem(key, JSON.stringify({ base, snapshot: other, at: 2 }));
  assert.equal(readEditorDraft(key).snapshot, snapshot);
  assert.equal(readEditorDraft(key).storage, 'tab');
  clearEditorDraft(key, snapshot);
  assert.equal(readEditorDraft(key).snapshot, other);
});

test('응답은 현재 질문과 선택지에 맞게 복구하고 제출 후 비운다', t => {
  useStorage(t, 'sessionStorage');
  const questions = [
    { id: '1', type: 'text', prompt: '의견' },
    { id: '2', type: 'single', prompt: '방문 이유', options: ['A', 'B'] },
    { id: '3', type: 'multiple', prompt: '관심 분야', options: ['C', 'D'] },
  ];
  const answers = { 1: '좋아요', 2: 'A', 3: ['C', 'D'] };
  const empty = { 1: '', 2: '', 3: [] };
  assert.equal(saveResponseDraft('first', questions, answers), true);
  assert.deepEqual(restoreResponseDraft('first', questions), answers);
  assert.deepEqual(restoreResponseDraft('second', questions), empty);
  assert.deepEqual(restoreResponseDraft('first', [
    { ...questions[0], prompt: '새 질문' }, { ...questions[1], options: ['B'] },
    { ...questions[2], options: ['C'] },
  ]), { 1: '', 2: '', 3: ['C'] });
  saveResponseDraft('first', [], {});
  assert.deepEqual(restoreResponseDraft('first', questions), empty);
});
