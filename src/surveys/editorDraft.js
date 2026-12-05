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
  return readFrom('sessionStorage', key) ?? readFrom('localStorage', key);
}

export function storeEditorDraft(key, record) {
  const value = JSON.stringify(record);
  let stored = false;
  for (const storage of ['sessionStorage', 'localStorage']) {
    try {
      globalThis[storage].setItem(key, value);
      stored = true;
    } catch { /* Use the other storage when available. */ }
  }
  return stored;
}

export function clearEditorDraft(key, snapshot) {
  for (const storage of ['sessionStorage', 'localStorage']) {
    try {
      const target = globalThis[storage];
      if (JSON.parse(target.getItem(key))?.snapshot === snapshot) target.removeItem(key);
    } catch { /* Storage may be disabled. */ }
  }
}
