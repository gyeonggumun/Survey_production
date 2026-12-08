import { compareGroups } from './groupAnalytics.js';
import { summarizeQuestion } from './resultAnalytics.js';
import { loadAllRows, loadAnswersForResponses } from './resultPagination.js';
import { localDateKey } from './resultPeriod.js';

export const RESULT_FUNCTION_MISSING = 'PGRST202';
export const TEXT_ANSWERS_PER_PAGE = 20;

export async function loadResultRows(client, scope, signal, questionIds) {
  const responses = await loadAllRows(() => {
    const query = client.from('responses').select('id, submitted_at')
      .eq('survey_id', scope.p_survey_id).eq('is_spam', false);
    if (scope.p_from) query.gte('submitted_at', scope.p_from).lt('submitted_at', scope.p_before);
    return query.order('submitted_at', { ascending: false }).order('id', { ascending: false }).abortSignal(signal);
  });
  const answers = await loadAnswersForResponses(client, responses.map(response => response.id), { signal, questionIds });
  return { responses, answers };
}

function aggregateQuestion(summary) {
  return {
    total: summary.total,
    counts: summary.type === 'text' ? {} : Object.fromEntries(summary.options.map(({ label, count }) => [label, count])),
  };
}

export async function loadCompatibleResult(client, name, args, signal) {
  const basisId = args.p_basis_id;
  const targetId = args.p_target_id ?? args.p_question_id;
  const questionIds = targetId ? [basisId, targetId].filter(Boolean) : undefined;
  const questionQuery = client.from('questions').select('id, type, options')
    .eq('survey_id', args.p_survey_id).abortSignal(signal);
  if (questionIds) questionQuery.in('id', questionIds);

  const [questionResult, { responses, answers }] = await Promise.all([
    questionQuery,
    loadResultRows(client, args, signal, questionIds),
  ]);
  if (questionResult.error) throw questionResult.error;
  const questions = questionResult.data ?? [];

  if (name === 'get_survey_result_summary') {
    let allCount = responses.length;
    if (args.p_from) {
      const { count, error } = await client.from('responses').select('id', { head: true, count: 'exact' })
        .eq('survey_id', args.p_survey_id).eq('is_spam', false).abortSignal(signal);
      if (error) throw error;
      allCount = count ?? allCount;
    }
    const days = {};
    for (const row of responses) {
      const date = localDateKey(row.submitted_at);
      if (date) days[date] = (days[date] ?? 0) + 1;
    }
    return {
      count: responses.length,
      allCount,
      days,
      recent: responses.slice(0, 10),
      questions: Object.fromEntries(questions.map(question => [
        question.id, aggregateQuestion(summarizeQuestion(question, answers, responses)),
      ])),
    };
  }

  const target = questions.find(question => question.id === targetId);
  const basis = questions.find(question => question.id === basisId);
  if (!target || (basisId && !basis)) return [];
  if (name === 'get_survey_group_summary') {
    return compareGroups(basis, target, answers, responses)
      .map(({ label, size, summary }) => ({ label, size, ...aggregateQuestion(summary) }));
  }

  const summary = basis
    ? compareGroups(basis, target, answers, responses).find(group => group.label === args.p_group)?.summary
    : summarizeQuestion(target, answers, responses);
  const byId = new Map((summary?.textAnswers ?? []).map(answer => [answer.id, answer]));
  return responses.filter(response => byId.has(response.id))
    .slice(args.p_offset, args.p_offset + TEXT_ANSWERS_PER_PAGE)
    .map(response => ({ ...response, value: byId.get(response.id).value }));
}
