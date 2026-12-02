function csvCell(value) {
  const text = Array.isArray(value) ? value.join(' | ') : String(value ?? '');
  // 응답자가 입력한 값이 스프레드시트 수식으로 실행되지 않게 합니다.
  const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
}

function encodeCsv(rows) {
  return `\uFEFF${rows.map(row => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

export function buildResponsesCsv(questions, responses, answers) {
  const byResponse = new Map();
  for (const answer of answers) {
    if (!byResponse.has(answer.response_id)) byResponse.set(answer.response_id, new Map());
    byResponse.get(answer.response_id).set(answer.question_id, answer.value);
  }

  const rows = [
    ['응답 ID', '제출 시각', ...questions.map((question, index) => `${index + 1}. ${question.prompt}`)],
    ...responses.map((response) => [
      response.id,
      response.submitted_at ?? '',
      ...questions.map((question) => byResponse.get(response.id)?.get(question.id) ?? ''),
    ]),
  ];
  return encodeCsv(rows);
}

export function buildGroupCsv(basis, target, groups) {
  const headers = [basis.prompt, '그룹 인원', '유효 응답자'];
  const rows = [];
  if (target.type === 'text') {
    headers.push(target.prompt);
    for (const { label, size, summary } of groups) {
      const group = [label ?? '분류 질문 미응답', size, summary.total];
      if (!summary.total) rows.push([...group, '']);
      for (const answer of summary.textAnswers) rows.push([...group, answer.value]);
    }
  } else {
    for (const option of target.options) {
      headers.push(`${target.prompt} · ${option} (명)`, `${option} (%)`);
    }
    for (const { label, size, summary } of groups) {
      const values = summary.options.flatMap(option => [option.count, summary.total ? option.percentage : '']);
      rows.push([label ?? '분류 질문 미응답', size, summary.total, ...values]);
    }
  }
  return encodeCsv([headers, ...rows]);
}

export function downloadResponsesCsv(title, questions, responses, answers) {
  downloadCsv(title, '응답', buildResponsesCsv(questions, responses, answers));
}

export function downloadGroupCsv(title, start, end, basis, target, groups) {
  const period = start && end ? `${start}_${end}` : '전체기간';
  downloadCsv(title, `그룹비교-${period}`, buildGroupCsv(basis, target, groups));
}

function downloadCsv(title, suffix, csv) {
  const filename = `${(title.trim() || '설문').replace(/[\\/:*?"<>|\r\n]/g, '_').slice(0, 80)}-${suffix}.csv`;
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
