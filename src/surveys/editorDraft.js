import { resolvePlan } from './analysisPlan.js';
import { conditionError, copyCondition } from './questionConditions.js';

export const editorDraftKey = (owner, survey) => owner ? `moa:editor:v1:${owner}:${survey ?? 'new'}` : null;

function parseSnapshot(snapshot) {
  const draft = JSON.parse(snapshot);
  if (typeof draft?.title !== 'string' || typeof draft.description !== 'string' ||
      !Array.isArray(draft.questions) || !draft.questions.every(q =>
        typeof q?.id === 'string' && typeof q.prompt === 'string' &&
        ['single', 'multiple', 'text'].includes(q.type) && typeof q.required === 'boolean' &&
        Array.isArray(q.options) && q.options.every(option => typeof option === 'string'))) return null;
  return draft;
}

export async function readEditorBackup(file, createId) {
  if (!/\.json$/i.test(file.name)) throw new Error('JSON 백업 파일을 선택해 주세요.');
  if (file.size > 2 * 1024 * 1024) throw new Error('2MB 이하의 백업 파일을 선택해 주세요.');
  let draft;
  try {
    draft = parseSnapshot(await file.text());
  } catch {
    throw new Error('파일을 읽을 수 없어요. JSON 형식을 확인해 주세요.');
  }
  if (!draft) throw new Error('모아 설문 편집본의 제목, 설명과 질문 형식을 확인해 주세요.');
  if (draft.title.length > 120 || draft.description.length > 500 || draft.questions.length > 100) {
    throw new Error('제목 120자, 설명 500자, 질문 100개까지 복원할 수 있어요.');
  }
  if (draft.questions.reduce((sum, question) => sum + question.options.length, 0) > 5000) {
    throw new Error('편집기에서 한 번에 복원할 수 있는 선택지는 총 5,000개까지예요.');
  }
  const { closesAt = '', maximum = '' } = draft.limits ?? {};
  if ((draft.limits != null && (typeof draft.limits !== 'object' || Array.isArray(draft.limits))) ||
      typeof closesAt !== 'string' || typeof maximum !== 'string' ||
      (closesAt && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(closesAt) ||
        !Number.isFinite(Date.parse(closesAt + 'Z')) || new Date(closesAt + 'Z').toISOString().slice(0, 16) !== closesAt)) ||
      (maximum && (!/^\d+$/.test(maximum) || Number(maximum) < 1 || Number(maximum) > 1000000))) {
    throw new Error('백업의 마감 시각과 최대 응답 수를 확인해 주세요.');
  }
  // 원본 설문의 질문 ID와 연결을 끊고, 비교 설정만 새 질문 ID에 맞춰 옮깁니다.
  const ids = new Map();
  const issue = conditionError(draft.questions);
  if (issue) throw new Error(issue);
  const questions = draft.questions.map(({ id, prompt, type, required, options, display_if }, index) => {
    if (!id.trim() || ids.has(id) || prompt.length > 300 || options.some(option => option.length > 120)) {
      throw new Error(`${index + 1}번 질문의 ID, 질문 내용과 선택지를 확인해 주세요.`);
    }
    ids.set(id, createId());
    return { id: ids.get(id), prompt, type, required, options, ...copyCondition(display_if, ids) };
  });
  const plan = resolvePlan(draft.questions, draft.plan);
  if (draft.plan != null && !plan) throw new Error('비교 설정에 연결된 질문을 확인해 주세요.');
  return {
    title: draft.title, description: draft.description, questions, limits: { closesAt, maximum },
    plan: plan && { basisId: ids.get(plan.basisId), targetId: ids.get(plan.targetId) },
  };
}

function readFrom(storage, key) {
  try {
    const record = JSON.parse(globalThis[storage].getItem(key));
    if (!record || !Number.isFinite(record.at) || !parseSnapshot(record.base)) return null;
    const draft = parseSnapshot(record.snapshot);
    return draft ? { ...record, draft } : null;
  } catch {
    return null;
  }
}

export function readEditorDraft(key) {
  const tab = readFrom('sessionStorage', key);
  const browser = readFrom('localStorage', key);
  const record = tab ?? browser;
  if (!record) return null;
  return { ...record, storage: record.snapshot === browser?.snapshot ? 'browser' : 'tab' };
}

export function storeEditorDraft(key, record) {
  const value = JSON.stringify(record);
  let tab = false;
  try {
    sessionStorage.setItem(key, value);
    tab = true;
  } catch { /* 브라우저 저장소에도 저장을 시도합니다. */ }
  try {
    localStorage.setItem(key, value);
  } catch {
    return tab ? 'tab' : null;
  }
  if (!tab) {
    // 용량 부족 등으로 갱신하지 못한 탭의 이전 버전이 최신본을 가리지 않게 합니다.
    try { sessionStorage.removeItem(key); } catch { /* 탭 저장소 접근 제한 */ }
  }
  return 'browser';
}

export function hasLockedQuestionChanges(current, draft) {
  if (current.length !== draft.length) return true;
  const byId = new Map(current.map(question => [question.id, question]));
  return draft.some(question => {
    const original = byId.get(question.id);
    return !original || original.type !== question.type || original.prompt !== question.prompt ||
      original.display_if?.question_id !== question.display_if?.question_id ||
      original.display_if?.option !== question.display_if?.option ||
      original.required !== question.required || JSON.stringify(original.options) !== JSON.stringify(question.options);
  });
}

export function clearEditorDraft(key, snapshot) {
  for (const storage of ['sessionStorage', 'localStorage']) {
    try {
      const target = globalThis[storage];
      if (JSON.parse(target.getItem(key))?.snapshot === snapshot) target.removeItem(key);
    } catch { /* Storage may be disabled. */ }
  }
}
