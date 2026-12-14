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

export async function loadAnalysisPlan(client, owner, survey, signal) {
  const query = client.from('survey_analysis_plans')
    .select('basis_question_id, target_question_id').eq('survey_id', survey);
  if (signal) query.abortSignal(signal);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  if (!data) return readPlan(owner, survey);
  return data.basis_question_id
    ? { basisId: data.basis_question_id, targetId: data.target_question_id }
    : null;
}
