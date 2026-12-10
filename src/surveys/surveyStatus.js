export const statusLabels = { draft: '임시 저장', published: '발행됨', closed: '수집 마감' };

export const collectionLabels = {
  draft: statusLabels.draft,
  published: statusLabels.published,
  collecting: '수집 중',
  closed: '수동 마감',
  deadline: '시간 마감',
  limit: '응답 수 도달',
  both: '시간·응답 수 마감',
  restricted: '공개 응답 제한',
};

export function collectionStatus(status, { deadline, maximum, count, serverClosed, now = Date.now() }) {
  if (status !== 'published') return status;
  const deadlineReached = Boolean(deadline) && Date.parse(deadline) <= now;
  const limitReached = Number(maximum) > 0 && count != null && count >= Number(maximum);
  if (deadlineReached && limitReached) return 'both';
  if (deadlineReached) return 'deadline';
  if (limitReached) return 'limit';
  if (serverClosed === true) return 'restricted';
  return serverClosed === false ? 'collecting' : 'published';
}
