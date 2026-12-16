import { branchState } from './questionConditions.js';

const storageKey = surveyId => `moa:response:v1:${surveyId}`;

export function responseDraftEntries(questions, answers) {
  return Object.fromEntries(questions.filter(q => answers[q.id]?.length).map(q => [
    q.id, { prompt: q.prompt, type: q.type, value: answers[q.id] },
  ]));
}

export function restoreResponseDraft(surveyId, questions, inMemoryDraft) {
  let saved = inMemoryDraft;
  if (!saved) {
    try { saved = JSON.parse(sessionStorage.getItem(storageKey(surveyId))); } catch { /* Start with empty answers. */ }
  }
  const restored = Object.fromEntries(questions.map(question => {
    const previous = saved?.[question.id];
    const value = previous?.prompt === question.prompt && previous.type === question.type ? previous.value : null;
    const options = Array.isArray(question.options) ? question.options : [];
    if (question.type === 'multiple') {
      return [question.id, Array.isArray(value) ? options.filter(option => value.includes(option)) : []];
    }
    if (question.type === 'single') return [question.id, options.includes(value) ? value : ''];
    return [question.id, typeof value === 'string' ? value.slice(0, 5000) : ''];
  }));
  return branchState(questions, restored).values;
}

export function saveResponseDraft(surveyId, questions, answers) {
  try {
    const entries = responseDraftEntries(questions, answers);
    if (Object.keys(entries).length) sessionStorage.setItem(storageKey(surveyId), JSON.stringify(entries));
    else sessionStorage.removeItem(storageKey(surveyId));
    return true;
  } catch {
    return false;
  }
}
