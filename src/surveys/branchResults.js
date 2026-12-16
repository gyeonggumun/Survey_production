const percent = new Intl.NumberFormat('ko-KR', { style: 'percent', maximumFractionDigits: 1 });

export function summarizeBranches(questions, report) {
  const rows = new Map();
  const positions = new Map();
  for (const [index, question] of questions.entries()) {
    positions.set(question.id, index + 1);
    const rule = question.display_if;
    if (!rule) continue;

    // 숨긴 답변은 저장되지 않고 복수 선택지의 중복도 금지되어, 직전 조건의 선택 수가 표시 수와 같다.
    const counts = report.questions[rule.question_id]?.counts ?? {};
    const shown = Object.hasOwn(counts, rule.option) ? counts[rule.option] : 0;
    const answered = report.questions[question.id]?.total ?? 0;
    const parent = rows.get(rule.question_id);
    const step = `${positions.get(rule.question_id)}번 ‘${rule.option}’`;
    rows.set(question.id, {
      number: index + 1, prompt: question.prompt,
      path: parent ? `${parent.path} → ${step}` : step,
      shown, answered, skipped: report.count - shown, missing: shown - answered,
      rate: shown ? percent.format(answered / shown) : '—',
    });
  }
  return rows;
}
