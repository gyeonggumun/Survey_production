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
