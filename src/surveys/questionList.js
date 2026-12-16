export const questionLimit = 100;

export function reorderQuestions(questions, from, to) {
  if (from === to || !questions[from] || !questions[to]) return questions;
  const next = [...questions];
  const [question] = next.splice(from, 1);
  next.splice(to, 0, question);
  return next;
}

export function duplicateQuestion(questions, index, id) {
  const original = questions[index];
  if (!original || questions.length >= questionLimit) return questions;
  const { prompt, type, required, options } = original;
  const copy = { id, prompt, type, required, options: [...options] };
  if (original.display_if) copy.display_if = { ...original.display_if };
  return [...questions.slice(0, index + 1), copy, ...questions.slice(index + 1)];
}
