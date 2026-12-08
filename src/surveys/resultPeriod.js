const dayMs = 86400000;

// 날짜 입력값과 제출 시각을 같은 브라우저 달력 날짜로 비교합니다.
export function localDateKey(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-');
}

export function presetPeriod(preset, today = new Date()) {
  if (preset === 'all') return { start: '', end: '' };
  const start = new Date(today);
  if (preset === 'month') start.setDate(1);
  else start.setDate(start.getDate() - (preset === 'week' ? 6 : 29));
  return { start: localDateKey(start), end: localDateKey(today) };
}

const periodPresets = ['all', 'week', '30days', 'month', 'custom'];

function validDateKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export function readResultPeriod(params, today) {
  const selected = params.get('period');
  const preset = periodPresets.includes(selected) ? selected : 'all';
  if (preset !== 'custom') return { preset, ...presetPeriod(preset, today), invalid: false };
  const start = params.get('start') ?? '';
  const end = params.get('end') ?? '';
  const validStart = validDateKey(start);
  const validEnd = validDateKey(end);
  return {
    preset, start: validStart ? start : '', end: validEnd ? end : '',
    invalid: !validStart || !validEnd || start > end,
  };
}

export function writeResultPeriod(params, preset, { start, end } = {}) {
  const next = new URLSearchParams(params);
  next.delete('start');
  next.delete('end');
  if (preset === 'all') next.delete('period');
  else next.set('period', preset);
  if (preset === 'custom') {
    if (start) next.set('start', start);
    if (end) next.set('end', end);
  }
  return next;
}

// 조회 범위는 브라우저 현지 날짜를 기준으로 마지막 날 다음 자정 직전까지입니다.
export function resultPeriodBounds(start, end) {
  const from = new Date(`${start}T00:00:00`);
  const nextDate = new Date(Date.parse(end) + dayMs).toISOString().split('T')[0];
  const nextDay = new Date(`${nextDate}T00:00:00`);
  const timestamp = date => date.toISOString().replace(/^\+0*/, '');
  return { from: timestamp(from), before: timestamp(nextDay) };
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
  return bucketDailyCounts(Object.fromEntries(counts), start, end);
}

export function bucketDailyCounts(counts, start, end) {
  const dates = Object.keys(counts).sort();
  if (!dates.length) return [];
  const first = Date.parse(start || dates[0]);
  const last = Date.parse(end || dates.at(-1));
  const length = Math.round((last - first) / dayMs) + 1;
  const width = Math.ceil(length / 31);
  const keyAt = offset => new Date(first + offset * dayMs).toISOString().slice(0, 10);
  const buckets = Array.from({ length: Math.ceil(length / width) }, (_, index) => ({
    start: keyAt(index * width), end: keyAt(Math.min((index + 1) * width, length) - 1), count: 0,
  }));
  for (const date of dates) buckets[Math.floor((Date.parse(date) - first) / (width * dayMs))].count += counts[date];
  return buckets;
}
