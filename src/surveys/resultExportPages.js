import { loadResultRows, RESULT_FUNCTION_MISSING } from './resultCompatibility.js';

export async function* readResultExportPages(client, scope, signal, questionIds) {
  let cursor = null;

  while (true) {
    signal.throwIfAborted();
    const { data, error } = await client.rpc('get_survey_export_rows', {
      ...scope,
      p_after_time: cursor?.submitted_at ?? null,
      p_after_id: cursor?.id ?? null,
      p_question_ids: questionIds ?? null,
    }).abortSignal(signal);
    signal.throwIfAborted();

    if (error?.code === RESULT_FUNCTION_MISSING && !cursor) {
      yield await loadResultRows(client, scope, signal, questionIds);
      return;
    }
    if (error) throw error;
    if (!data.length) return;

    const responses = data.map(({ id, submitted_at }) => ({ id, submitted_at }));
    cursor = responses.at(-1);
    yield { responses, answers: data.flatMap(row => row.answers) };
  }
}
