export function resolvePlan(questions, plan) {
  if (!plan) return null;
  const basis = questions.find(q => q.id === plan.basisId && ['single', 'multiple'].includes(q.type));
  const target = questions.find(q => q.id === plan.targetId && q.id !== basis?.id);
  return basis && target ? { basisId: basis.id, targetId: target.id } : null;
}

const storageKey = (owner, survey) => `moa:analysis:v1:${owner}:${survey}`;

export function readPlan(owner, survey) {
  try {
    return JSON.parse(localStorage.getItem(storageKey(owner, survey)));
  } catch {
    return null;
  }
}

export function rememberPlan(owner, survey, plan) {
  try {
    if (plan) localStorage.setItem(storageKey(owner, survey), JSON.stringify(plan));
    else localStorage.removeItem(storageKey(owner, survey));
    return true;
  } catch {
    return false;
  }
}
