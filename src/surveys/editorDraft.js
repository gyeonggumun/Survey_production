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

export function readEditorDraft(key) {
  try {
    const record = JSON.parse(localStorage.getItem(key));
    if (!record || !Number.isFinite(record.at) || !parseSnapshot(record.base)) return null;
    const draft = parseSnapshot(record.snapshot);
    return draft ? { ...record, draft } : null;
  } catch {
    return null;
  }
}

export function storeEditorDraft(key, record) {
  try {
    localStorage.setItem(key, JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

export function clearEditorDraft(key, snapshot) {
  try {
    if (JSON.parse(localStorage.getItem(key))?.snapshot === snapshot) localStorage.removeItem(key);
  } catch { /* Storage may be disabled. */ }
}
