const dayMs = 86400000;

// 날짜 입력값과 제출 시각을 같은 브라우저 달력 날짜로 비교합니다.
export function localDateKey(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-');
}

export function presetPeriod(preset, today = new Date()) {
  if (preset === 'all') return { start: '', end: '' };
  const start = new Date(today);
  if (preset === 'month') start.setDate(1);
  else start.setDate(start.getDate() - (preset === 'week' ? 6 : 29));
  return { start: localDateKey(start), end: localDateKey(today) };
}

export function filterResults(responses, answers, start, end) {
  if (!start && !end) return { responses, answers };
  const selected = responses.filter(row => {
    const date = localDateKey(row.submitted_at);
    return date && (!start || date >= start) && (!end || date <= end);
  });
  const ids = new Set(selected.map(row => row.id));
  return { responses: selected, answers: answers.filter(row => ids.has(row.response_id)) };
}

// UTC 자정은 달력 일수 계산에만 사용해 서머타임에도 하루가 한 칸이 되게 합니다.
export function trendBuckets(responses, start, end) {
  const counts = new Map();
  for (const row of responses) {
    const date = localDateKey(row.submitted_at);
    if (date && (!start || date >= start) && (!end || date <= end)) {
      counts.set(date, (counts.get(date) ?? 0) + 1);
    }
  }
  const dates = [...counts.keys()].sort();
  if (!dates.length) return [];
  const first = Date.parse(start || dates[0]);
  const last = Date.parse(end || dates.at(-1));
  const length = Math.round((last - first) / dayMs) + 1;
  const width = Math.ceil(length / 31);
  const keyAt = offset => new Date(first + offset * dayMs).toISOString().slice(0, 10);
  const buckets = Array.from({ length: Math.ceil(length / width) }, (_, index) => ({
    start: keyAt(index * width), end: keyAt(Math.min((index + 1) * width, length) - 1), count: 0,
  }));
  for (const [date, count] of counts) buckets[Math.floor((Date.parse(date) - first) / (width * dayMs))].count += count;
  return buckets;
}
