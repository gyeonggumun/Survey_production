export const ratingOptions = ['1', '2', '3', '4', '5'];

export function isRatingScale(question) {
  return question.type === 'single' && question.options?.length === ratingOptions.length &&
    ratingOptions.every(score => question.options.includes(score));
}

export function formatRatingAverage(summary) {
  const rated = summary.options.reduce((total, option) => total + option.count, 0);
  if (!rated) return '—';
  const points = summary.options.reduce((total, option) => total + Number(option.label) * option.count, 0);
  return `${(points / rated).toFixed(1)} / 5점`;
}
