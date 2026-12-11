import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { createClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';
import { readLocalAuthLink } from './local-auth-mail.js';

function localClient() {
  return createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function publishSurvey(owner, title, maximum) {
  const questions = [
    { id: randomUUID(), prompt: '가장 유용한 활동은 무엇이었나요?', type: 'single', options: ['설명', '실습'], required: true },
    { id: randomUUID(), prompt: '다음에 보완할 점을 적어 주세요.', type: 'text', options: [], required: true },
  ];
  const { data, error } = await owner.rpc('save_survey_with_collection_limits', {
    p_survey_id: null,
    p_title: title,
    p_description: '동시 접수 검증에 쓰는 임시 설문',
    p_questions: questions,
    p_expected_updated_at: null,
    p_basis_question_id: null,
    p_target_question_id: null,
    p_closes_at: null,
    p_max_responses: maximum,
  });
  expect(error, '설문 저장').toBeNull();
  const published = await owner.from('surveys').update({ status: 'published' }).eq('id', data.id).select('id').single();
  expect(published.error, '설문 발행').toBeNull();
  return { id: data.id, questions };
}

async function submitTogether(guest, survey, keys, label) {
  const started = performance.now();
  const submissions = await Promise.all(keys.map(async (key) => {
    const start = performance.now();
    const response = await guest.rpc('submit_survey_response_once', {
      p_survey_id: survey.id,
      p_answers: [
        { question_id: survey.questions[0].id, value: '실습' },
        { question_id: survey.questions[1].id, value: '다음에도 예제를 직접 만들어 보고 싶어요.' },
      ],
      p_submission_key: key,
    }).abortSignal(AbortSignal.timeout(10_000));
    return { ...response, duration: performance.now() - start };
  }));
  const durations = submissions.map(row => row.duration).sort((first, second) => first - second);
  const p95 = Math.round(durations[Math.ceil(durations.length * 0.95) - 1]);
  const accepted = submissions.filter(row => !row.error).length;
  console.log(`${label} · API 성공 ${accepted}/${keys.length} · p95 ${p95}ms · 전체 ${Math.round(performance.now() - started)}ms`);
  return submissions;
}

async function expectStored(owner, survey, receipts, expected) {
  expect(receipts.every(Boolean)).toBe(true);
  expect(new Set(receipts).size).toBe(expected);
  const { data, error } = await owner.from('responses').select('id, answers(question_id, value)').eq('survey_id', survey.id);
  expect(error).toBeNull();
  expect(data).toHaveLength(expected);
  expect(new Set(data.map(row => row.id))).toEqual(new Set(receipts));
  for (const row of data) {
    expect(row.answers).toHaveLength(survey.questions.length);
    expect(Object.fromEntries(row.answers.map(answer => [answer.question_id, answer.value]))).toEqual({
      [survey.questions[0].id]: '실습',
      [survey.questions[1].id]: '다음에도 예제를 직접 만들어 보고 싶어요.',
    });
  }
}

test('같은 설문에 동시에 제출해도 접수 한도와 중복 방지를 지킨다', async ({ request }) => {
  const owner = localClient();
  const guest = localClient();
  const id = randomUUID();
  const credentials = { email: `survey-concurrency-${id}@example.com`, password: `Test!9a${id}` };
  const registration = await owner.auth.signUp(credentials);
  expect(registration.error, '테스트 계정 준비').toBeNull();
  const confirmation = await request.get(await readLocalAuthLink(request, credentials.email, 'signup'), { maxRedirects: 0 });
  expect([302, 303]).toContain(confirmation.status());
  expect((await owner.auth.signInWithPassword(credentials)).error).toBeNull();

  await test.step('서로 다른 응답 24건을 동시에 접수한다', async () => {
    const survey = await publishSurvey(owner, '동시 응답 점검', null);
    const results = await submitTogether(guest, survey, Array.from({ length: 24 }, () => randomUUID()), '일반 접수');
    expect(results.map(row => row.error)).toEqual(Array(24).fill(null));
    await expectStored(owner, survey, results.map(row => row.data), 24);
  });

  await test.step('한도가 5건이면 12건이 동시에 들어와도 5건만 접수한다', async () => {
    const survey = await publishSurvey(owner, '동시 응답 한도 점검', 5);
    const results = await submitTogether(guest, survey, Array.from({ length: 12 }, () => randomUUID()), '5건 응답 한도');
    expect(results.filter(row => row.error).map(row => row.error.code)).toEqual(Array(7).fill('42501'));
    await expectStored(owner, survey, results.filter(row => !row.error).map(row => row.data), 5);
    const lookup = await guest.rpc('get_public_survey', { p_survey_id: survey.id });
    expect(lookup.error).toBeNull();
    expect(lookup.data?.state).toBe('closed');
  });

  await test.step('같은 답변을 동시에 재시도하면 같은 접수 1건을 돌려준다', async () => {
    const survey = await publishSurvey(owner, '동시 재시도 점검', 1);
    const results = await submitTogether(guest, survey, Array(8).fill(randomUUID()), '동일한 제출 키');
    expect(results.map(row => row.error)).toEqual(Array(8).fill(null));
    await expectStored(owner, survey, results.map(row => row.data), 1);
  });
});
