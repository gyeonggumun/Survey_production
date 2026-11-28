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

// Use local calendar dates, including days without submissions.
export function submissionDays(responses) {
  const counts = new Map();
  let latest = null;
  for (const { submitted_at } of responses) {
    if (!submitted_at) continue;
    const day = new Date(submitted_at);
    if (Number.isNaN(day.getTime())) continue;
    if (!latest || day > latest) latest = day;
    const key = day.toDateString();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  if (!latest) return [];
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(latest);
    day.setDate(day.getDate() - 6 + index);
    return { date: day, count: counts.get(day.toDateString()) ?? 0 };
  });
}
