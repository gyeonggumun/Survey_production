import { summarizeQuestion } from './resultAnalytics.js';

export function compareGroups(basis, target, answers, responses) {
  const groups = new Map(basis.options.map(label => [label, []]));
  const membership = new Map();
  const targetAnswers = new Map();
  for (const answer of answers) {
    if (answer.question_id === basis.id) {
      const values = Array.isArray(answer.value) ? answer.value : [answer.value];
      membership.set(answer.response_id, [...new Set(values)].filter(value => groups.has(value)));
    }
    if (answer.question_id === target.id) targetAnswers.set(answer.response_id, answer);
  }

  const missing = [];
  for (const response of responses) {
    const labels = membership.get(response.id);
    if (labels?.length) {
      for (const label of labels) groups.get(label).push(response);
    } else {
      missing.push(response);
    }
  }
  const rows = [...groups.entries()];
  if (missing.length) rows.push([null, missing]);
  return rows.map(([label, members]) => {
    const relevant = members.map(member => targetAnswers.get(member.id)).filter(Boolean);
    return { label, size: members.length, summary: summarizeQuestion(target, relevant, members) };
  });
}
