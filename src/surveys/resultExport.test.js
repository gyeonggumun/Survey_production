import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGroupCsv, buildResponsesCsv } from './resultExport.js';
import { compareGroups } from './groupAnalytics.js';
import { filterResults } from './resultPeriod.js';

test('CSV keeps multiple selections, quotes and line breaks in their cells', () => {
  const csv = buildResponsesCsv(
    [{ id: 'q1', prompt: '좋아하는 기능' }, { id: 'q2', prompt: '의견' }],
    [{ id: 'r1', submitted_at: '2026-10-30T01:00:00Z' }],
    [{ response_id: 'r1', question_id: 'q1', value: ['설문, 작성', '결과'] },
      { response_id: 'r1', question_id: 'q2', value: '첫째 줄\n"둘째 줄"' }],
  );
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /"설문, 작성 \| 결과"/);
  assert.match(csv, /"첫째 줄\n""둘째 줄"""/);
});

test('CSV neutralizes formula-like respondent input', () => {
  const csv = buildResponsesCsv(
    [{ id: 'q1', prompt: '=위험한 제목' }],
    [{ id: 'r1', submitted_at: '' }],
    [{ response_id: 'r1', question_id: 'q1', value: '=SUM(1,2)' }],
  );
  assert.match(csv, /"1\. =위험한 제목"/);
  assert.match(csv, /"'=SUM\(1,2\)"/);
});

test('기간 내 그룹 집계의 분모와 비율이 CSV에서도 일치한다', () => {
  const basis = { id: 'group', prompt: '방문 유형', options: ['신규', '재방문'] };
  const target = { id: 'target', prompt: '선호', type: 'multiple', options: ['A', 'B'] };
  const data = filterResults([
    { id: 'old', submitted_at: '2026-11-30T18:00' }, { id: 'new', submitted_at: '2026-12-01T18:00' },
  ], [
    { response_id: 'old', question_id: 'target', value: ['A'] },
    { response_id: 'new', question_id: 'group', value: '신규' },
    { response_id: 'new', question_id: 'target', value: ['A', 'B'] },
  ], '2026-12-01', '2026-12-01');
  const csv = buildGroupCsv(basis, target, compareGroups(basis, target, data.answers, data.responses));
  assert.match(csv, /"신규","1","1","1","100","1","100"/);
  assert.match(csv, /"재방문","0","0","0","","0",""/);
  assert.doesNotMatch(csv, /분류 질문 미응답/);
});

test('의견 CSV는 분류 미응답과 빈 그룹을 유지하고 수식 형태의 의견을 이스케이프한다', () => {
  const basis = { id: 'group', prompt: '분야', options: ['교육'] };
  const target = { id: 'comment', type: 'text', prompt: '의견' };
  const groups = compareGroups(basis, target, [{ response_id: 'r1', question_id: 'comment', value: '=1+2' }], [{ id: 'r1' }]);
  const csv = buildGroupCsv(basis, target, groups);
  assert.match(csv, /"교육","0","0",""/);
  assert.match(csv, /"분류 질문 미응답","1","1","'=1\+2"/);
});
