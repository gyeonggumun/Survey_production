import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { CheckCircle2, LoaderCircle, Send } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { responseDraftEntries, restoreResponseDraft, saveResponseDraft } from './responseDraft.js';
import { readPendingSubmission, storePendingSubmission } from './pendingSubmission.js';
import { linkUnavailable, loadFailure, submissionIssue } from './responseErrors.js';
import { getRequiredProgress } from './requiredProgress.js';
import { branchState } from './questionConditions.js';
import { createSurveyVisit } from './surveyVisit.js';
import { SurveyResponseIntro, SurveyResponseProgress, SurveyResponseQuestion } from './SurveyResponseContent.jsx';
import SurveyReportForm from './SurveyReportForm.jsx';
import './surveys.css';
import './public-survey.css';

const surveyLoadTimeoutMs = 15_000;
const submissionTimeoutMs = 25_000;

async function isCollectionClosed(surveyId, signal) {
  const { data, error } = await supabase.rpc('is_survey_closed', { p_survey_id: surveyId }).abortSignal(signal);
  if (error) throw error;
  return data === true;
}

export default function PublicSurveyPage() {
  const { surveyId } = useParams();
  return <PublicSurveyForm key={surveyId} surveyId={surveyId} />;
}

function PublicSurveyForm({ surveyId }) {
  const [survey, setSurvey] = useState(null);
  const [visit] = useState(() => createSurveyVisit(supabase, surveyId));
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
  const receiptHeading = useRef(null);
  const unavailableHeading = useRef(null);
  const focusAfterRecheck = useRef(false);
  const { visible, values } = branchState(questions, answers);
  const { total, completed, missingIds } = getRequiredProgress(visible, values);
  const receiptState = submitted ? 'submitted' : pending ? (submitting ? 'sending' : 'pending') : null;

  useEffect(() => {
    if (!survey || loading || receiptState || closed) return;
    function recordOpen() {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', recordOpen);
      visit.open();
    }
    document.addEventListener('visibilitychange', recordOpen);
    recordOpen();
    return () => document.removeEventListener('visibilitychange', recordOpen);
  }, [survey, loading, receiptState, closed, visit]);

  useEffect(() => {
    if (receiptState) receiptHeading.current?.focus();
  }, [receiptState]);

  useEffect(() => {
    if (loading || !focusAfterRecheck.current) return;
    focusAfterRecheck.current = false;
    (formHeading.current ?? unavailableHeading.current)?.focus();
  }, [loading]);

  useEffect(() => {
    const controller = new AbortController();
    function failLoad(message) {
      setSurvey(null);
      setQuestions([]);
      setClosed(false);
      setError(message);
      setLoading(false);
    }
    const timeout = window.setTimeout(() => {
      controller.abort();
      failLoad('설문을 불러오는 데 시간이 오래 걸려요. 인터넷 연결을 확인한 뒤 다시 불러와 주세요.');
    }, surveyLoadTimeoutMs);

    async function loadSurvey() {
      if (!supabase) {
        failLoad('지금은 설문을 열 수 없어요. 잠시 후 다시 열어 주세요.');
        return;
      }

      setLoading(true);
      setError('');
      const { data, error: surveyError } = await supabase.rpc('get_public_survey', { p_survey_id: surveyId })
        .abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      setClosed(data?.state === 'closed');
      if (surveyError || data?.state !== 'open') {
        setError(surveyError && surveyError.code !== '22P02' ? loadFailure : linkUnavailable);
        setSurvey(null);
        setQuestions([]);
        setLoading(false);
        return;
      }

      if (!data.questions?.length) {
        setError(loadFailure);
        setSurvey(null);
        setQuestions([]);
      } else {
        const loadedQuestions = data.questions;
        setSurvey(data);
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
      if (!controller.signal.aborted) failLoad(loadFailure);
    }).finally(() => window.clearTimeout(timeout));
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [surveyId, loadAttempt]);

  const reloadSurvey = () => {
    focusAfterRecheck.current = true;
    if (survey) draftBeforeReload.current = responseDraftEntries(questions, answers);
    setIssue(null);
    setLoading(true);
    setLoadAttempt(value => value + 1);
  };

  const setAnswer = (questionId, value) => {
    visit.edit(questionId);
    const next = branchState(questions, { ...answers, [questionId]: value }).values;
    setAnswers(next);
    setStorageFailed(!saveResponseDraft(surveyId, questions, next));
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

  const focusFirstMissing = () => {
    // 포커스가 이동할 때 입력과 연결된 오류 메시지를 읽을 수 있게 합니다.
    flushSync(() => setShowMissing(true));
    const [firstMissing] = missingIds;
    const group = document.getElementById(`public-question-${firstMissing}`);
    group?.scrollIntoView({ block: 'start' });
    const control = group?.querySelector('textarea, input') ?? group;
    control?.focus({ preventScroll: true });
  };

  const submit = async (event) => {
    event.preventDefault();
    if (inFlight.current) return;
    if (!pending && issue?.action === 'reload') { reloadSurvey(); return; }
    setIssue(null);

    // 필수 질문이 비어 있으면 제출 전에 알려주고 해당 질문으로 포커스를 이동합니다.
    if (!pending && missingIds.size) {
      focusFirstMissing();
      return;
    }

    if (!supabase) {
      setIssue(submissionIssue({ code: 'unavailable' }));
      return;
    }

    inFlight.current = true;
    setSubmitting(true);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), submissionTimeoutMs);
    try {
      const request = pending ?? {
        key: crypto.randomUUID(),
        answers: questions.map(question => ({
          question_id: question.id,
          value: values[question.id] ?? (question.type === 'multiple' ? [] : ''),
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
      }).abortSignal(controller.signal);
      if (submitError) {
        if (controller.signal.aborted) {
          setIssue(submissionIssue());
          return;
        }
        if (['22023', '42501'].includes(submitError.code)) {
          storePendingSubmission(surveyId, null);
          setPending(null);
        }
        if (submitError.code === '42501') {
          try {
            if (await isCollectionClosed(surveyId, controller.signal)) setClosed(true);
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
      visit.complete(request.key);
      saveResponseDraft(surveyId, [], {});
      storePendingSubmission(surveyId, null);
      setPending(null);
      setSubmitted(true);
    } catch (cause) {
      setIssue(submissionIssue(controller.signal.aborted ? undefined : cause));
    } finally {
      window.clearTimeout(timeout);
      inFlight.current = false;
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <main className="public-survey-shell">
        <section className="public-survey-card public-survey-success">
          <span className="public-success-icon"><CheckCircle2 size={31} /></span>
          <span className="survey-eyebrow">RESPONSE SUBMITTED</span>
          <h1 ref={receiptHeading} tabIndex={-1}>응답을 제출했어요</h1>
          <p>소중한 의견을 보내주셔서 감사합니다.</p>
          <Link className="survey-button survey-button-secondary" to="/">설문 서비스 홈으로</Link>
        </section>
      </main>
    );
  }

  if (pending) {
    const heading = issue?.action === 'rate-limited' ? '잠시 후 다시 제출해 주세요' : '응답 접수를 확인해 주세요';
    return <main className="public-survey-shell"><section className="public-survey-card">
      <h1 ref={receiptHeading} tabIndex={-1}>{submitting ? '응답을 제출하고 있어요' : heading}</h1>
      <p role="status">{submitting ? '접수 결과를 기다리고 있어요.' : issue?.message || '이 탭에 확인 중인 제출이 있어요. 같은 답변으로 다시 시도하면 한 번만 접수돼요.'}</p>
      {storageFailed && <p>탭을 새로고침하거나 닫으면 제출 정보를 잃을 수 있어요. 이 화면에서 다시 시도해 주세요.</p>}
      {!submitting && <div className="public-retry-actions">
        <button className="survey-button survey-button-primary" type="button" onClick={submit}>같은 답변으로 다시 제출</button>
        {issue?.action === 'rate-limited' && survey &&
          <button className="survey-button survey-button-secondary" type="button" onClick={editRejectedAnswers}>답변 수정하기</button>}
        <a href="/help#submission" target="_blank" rel="noopener" className="survey-button survey-button-secondary">응답 도움말 (새 탭)</a>
      </div>}
    </section></main>;
  }

  if (loading) {
    return <main className="public-survey-shell"><div className="survey-loading" role="status"><LoaderCircle className="survey-spinner" size={22} /> 설문을 불러오고 있어요…</div></main>;
  }

  if (closed) {
    return <main className="public-survey-shell"><section className="public-survey-card public-survey-unavailable" role="status">
      <h1 ref={unavailableHeading} tabIndex={-1}>현재 응답을 받지 않아요</h1>
      <p>수집이 재개되면 같은 링크에서 응답할 수 있어요.</p>
      <div className="public-retry-actions">
        <button type="button" className="survey-button survey-button-secondary" onClick={reloadSurvey}>응답 상태 다시 확인</button>
      </div>
    </section></main>;
  }

  if (!survey) {
    return (
      <main className="public-survey-shell">
        <section className="public-survey-card public-survey-unavailable" role="alert">
          <span className="survey-eyebrow">SURVEY UNAVAILABLE</span>
          <h1 ref={unavailableHeading} tabIndex={-1}>설문을 열 수 없어요</h1>
          <p>{error}</p>
          {error !== linkUnavailable && <div className="public-retry-actions">
            <button type="button" className="survey-button survey-button-secondary" onClick={reloadSurvey}>다시 불러오기</button>
            <Link to="/status" className="survey-button survey-button-secondary">서비스 상태 확인</Link>
          </div>}
        </section>
      </main>
    );
  }

  return (
    <main className="public-survey-shell">
      <article className="public-survey-card">
        <SurveyResponseIntro title={survey.title} description={survey.description} headingRef={formHeading} />
        <SurveyResponseProgress questionCount={visible.length} total={total} completed={completed}
          onFindMissing={missingIds.size ? focusFirstMissing : undefined} />
        <p className="public-survey-meta">{storageFailed ? '이 탭에 답변을 임시 저장할 수 없어요. 제출할 때까지 화면을 열어 두세요.' :
          restored ? '이 탭에서 작성하던 답변을 복원했어요.' : '같은 탭에서 새로고침해도 작성 중인 답변을 이어갈 수 있어요.'}</p>

        <form onSubmit={submit} noValidate>
          {visible.map((question, index) => (
            <SurveyResponseQuestion key={question.id} question={question} index={index} answer={answers[question.id]}
              invalid={showMissing && missingIds.has(question.id)} onAnswer={setAnswer} />
          ))}

          {issue && <div className="survey-notice" role="alert">{issue.message}</div>}
          <button className="survey-button survey-button-primary public-submit-button" type="submit" disabled={submitting}>
            {submitting ? <LoaderCircle className="survey-spinner" size={17} /> : <Send size={16} />}
            {submitting ? '제출 중…' : issue?.action === 'reload' ? '질문 다시 불러오기' : issue ? '다시 제출하기' : '응답 제출하기'}
          </button>
        </form>
      </article>
      <SurveyReportForm surveyId={surveyId} />
      <p className="public-survey-footer">모아 설문 <span>·</span> <a href="/help#submission" target="_blank" rel="noopener">응답 도움말 (새 탭)</a></p>
    </main>
  );
}
