export function conditionChoices(question) {
  if (!question || !['single', 'multiple'].includes(question.type)) return [];
  return [...new Set(question.options.map(value => value.trim()).filter(Boolean))];
}

export function conditionError(questions) {
  const previous = new Map();
  for (const [index, question] of questions.entries()) {
    const rule = question.display_if;
    if (rule != null && !conditionChoices(previous.get(rule.question_id)).includes(rule.option)) {
      return `${index + 1}번 질문의 표시 조건을 확인해 주세요. 앞에 있는 객관식 질문과 선택지만 사용할 수 있어요.`;
    }
    previous.set(question.id, question);
  }
  return '';
}

export function copyCondition(rule, ids) {
  return rule ? { display_if: { question_id: ids.get(rule.question_id), option: rule.option } } : {};
}

// 앞에서 실제로 표시한 질문의 답변만 후속 질문의 조건으로 사용합니다.
export function branchState(questions, answers) {
  const visible = [];
  const values = {};
  for (const question of questions) {
    const rule = question.display_if;
    if (rule) {
      const source = values[rule.question_id];
      if (!(Array.isArray(source) ? source.includes(rule.option) : source === rule.option)) continue;
    }
    visible.push(question);
    if (answers[question.id] !== undefined) values[question.id] = answers[question.id];
  }
  return { visible, values };
}
