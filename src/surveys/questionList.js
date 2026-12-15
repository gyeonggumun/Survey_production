export const questionLimit = 100;

export function duplicateQuestion(questions, index, id) {
  const original = questions[index];
  if (!original || questions.length >= questionLimit) return questions;
  const { prompt, type, required, options } = original;
  const copy = { id, prompt, type, required, options: [...options] };
  return [...questions.slice(0, index + 1), copy, ...questions.slice(index + 1)];
}
