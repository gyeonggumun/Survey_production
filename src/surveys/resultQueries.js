import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { resultPeriodBounds } from './resultPeriod.js';
import { loadCompatibleResult, RESULT_FUNCTION_MISSING } from './resultCompatibility.js';
import { readResultExportPages } from './resultExportPages.js';

export { TEXT_ANSWERS_PER_PAGE } from './resultCompatibility.js';

export function resultScope(surveyId, start, end) {
  const bounds = start && end ? resultPeriodBounds(start, end) : null;
  return { p_survey_id: surveyId, p_from: bounds?.from ?? null, p_before: bounds?.before ?? null };
}

export function useResultRpc(name, args) {
  const query = args ? JSON.stringify(args) : null;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!query) return undefined;
    const controller = new AbortController();
    async function load() {
      const params = JSON.parse(query);
      const { data, error } = await supabase.rpc(name, params).abortSignal(controller.signal);
      if (error && error.code !== RESULT_FUNCTION_MISSING) throw error;
      const report = error?.code === RESULT_FUNCTION_MISSING
        ? await loadCompatibleResult(supabase, name, params, controller.signal)
        : data;
      if (!controller.signal.aborted) setResult({ name, query, attempt, data: report, failed: report === null });
    }
    load().catch(() => {
      if (!controller.signal.aborted) setResult({ name, query, attempt, failed: true });
    });
    return () => controller.abort();
  }, [name, query, attempt]);

  const current = result?.name === name && result.query === query && result.attempt === attempt ? result : null;
  return { data: current?.data, failed: current?.failed, loading: Boolean(query && !current), retry: () => setAttempt(value => value + 1) };
}

export async function loadResultExport(scope, signal, questionIds) {
  const responses = [];
  const answers = [];
  for await (const page of readResultExportPages(supabase, scope, signal, questionIds)) {
    for (const response of page.responses) responses.push(response);
    for (const answer of page.answers) answers.push(answer);
  }
  return { responses, answers };
}

export function summarizeCounts(question, stats) {
  const total = stats?.total ?? 0;
  const counts = stats?.counts ?? {};
  const options = (question.options ?? []).map(label => {
    const count = Object.hasOwn(counts, label) ? counts[label] : 0;
    return { label, count, percentage: total ? Math.round(100 * count / total) : 0 };
  });
  return { ...question, total, options };
}
