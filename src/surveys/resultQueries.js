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

// 한 화면의 연속 조회에도 하나의 제한 시간을 적용합니다.
export function runResultQuery(load, onFailure) {
  const controller = new AbortController();
  const { signal } = controller;
  const timeout = window.setTimeout(() => {
    controller.abort();
    onFailure('조회 시간이 길어지고 있어요. 인터넷 연결을 확인한 뒤 다시 불러와 주세요.');
  }, 15_000);
  load(signal).catch(() => {
    if (!signal.aborted) onFailure();
  }).finally(() => window.clearTimeout(timeout));
  return () => {
    window.clearTimeout(timeout);
    controller.abort();
  };
}

export function useResultRpc(name, args) {
  const query = args ? JSON.stringify(args) : null;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!query) return undefined;
    async function load(signal) {
      const params = JSON.parse(query);
      const { data, error } = await supabase.rpc(name, params).abortSignal(signal);
      if (signal.aborted) return;
      // 미제출 방문은 기존 응답 내역으로 복원할 수 없다.
      if (error && (error.code !== RESULT_FUNCTION_MISSING || name === 'get_survey_participation')) throw error;
      const report = error?.code === RESULT_FUNCTION_MISSING
        ? await loadCompatibleResult(supabase, name, params, signal)
        : data;
      if (!signal.aborted) setResult({ name, query, attempt, data: report, failed: report === null });
    }
    return runResultQuery(load, timeoutMessage =>
      setResult({ name, query, attempt, failed: true, timeoutMessage }));
  }, [name, query, attempt]);

  const current = result?.name === name && result.query === query && result.attempt === attempt ? result : null;
  return { data: current?.data, failed: current?.failed, timeoutMessage: current?.timeoutMessage,
    loading: Boolean(query && !current), retry: () => setAttempt(value => value + 1) };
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
