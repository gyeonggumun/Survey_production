const storageKey = surveyId => `moa:submission:v1:${surveyId}`;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function readPendingSubmission(surveyId) {
  try {
    const pending = JSON.parse(sessionStorage.getItem(storageKey(surveyId)));
    return uuid.test(pending?.key) && Array.isArray(pending.answers) ? pending : null;
  } catch { return null; }
}

export function storePendingSubmission(surveyId, pending) {
  try {
    if (pending) sessionStorage.setItem(storageKey(surveyId), JSON.stringify(pending));
    else sessionStorage.removeItem(storageKey(surveyId));
    return true;
  } catch { return false; }
}
