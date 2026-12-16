const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createSurveyVisit(client, surveyId) {
  const key = `moa:visit:v1:${surveyId}`;
  let visit;
  let lastQuestion;
  let lastSent = 0;
  let finished = false;

  async function send(questionId = null, submissionKey = null) {
    if (finished || !client) return;
    if (!visit) {
      try {
        const saved = JSON.parse(sessionStorage.getItem(key));
        if (uuid.test(saved?.id) && Number.isInteger(saved.step) && saved.step >= 0 && saved.step < 2147483647) {
          visit = { id: saved.id, step: saved.step };
        }
      } catch { /* 저장소가 제한된 경우 현재 페이지에서만 집계 */ }
      visit ??= { id: crypto.randomUUID(), step: 0 };
    }

    if (questionId) {
      const now = Date.now();
      if (lastQuestion === questionId && now - lastSent < 60000) return;
      lastQuestion = questionId;
      lastSent = now;
      visit.step += 1;
    }
    finished = Boolean(submissionKey);
    try {
      if (finished) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, JSON.stringify(visit));
    } catch { /* 방문 기록이 답변 저장이나 제출을 막지 않도록 한다. */ }
    await client.rpc('record_survey_visit', {
      p_survey_id: surveyId, p_visit_id: visit.id, p_step: questionId || finished ? visit.step : 0,
      p_question_id: questionId, p_submission_key: submissionKey,
    });
  }

  // 분석 요청은 응답자가 기다리지 않으며, 실패해도 제출을 다시 시도하지 않는다.
  return {
    open: () => send().catch(() => {}),
    edit: questionId => send(questionId).catch(() => {}),
    complete: submissionKey => send(null, submissionKey).catch(() => {}),
  };
}
