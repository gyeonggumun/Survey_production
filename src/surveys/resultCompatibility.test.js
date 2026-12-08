import assert from 'node:assert/strict';
import test from 'node:test';
import { loadCompatibleResult, loadResultRows } from './resultCompatibility.js';

test('서버 함수 없이도 분석, 그룹 의견, CSV 원본에 같은 기간과 스팸 조건을 적용한다', async () => {
  const source = {
    questions: [
      { id: 'type', survey_id: 'survey', type: 'single', options: ['A', 'B'] },
      { id: 'text', survey_id: 'survey', type: 'text', options: [] },
    ],
    responses: [
      { id: 'included', survey_id: 'survey', is_spam: false, submitted_at: '2026-12-07T12:00:00Z' },
      { id: 'spam', survey_id: 'survey', is_spam: true, submitted_at: '2026-12-07T13:00:00Z' },
      { id: 'outside', survey_id: 'survey', is_spam: false, submitted_at: '2026-12-08T00:00:00Z' },
    ],
    answers: [
      { response_id: 'included', question_id: 'type', value: 'A' },
      { response_id: 'included', question_id: 'text', value: '포함된 의견' },
      { response_id: 'spam', question_id: 'text', value: '스팸' },
      { response_id: 'outside', question_id: 'text', value: '기간 밖' },
    ],
  };
  const client = {
    from(table) {
      let rows = source[table];
      let head = false;
      const query = {
        select(_, options) { head = Boolean(options?.head); return query; },
        eq(column, value) { rows = rows.filter(row => row[column] === value); return query; },
        gte(column, value) { rows = rows.filter(row => row[column] >= value); return query; },
        lt(column, value) { rows = rows.filter(row => row[column] < value); return query; },
        in(column, values) { rows = rows.filter(row => values.includes(row[column])); return query; },
        order() { return query; },
        abortSignal() { return query; },
        async range(start, end) { return { data: rows.slice(start, end + 1) }; },
        then(resolve) { return Promise.resolve(head ? { count: rows.length } : { data: rows }).then(resolve); },
      };
      return query;
    },
  };
  const signal = new AbortController().signal;
  const scope = { p_survey_id: 'survey', p_from: '2026-12-07T00:00:00Z', p_before: '2026-12-08T00:00:00Z' };
  const summary = await loadCompatibleResult(client, 'get_survey_result_summary', scope, signal);
  assert.equal(summary.count, 1);
  assert.equal(summary.allCount, 2);
  assert.deepEqual(summary.questions.type, { total: 1, counts: { A: 1, B: 0 } });
  assert.equal(summary.questions.text.total, 1);

  const groups = await loadCompatibleResult(client, 'get_survey_group_summary',
    { ...scope, p_basis_id: 'type', p_target_id: 'text' }, signal);
  assert.deepEqual(groups.map(({ size, total }) => [size, total]), [[1, 1], [0, 0]]);
  const text = await loadCompatibleResult(client, 'get_survey_text_answers',
    { ...scope, p_basis_id: 'type', p_question_id: 'text', p_group: 'A', p_offset: 0 }, signal);
  assert.deepEqual(text.map(({ value }) => value), ['포함된 의견']);
  const csv = await loadResultRows(client, scope, signal);
  assert.deepEqual(csv.responses.map(({ id }) => id), ['included']);
  assert.equal(csv.answers.length, 2);
});
