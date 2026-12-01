export function getRequiredProgress(questions, answers) {
  const required = questions.filter(question => question.required);
  const missingIds = new Set();
  for (const question of required) {
    const value = answers[question.id];
    const answered = question.type === 'multiple'
      ? Array.isArray(value) && value.length > 0
      : typeof value === 'string' && value.trim().length > 0;
    if (!answered) missingIds.add(question.id);
  }
  return { total: required.length, completed: required.length - missingIds.size, missingIds };
}
