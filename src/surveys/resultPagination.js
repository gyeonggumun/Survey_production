const ROW_BATCH_SIZE = 500;
const RESPONSE_ID_BATCH_SIZE = 40;

// Data API의 한 번에 반환하는 행 수와 관계없이 모든 페이지를 읽습니다.
export async function loadAllRows(makeQuery, batchSize = ROW_BATCH_SIZE) {
  const rows = [];
  for (let offset = 0; ;) {
    const { data, error, count } = await makeQuery().range(offset, offset + batchSize - 1);
    if (error) throw error;
    const page = data ?? [];
    rows.push(...page);
    if (!page.length || (typeof count === 'number' && rows.length >= count)) return rows;
    offset += page.length;
  }
}

export async function loadAnswersForResponses(client, responseIds, { signal, questionIds } = {}) {
  const answers = [];
  for (let index = 0; index < responseIds.length; index += RESPONSE_ID_BATCH_SIZE) {
    const ids = responseIds.slice(index, index + RESPONSE_ID_BATCH_SIZE);
    const rows = await loadAllRows(() => {
      const query = client.from('answers').select('response_id, question_id, value').in('response_id', ids);
      if (questionIds) query.in('question_id', questionIds);
      if (signal) query.abortSignal(signal);
      return query.order('response_id', { ascending: true }).order('question_id', { ascending: true });
    });
    answers.push(...rows);
  }
  return answers;
}
