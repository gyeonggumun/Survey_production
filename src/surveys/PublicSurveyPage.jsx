import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { CheckCircle2, LoaderCircle, Send } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { responseDraftEntries, restoreResponseDraft, saveResponseDraft } from './responseDraft.js';
import { readPendingSubmission, storePendingSubmission } from './pendingSubmission.js';
import { linkUnavailable, loadFailure, submissionIssue } from './responseErrors.js';
import { getRequiredProgress } from './requiredProgress.js';
import './surveys.css';
import './public-survey.css';

async function isCollectionClosed(surveyId) {
  const { data, error } = await supabase.rpc('is_survey_closed', { p_survey_id: surveyId });
  if (error) throw error;
  return data === true;
}

export default function PublicSurveyPage() {
  const { surveyId } = useParams();
  return <PublicSurveyForm key={surveyId} surveyId={surveyId} />;
}

function PublicSurveyForm({ surveyId }) {
  const [survey, setSurvey] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [answers, setAnswers] = useState({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);
  const [pending, setPending] = useState(() => readPendingSubmission(surveyId));
  const [error, setError] = useState('');
  const [issue, setIssue] = useState(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const draftBeforeReload = useRef(null);
  const [submitted, setSubmitted] = useState(false);
  const [closed, setClosed] = useState(false);
  const [restored, setRestored] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  const formHeading = useRef(null);
  const { total, completed, missingIds } = getRequiredProgress(questions, answers);

  useEffect(() => {
    // URL이 바뀌거나 화면을 벗어난 뒤 오래된 조회 결과가 반영되지 않게 합니다.
    let active = true;

    async function loadSurvey() {
      if (!supabase) {
        setError('지금은 설문을 열 수 없어요. 잠시 후 다시 열어 주세요.');
        setLoading(false);
        return;
      }

      setLoading(true);
      setError('');
      // 공개 응답 화면에서는 발행 상태인 설문만 가져옵니다.
      const { data: surveyData, error: surveyError } = await supabase
        .from('surveys')
        .select('id, title, description, status, closes_at, max_responses')
        .eq('id', surveyId)
        .eq('status', 'published')
        .maybeSingle();

      if (!active) return;
      if (surveyError || !surveyData) {
        const ended = !surveyError && await isCollectionClosed(surveyId);
        if (!active) return;
        setClosed(ended);
        setError(surveyError && surveyError.code !== '22P02' ? loadFailure : linkUnavailable);
        setSurvey(null);
        setQuestions([]);
        setLoading(false);
        return;
      }

      if (surveyData.closes_at || surveyData.max_responses) {
        const ended = await isCollectionClosed(surveyId);
        if (!active) return;
        if (ended) {
          setClosed(true);
          setSurvey(null);
          setQuestions([]);
          setLoading(false);
          return;
        }
      }
      setClosed(false);

      // 질문을 정해진 순서로 불러와 유형별 빈 답변 상태를 준비합니다.
      const { data: questionRows, error: questionError } = await supabase
        .from('questions')
        .select('id, prompt, type, required, options, position')
        .eq('survey_id', surveyId)
        .order('position', { ascending: true });

      if (!active) return;
      if (questionError || !questionRows?.length) {
        if (!questionError) {
          const ended = await isCollectionClosed(surveyId);
          if (!active) return;
          setClosed(ended);
        }
        setError(loadFailure);
        setSurvey(null);
        setQuestions([]);
      } else {
        const loadedQuestions = questionRows ?? [];
        setSurvey(surveyData);
        setQuestions(loadedQuestions);
        const recovered = restoreResponseDraft(surveyId, loadedQuestions, draftBeforeReload.current);
        setAnswers(recovered);
        setRestored(Object.values(recovered).some(value => value.length > 0));
        if (draftBeforeReload.current) {
          setStorageFailed(!saveResponseDraft(surveyId, loadedQuestions, recovered));
        }
        draftBeforeReload.current = null;
      }
      setLoading(false);
    }

    loadSurvey().catch(() => {
      if (active) {
        setSurvey(null);
        setError(loadFailure);
        setLoading(false);
      }
    });
    return () => { active = false; };
  }, [surveyId, loadAttempt]);

  const reloadSurvey = () => {
    if (survey) draftBeforeReload.current = responseDraftEntries(questions, answers);
    setIssue(null);
    setLoadAttempt(value => value + 1);
  };

  const setAnswer = (questionId, value) => {
    const next = { ...answers, [questionId]: value };
    setAnswers(next);
    setStorageFailed(!saveResponseDraft(surveyId, questions, next));
  };

  // 복수 선택 항목은 이미 선택했으면 제거하고, 아니면 목록에 추가합니다.
  const toggleMultipleAnswer = (questionId, option) => {
    const selected = answers[questionId] ?? [];
    setAnswer(questionId, selected.includes(option)
      ? selected.filter(item => item !== option)
      : [...selected, option]);
  };

  const editRejectedAnswers = () => {
    if (inFlight.current || !pending || issue?.action !== 'rate-limited' || !survey) return;
    const previous = Object.fromEntries(pending.answers.map(({ question_id, value }) => [question_id, value]));
    const recovered = restoreResponseDraft(surveyId, questions, responseDraftEntries(questions, previous));
    const draftSaved = saveResponseDraft(surveyId, questions, recovered);
    if (!storePendingSubmission(surveyId, null)) {
      setStorageFailed(true);
      return;
    }
    flushSync(() => {
      setAnswers(recovered);
      setRestored(false);
      setStorageFailed(!draftSaved);
      setIssue(null);
      setPending(null);
    });
    formHeading.current?.focus();
  };

  const submit = async (event) => {
    event.preventDefault();
    if (inFlight.current) return;
    if (!pending && issue?.action === 'reload') { reloadSurvey(); return; }
    setIssue(null);

    // 필수 질문이 비어 있으면 제출 전에 알려주고 해당 질문으로 포커스를 이동합니다.
    if (!pending && missingIds.size) {
      // 포커스가 이동할 때 보조 기술도 필드에 연결된 오류 문구를 읽을 수 있게 합니다.
      flushSync(() => setShowMissing(true));
      const [firstMissing] = missingIds;
      const group = document.getElementById(`public-question-${firstMissing}`);
      group?.querySelector('textarea, input')?.focus({ preventScroll: true });
      group?.scrollIntoView({ block: 'start' });
      return;
    }

    if (!supabase) {
      setIssue(submissionIssue({ code: 'unavailable' }));
      return;
    }

    inFlight.current = true;
    setSubmitting(true);
    try {
      const request = pending ?? {
        key: crypto.randomUUID(),
        answers: questions.map(question => ({
          question_id: question.id,
          value: answers[question.id] ?? (question.type === 'multiple' ? [] : ''),
        })),
      };
      if (!pending) {
        setPending(request);
        setStorageFailed(!storePendingSubmission(surveyId, request));
      }
      const { data: receipt, error: submitError } = await supabase.rpc('submit_survey_response_once', {
        p_survey_id: surveyId,
        p_answers: request.answers,
        p_submission_key: request.key,
      });
      if (submitError) {
        if (['22023', '42501'].includes(submitError.code)) {
          storePendingSubmission(surveyId, null);
          setPending(null);
        }
        if (submitError.code === '42501') {
          try {
            if (await isCollectionClosed(surveyId)) setClosed(true);
            else { setSurvey(null); setError(linkUnavailable); }
          } catch {
            setIssue({ action: 'reload', message: '응답 수집 상태를 확인할 수 없어요. 연결을 확인하고 질문을 다시 불러와 주세요.' });
          }
          return;
        }
        setIssue(submissionIssue(submitError));
        return;
      }
      if (!receipt) throw new Error('Missing receipt');
      saveResponseDraft(surveyId, [], {});
      storePendingSubmission(surveyId, null);
      setPending(null);
      setSubmitted(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (cause) {
      setIssue(submissionIssue(cause));
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <main className="public-survey-shell">
        <section className="public-survey-card public-survey-success" role="status">
          <span className="public-success-icon"><CheckCircle2 size={31} /></span>
          <span className="survey-eyebrow">RESPONSE SUBMITTED</span>
          <h1>응답을 제출했어요</h1>
          <p>소중한 의견을 보내주셔서 감사합니다.</p>
          <Link className="survey-button survey-button-secondary" to="/">설문 서비스 홈으로</Link>
        </section>
      </main>
    );
  }

  if (pending) {
    const heading = issue?.action === 'rate-limited' ? '잠시 후 다시 제출해 주세요' : '응답 접수를 확인해 주세요';
    return <main className="public-survey-shell"><section className="public-survey-card">
      <h1>{submitting ? '응답을 제출하고 있어요' : heading}</h1>
      <p role="status">{submitting ? '접수 결과를 기다리고 있어요.' : issue?.message || '이 탭에 확인 중인 제출이 있어요. 같은 답변으로 다시 시도하면 한 번만 접수돼요.'}</p>
      {storageFailed && <p>탭을 새로고침하거나 닫으면 제출 정보를 잃을 수 있어요. 이 화면에서 다시 시도해 주세요.</p>}
      {!submitting && <div className="public-retry-actions">
        <button className="survey-button survey-button-primary" type="button" onClick={submit}>같은 답변으로 다시 제출</button>
        {issue?.action === 'rate-limited' && survey &&
          <button className="survey-button survey-button-secondary" type="button" onClick={editRejectedAnswers}>답변 수정하기</button>}
      </div>}
    </section></main>;
  }

  if (loading) {
    return <main className="public-survey-shell"><div className="survey-loading" role="status"><LoaderCircle className="survey-spinner" size={22} /> 설문을 불러오고 있어요…</div></main>;
  }

  if (closed) {
    return <main className="public-survey-shell"><section className="public-survey-card public-survey-unavailable" role="status">
      <h1>응답 수집이 마감됐어요</h1>
      <p>이 설문은 더 이상 응답을 받지 않아요.</p>
    </section></main>;
  }

  if (!survey) {
    return (
      <main className="public-survey-shell">
        <section className="public-survey-card public-survey-unavailable" role="alert">
          <span className="survey-eyebrow">SURVEY UNAVAILABLE</span>
          <h1>설문을 열 수 없어요</h1>
          <p>{error}</p>
          {error !== linkUnavailable && <button type="button" className="survey-button survey-button-secondary" onClick={reloadSurvey}>다시 불러오기</button>}
        </section>
      </main>
    );
  }

  return (
    <main className="public-survey-shell">
      <article className="public-survey-card">
        <header className="public-survey-brand"><img className="survey-preview-mark" src="/moa-logo.svg" alt="" />모아 설문</header>
        <span className="survey-eyebrow">SURVEY</span>
        <h1 ref={formHeading} tabIndex={-1}>{survey.title}</h1>
        {survey.description && <p className="public-survey-description">{survey.description}</p>}
        <section className="public-response-notice" aria-labelledby="response-data-heading">
          <h2 id="response-data-heading">응답을 제출하기 전에</h2>
          <p>설문 작성자가 답변과 제출 시각을 확인할 수 있어요. {survey.description
            ? '수집 목적, 보관 기간, 삭제 문의처는 설문 설명을 확인해 주세요.'
            : '수집 목적, 보관 기간, 삭제가 궁금하면 설문 링크를 받은 경로에서 작성자에게 문의해 주세요.'}
            {' '}설문에 필요하지 않은 개인정보는 입력하지 마세요.</p>
          <a href="/response-data" target="_blank" rel="noopener">응답 데이터 안내 (새 탭)</a>
        </section>
        <div className="public-survey-progress">
          <span>전체 질문 {questions.length}개</span>
          <strong role="status">{total ? `필수 ${total}개 중 ${completed}개 완료` : '모두 선택 질문'}</strong>
          {total > 0 && <progress value={completed} max={total} aria-label="필수 질문 완료 수" />}
        </div>
        <p className="public-survey-meta">{storageFailed ? '이 탭에 답변을 임시 저장할 수 없어요. 제출할 때까지 화면을 열어 두세요.' :
          restored ? '이 탭에서 작성하던 답변을 복원했어요.' : '같은 탭에서 새로고침해도 작성 중인 답변을 이어갈 수 있어요.'}</p>

        <form onSubmit={submit} noValidate>
          {questions.map((question, index) => {
            const errorId = showMissing && missingIds.has(question.id) ? `missing-${question.id}` : undefined;
            const validationProps = { 'aria-invalid': errorId ? true : undefined, 'aria-describedby': errorId };
            return (
              <fieldset className="public-question" key={question.id} id={`public-question-${question.id}`} tabIndex={-1}>
                <legend>{index + 1}. {question.prompt}{question.required && <span className="survey-required-mark">필수</span>}</legend>
                {question.type === 'text' ? (
                  <textarea
                    className="public-answer-text"
                    value={answers[question.id] ?? ''}
                    onChange={(event) => setAnswer(question.id, event.target.value)}
                    maxLength={5000}
                    rows={4}
                    placeholder="답변을 입력해 주세요"
                    aria-label={question.prompt}
                    required={question.required}
                    {...validationProps}
                  />
                ) : (
                  <div className="public-answer-options">
                    {(question.options ?? []).map((option, optionIndex) => {
                      const inputId = `answer-${question.id}-${optionIndex}`;
                      if (question.type === 'multiple') {
                        const checked = (answers[question.id] ?? []).includes(option);
                        return (
                          <label className="public-answer-option" htmlFor={inputId} key={inputId}>
                            <input id={inputId} type="checkbox" checked={checked} onChange={() => toggleMultipleAnswer(question.id, option)} {...validationProps} />
                            <span className="public-choice-control public-choice-checkbox" aria-hidden="true" />
                            <span>{option}</span>
                          </label>
                        );
                      }
                      return (
                        <label className="public-answer-option" htmlFor={inputId} key={inputId}>
                          <input
                            id={inputId}
                            type="radio"
                            name={`answer-${question.id}`}
                            value={option}
                            checked={answers[question.id] === option}
                            onChange={() => setAnswer(question.id, option)}
                            required={question.required}
                            {...validationProps}
                          />
                          <span className="public-choice-control public-choice-radio" aria-hidden="true" />
                          <span>{option}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
                {errorId && <p className="public-question-error" id={errorId}>
                  {question.type === 'text' ? '필수 질문이에요. 답변을 입력해 주세요.' :
                    question.type === 'multiple' ? '필수 질문이에요. 선택지를 하나 이상 골라 주세요.' : '필수 질문이에요. 선택지를 하나 골라 주세요.'}
                </p>}
              </fieldset>
            );
          })}

          {issue && <div className="survey-notice" role="alert">{issue.message}</div>}
          <button className="survey-button survey-button-primary public-submit-button" type="submit" disabled={submitting}>
            {submitting ? <LoaderCircle className="survey-spinner" size={17} /> : <Send size={16} />}
            {submitting ? '제출 중…' : issue?.action === 'reload' ? '질문 다시 불러오기' : issue ? '다시 제출하기' : '응답 제출하기'}
          </button>
        </form>
      </article>
      <p className="public-survey-footer">모아 설문 <span>·</span> 더 나은 질문을 위한 작은 시작</p>
    </main>
  );
}
