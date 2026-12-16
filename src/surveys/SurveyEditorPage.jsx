import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, Check, CircleHelp, Copy, Eye, LoaderCircle, Plus, Redo2, Save, Trash2, Undo2, X } from 'lucide-react';
import { Link, useBlocker, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { supabase } from '../lib/supabase.js';
import { getSurveyPublishError } from './surveyValidation.js';
import { ratingOptions } from './ratingScale.js';
import SurveyShareLink from './SurveyShareLink.jsx';
import SurveyLivePreview from './SurveyLivePreview.jsx';
import AnalysisPlanner from './AnalysisPlanner.jsx';
import { loadAnalysisPlan, resolvePlan } from './analysisPlan.js';
import { clearEditorDraft, editorDraftKey, hasLockedQuestionChanges, readEditorBackup, readEditorDraft, storeEditorDraft } from './editorDraft.js';
import { editorHistory, editorValues, startHistory } from './editorHistory.js';
import { duplicateQuestion, questionLimit, reorderQuestions } from './questionList.js';
import QuestionStack from './QuestionStack.jsx';
import QuestionCondition from './QuestionCondition.jsx';
import { conditionError } from './questionConditions.js';
import './surveys.css';

import { collectionLabels, collectionStatus } from './surveyStatus.js';

// 새 질문과 선택지마다 DB에서 사용할 고유 ID를 만듭니다.
const createId = () => globalThis.crypto?.randomUUID?.() ?? 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
  const random = Math.floor(Math.random() * 16);
  return (char === 'x' ? random : (random & 0x3) | 0x8).toString(16);
});
const createQuestion = () => ({ id: createId(), prompt: '', type: 'single', required: true, options: ['선택지 1', '선택지 2'] });
const draftSnapshot = (title, description, questions, plan = null, limits = {}) => JSON.stringify({
  title, description, plan,
  questions: questions.map(({ id, prompt, type, required, options, display_if }) => ({
    id, prompt, type, required, options,
    ...(display_if && { display_if: { question_id: display_if.question_id, option: display_if.option } }),
  })),
  ...(limits.closesAt || limits.maximum ? { limits } : {}),
});
const koreaDateTimeInput = value => value ? new Date(Date.parse(value) + 9 * 60 * 60 * 1000).toISOString().slice(0, 16) : '';
const koreaDeadline = value => value ? `${value}:00+09:00` : null;
const automaticClosureHelp = {
  deadline: '마감 시각을 미래로 변경하거나 지우면 이 제한이 풀려요.',
  limit: '최대 응답 수를 현재 접수 건수보다 높이거나 지우면 이 제한이 풀려요.',
  both: '마감 시각과 최대 응답 수 두 조건을 모두 풀어야 해요.',
};

function Notice({ children, tone = 'error' }) {
  return <div className={`survey-notice survey-notice-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>{children}</div>;
}

function DraftDownload({ snapshot }) {
  return <a className="survey-button survey-button-secondary" download="설문-편집본.json"
    href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(JSON.parse(snapshot), null, 2))}`}>내 편집본 내려받기</a>;
}

function DraftImport({ draftKey, onRestore }) {
  const [backup, setBackup] = useState(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');

  async function selectFile(event) {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    setBackup(null);
    setError('');
    setReading(true);
    try {
      setBackup(await readEditorBackup(file, createId));
    } catch (cause) {
      setError(cause.message);
    } finally {
      setReading(false);
    }
  }

  function restore() {
    if (readEditorDraft(draftKey)) {
      setError('작성 중인 새 설문이 있어요. 새로고침해 기존 편집본을 먼저 확인해 주세요.');
      return;
    }
    onRestore(backup);
  }

  return <details className="survey-backup">
    <summary>JSON 백업에서 복원</summary>
    <p>이 기기에서 파일을 확인한 뒤 새 설문으로 가져옵니다. 원본 설문과 응답은 그대로 유지돼요.</p>
    <label>편집본 선택 (JSON, 최대 2MB)
      <input type="file" accept=".json,application/json" disabled={reading} onChange={selectFile} />
    </label>
    {reading && <p role="status">백업을 확인하고 있어요…</p>}
    {error && <Notice>{error}</Notice>}
    {backup && <div>
      <p role="status"><strong>{backup.title || '제목 없는 설문'}</strong> · 질문 {backup.questions.length}개
        {backup.plan && ' · 비교 설정 포함'}{backup.limits.closesAt && ` · 마감 ${backup.limits.closesAt.replace('T', ' ')} (한국 시간)`}
        {backup.limits.maximum && ` · 최대 ${backup.limits.maximum}건`}</p>
      <button type="button" className="survey-button survey-button-primary" onClick={restore}>새 설문으로 복원</button>
      <button type="button" className="survey-button survey-button-secondary" onClick={() => { setBackup(null); setError(''); }}>취소</button>
    </div>}
  </details>;
}

export default function SurveyEditorPage() {
  const { surveyId: routeSurveyId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  // 새 설문 저장 직후에도 생성된 ID를 참조해 같은 화면에서 이어서 저장합니다.
  const surveyIdRef = useRef(routeSurveyId ?? null);
  const skipNextBlockRef = useRef(false);
  const [history, dispatch] = useReducer(editorHistory, undefined, startHistory);
  const { title, description, closesAt, maximum, questions, plan: selectedPlan } = history.present;
  const [status, setStatus] = useState('draft');
  const [loadFailure, setLoadFailure] = useState(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [conflict, setConflict] = useState(false);
  const discardOnLoad = useRef(null);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [pageError, setPageError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [savedDraft, setSavedDraft] = useState(null);
  const [responseCount, setResponseCount] = useState(0);
  const key = editorDraftKey(user?.id, routeSurveyId);
  const [loadedKey, setLoadedKey] = useState(null);
  const editorReady = Boolean(key) && loadedKey === key;
  const [localSaveTime, setLocalSaveTime] = useState(null);
  const [serverSaveTime, setServerSaveTime] = useState(null);
  const [collectionCheck, setCollectionCheck] = useState(null);
  const [draftStorage, setDraftStorage] = useState('pending');
  const lastLocal = useRef(null);
  const plan = resolvePlan(questions, selectedPlan);
  const snapshot = draftSnapshot(title, description, questions, plan, { closesAt, maximum });
  const hasUnsavedChanges = savedDraft !== null && snapshot !== savedDraft;
  const needsLeaveWarning = hasUnsavedChanges && (!draftStorage || lastLocal.current !== snapshot);
  const questionsLocked = responseCount === null || responseCount > 0;
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    needsLeaveWarning && !skipNextBlockRef.current && currentLocation.pathname !== nextLocation.pathname);

  useEffect(() => {
    if (!editorReady || status !== 'published' || !routeSurveyId || !serverSaveTime || !supabase) return undefined;
    const controller = new AbortController();
    supabase.rpc('is_survey_closed', { p_survey_id: routeSurveyId }).abortSignal(controller.signal).then(({ data, error }) => {
      if (!controller.signal.aborted && !error && typeof data === 'boolean') {
        setCollectionCheck({ id: routeSurveyId, version: serverSaveTime, closed: data });
      }
    });
    return () => controller.abort();
  }, [editorReady, routeSurveyId, serverSaveTime, status]);

  useEffect(() => {
    const warnBeforeLeave = (event) => {
      if (!hasUnsavedChanges || (!needsLeaveWarning && draftStorage === 'browser')) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeLeave);
    return () => window.removeEventListener('beforeunload', warnBeforeLeave);
  }, [needsLeaveWarning, hasUnsavedChanges, draftStorage]);

  useEffect(() => {
    if (!hasUnsavedChanges || !editorReady) return;
    const checkStorage = event => {
      if (event.key !== null && event.key !== key) return;
      const cached = readEditorDraft(key);
      setDraftStorage(cached?.snapshot === snapshot ? cached.storage : null);
    };
    window.addEventListener('storage', checkStorage);
    return () => window.removeEventListener('storage', checkStorage);
  }, [key, editorReady, hasUnsavedChanges, snapshot]);

  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm('저장하지 않은 변경사항이 있어요. 이 페이지를 나가면 변경 내용이 사라집니다. 이동할까요?')) blocker.proceed();
    else blocker.reset();
  }, [blocker]);

  const applySnapshot = useCallback(draft => dispatch({ type: 'reset', draft }), []);

  useEffect(() => {
    surveyIdRef.current = routeSurveyId ?? null;
    skipNextBlockRef.current = false;
    setLoadedKey(null); setDraftStorage('pending'); setLocalSaveTime(null); setServerSaveTime(null);
    setLoadFailure(null); setPageError(''); setFeedback(''); lastLocal.current = null;
    function initialize(base, locked = false) {
      const discard = discardOnLoad.current?.key === key;
      if (discard) clearEditorDraft(key, discardOnLoad.current.snapshot);
      discardOnLoad.current = null;
      const cached = key && readEditorDraft(key);
      const current = JSON.parse(base);
      const restore = !discard && cached;
      const outdated = Boolean(restore && routeSurveyId && cached.snapshot !== base &&
        (cached.base !== base || (locked && hasLockedQuestionChanges(current.questions, cached.draft.questions))));
      setConflict(outdated);
      if (restore) {
        applySnapshot(cached.draft); lastLocal.current = cached.snapshot;
        setDraftStorage(cached.storage); setLocalSaveTime(cached.at);
        setFeedback('임시 저장한 편집 내용을 복원했어요.');
      } else {
        applySnapshot(current);
      }
      setSavedDraft(restore && (!routeSurveyId || outdated) ? cached.base : base);
      setLoadedKey(key);
    }
    if (!routeSurveyId) {
      const initialQuestions = [createQuestion()];
      initialize(draftSnapshot('', '', initialQuestions));
      setStatus('draft'); setResponseCount(0);
      return undefined;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const timeout = window.setTimeout(() => {
      controller.abort();
      setLoadFailure({ key, message: '설문 조회가 지연되고 있어요. 인터넷 연결을 확인해 주세요.' });
    }, 15_000);
    async function loadSurvey() {
      if (!supabase || !user?.id) {
        throw new Error('Supabase 연결 또는 로그인 정보를 확인해 주세요.');
      }
      // 소유자 조건을 조회에 포함해 본인 설문만 편집기에 불러옵니다.
      const { data: survey, error: surveyError } = await supabase.from('surveys')
        .select('id, title, description, status, updated_at, closes_at, max_responses')
        .eq('id', routeSurveyId).eq('owner_id', user.id).abortSignal(signal).maybeSingle();
      if (signal.aborted) return;
      if (surveyError || !survey) {
        throw new Error(surveyError ? '설문 정보를 불러오지 못했어요.' : '설문을 찾을 수 없거나 열람 권한이 없어요.');
      }
      // 질문은 저장된 순서대로 불러와 편집 화면에 표시합니다.
      const [questionResult, responseResult, initialPlan] = await Promise.all([
        supabase.from('questions').select('id, prompt, type, required, options, position, display_if').eq('survey_id', routeSurveyId).order('position', { ascending: true }).abortSignal(signal),
        supabase.from('responses').select('id', { count: 'exact', head: true }).eq('survey_id', routeSurveyId).abortSignal(signal),
        loadAnalysisPlan(supabase, user.id, routeSurveyId, signal).catch(() => {
          throw new Error('기본 비교 설정을 불러오지 못했어요. 다시 열어 확인해 주세요.');
        }),
      ]);
      if (signal.aborted) return;
      if (questionResult.error || !Array.isArray(questionResult.data)) throw new Error('질문을 불러오지 못했어요.');
      const countUnknown = responseResult.error || responseResult.count == null;
      if (countUnknown && readEditorDraft(key)) throw new Error('응답 여부를 확인하지 못해 편집본 복원을 보류했어요.');
      const loadedQuestions = questionResult.data.map((question) => ({ ...question, options: Array.isArray(question.options) ? question.options : [] }));
      setStatus(survey.status ?? 'draft'); setServerSaveTime(survey.updated_at);
      const limits = { closesAt: koreaDateTimeInput(survey.closes_at), maximum: String(survey.max_responses ?? '') };
      initialize(draftSnapshot(survey.title ?? '', survey.description ?? '', loadedQuestions, initialPlan, limits),
        Boolean(countUnknown || responseResult.count > 0));
      setResponseCount(countUnknown ? null : responseResult.count);
      if (countUnknown) setPageError('응답 여부를 확인하지 못해 질문 구조 편집을 제한합니다. 다시 열어 확인해 주세요.');
    }
    loadSurvey().catch((error) => {
      if (!signal.aborted) setLoadFailure({ key, message: error?.message || '설문을 불러오지 못했어요.' });
    }).finally(() => window.clearTimeout(timeout));
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [routeSurveyId, user?.id, key, applySnapshot, loadAttempt]);

  useEffect(() => {
    if (!key || loadedKey !== key || savedDraft === null) return;
    if (snapshot === savedDraft) {
      if (lastLocal.current) clearEditorDraft(key, lastLocal.current);
      lastLocal.current = null; setDraftStorage('pending'); setLocalSaveTime(null);
    } else if (lastLocal.current !== snapshot) {
      const at = Date.now();
      const stored = storeEditorDraft(key, { snapshot, base: savedDraft, at });
      setDraftStorage(stored);
      if (stored) { lastLocal.current = snapshot; setLocalSaveTime(at); }
    }
  }, [snapshot, savedDraft, loadedKey, key]);

  const saveSurvey = useCallback(async ({ deferNavigation = false } = {}) => {
    if (!editorReady || conflict) return null;
    const conditionIssue = conditionError(questions);
    if (conditionIssue) { setPageError(conditionIssue); return null; }
    if (!supabase || !user?.id) { setPageError('Supabase 연결 또는 로그인 정보를 확인해 주세요.'); return null; }
    setSaving(true); setPageError(''); setFeedback('');
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 25_000);
    try {
      const deadline = closesAt ? new Date(koreaDeadline(closesAt)) : null;
      if (deadline && Number.isNaN(deadline.getTime())) throw new Error('마감 시각을 확인해 주세요.');
      if (maximum && (!/^\d+$/.test(maximum) || Number(maximum) < 1 || Number(maximum) > 1000000)) {
        throw new Error('최대 응답 수는 1~1,000,000 사이의 정수로 입력해 주세요.');
      }
      // 화면 상태를 DB RPC가 받는 질문 형식으로 정규화합니다.
      const payload = questions.map((question) => ({
        id: question.id,
        prompt: question.prompt.trim(),
        type: question.type,
        required: Boolean(question.required),
        display_if: question.display_if ?? null,
        options: question.type === 'text' ? [] : (question.options ?? []).map((option) => option.trim()),
      }));
      // 설문 정보와 질문을 하나의 DB 트랜잭션에서 저장합니다.
      const storedTitle = title.trim() || '제목 없는 설문';
      const storedDescription = description.trim();
      const { data: saved, error: saveError } = await supabase.rpc('save_survey_with_collection_limits', {
        p_survey_id: surveyIdRef.current,
        p_expected_updated_at: serverSaveTime,
        p_title: storedTitle,
        p_description: storedDescription,
        p_questions: payload,
        p_basis_question_id: plan?.basisId ?? null,
        p_target_question_id: plan?.targetId ?? null,
        p_closes_at: deadline?.toISOString() ?? null,
        p_max_responses: maximum ? Number(maximum) : null,
      }).abortSignal(controller.signal);
      if (controller.signal.aborted || (saveError && !saveError.code)) {
        setPageError(routeSurveyId
          ? '서버 저장 여부를 확인하지 못했어요. 인터넷 연결을 확인한 뒤 다시 저장해 주세요.'
          : '서버 저장 여부를 확인하지 못했어요. 중복 생성을 피하려면 다시 저장하기 전에 새 탭에서 내 설문을 확인해 주세요.');
        return null;
      }
      if (saveError) throw saveError;
      const id = saved.id;
      surveyIdRef.current = id;
      const limits = { closesAt, maximum: maximum ? String(Number(maximum)) : '' };
      applySnapshot({ title: storedTitle, description: storedDescription, questions: payload, plan, limits });
      setSavedDraft(draftSnapshot(storedTitle, storedDescription, payload, plan, limits));
      clearEditorDraft(key, snapshot);
      setServerSaveTime(saved.updated_at);

      if (!routeSurveyId && !deferNavigation) {
        skipNextBlockRef.current = true;
        navigate(`/surveys/${id}/edit`, { replace: true });
      }
      setFeedback('설문과 질문을 저장했어요.');
      return saved;
    } catch (error) {
      if (error?.code === 'PT409') setConflict(true);
      else if (/응답이 제출된 설문의 질문 구조/.test(error?.message ?? '')) {
        setResponseCount(null);
        setConflict(true);
      } else setPageError(error?.message || '저장하지 못했어요. 질문 저장용 Supabase migration 적용 여부를 확인해 주세요.');
      return null;
    } finally {
      window.clearTimeout(timeout);
      setSaving(false);
    }
  }, [closesAt, maximum, description, navigate, plan, questions, routeSurveyId, title, user?.id, key, snapshot, applySnapshot, editorReady, conflict, serverSaveTime]);

  const changePublication = async (nextStatus) => {
    if (!editorReady || conflict) return;
    if (nextStatus === 'published') {
      // 발행 전에 먼저 사용자 친화적인 검증 메시지를 안내합니다.
      const validation = getSurveyPublishError(title, questions);
      if (validation) { setPageError(validation); return; }
    }
    // 발행 취소는 질문 편집 내용을 저장하지 않아도 실행할 수 있어야 합니다.
    const saved = nextStatus === 'published' ? await saveSurvey({ deferNavigation: true })
      : { id: surveyIdRef.current, updated_at: serverSaveTime };
    if (!saved?.id) return;
    setPublishing(true); setPageError('');
    // 발행 최종 검증과 권한 확인은 DB의 정책 및 트리거에서도 수행됩니다.
    try {
      const { data, error } = await supabase.from('surveys').update({ status: nextStatus })
        .eq('id', saved.id).eq('owner_id', user.id).eq('status', status)
        .eq('updated_at', saved.updated_at).select('status, updated_at').maybeSingle();
      if (error) setPageError(error.message || '발행 상태를 변경하지 못했어요.');
      else if (!data) setConflict(true);
      else {
        setStatus(nextStatus);
        setServerSaveTime(data.updated_at);
        setFeedback({ published: '설문을 발행했어요. 설정한 수집 한도가 적용돼요.', closed: '응답 수집을 마감했어요.', draft: '설문을 임시 저장 상태로 변경했어요.' }[nextStatus]);
      }
    } catch (error) { setPageError(error?.message || '발행 상태를 변경하지 못했어요.'); }
    finally {
      setPublishing(false);
      if (!routeSurveyId) {
        skipNextBlockRef.current = true;
        navigate(`/surveys/${saved.id}/edit`, { replace: true });
      }
    }
  };

  const edit = (patch, group) => {
    setFeedback('');
    dispatch({ type: 'edit', patch, group, at: Date.now() });
  };
  const setQuestions = update => {
    const next = update(questions);
    const removed = questions.find(question => !next.includes(question));
    if (removed && next.some(item => item.display_if?.question_id === removed.id)) {
      setPageError('다른 질문의 표시 기준으로 사용 중이에요. 연결된 표시 조건을 먼저 해제해 주세요.');
      return;
    }
    setPageError('');
    edit({ questions: next });
  };
  const updateQuestion = (id, changes, group) => edit({
    questions: questions.map(question => question.id === id ? { ...question, ...changes } : question),
  }, group);
  const addAnalysisExample = () => {
    const [basis, target] = [
      { prompt: '방문 유형은 무엇인가요?', options: ['첫 방문', '재방문'] },
      { prompt: '이번 방문에 얼마나 만족하셨나요?', options: ['만족', '보통', '불만족'] },
    ].map(example => ({ ...createQuestion(), ...example }));
    const first = questions[0];
    const hasOnlyPlaceholder = !routeSurveyId && questions.length === 1 && first.prompt === ''
      && first.type === 'single' && first.required && first.options.length === 2
      && first.options[0] === '선택지 1' && first.options[1] === '선택지 2';
    edit({
      questions: hasOnlyPlaceholder ? [basis, target] : [...questions, basis, target],
      plan: { basisId: basis.id, targetId: target.id },
    });
  };
  const isBusy = saving || publishing;
  const moveQuestion = (from, to) => {
    if (isBusy || conflict) return;
    const next = reorderQuestions(questions, from, to);
    if (next === questions) return;
    if (conditionError(next)) {
      setPageError('표시 기준 질문은 연결된 질문보다 앞에 있어야 해요. 표시 조건과 순서를 확인해 주세요.');
      return;
    }
    setPageError('');
    edit({ questions: next });
    setFeedback(`${from + 1}번 질문을 ${to + 1}번 위치로 옮겼어요.`);
    requestAnimationFrame(() => {
      const grip = document.getElementById(`grip-${questions[from].id}`);
      grip?.focus({ preventScroll: true });
      grip?.scrollIntoView({ block: 'nearest' });
    });
  };
  const canAddQuestion = !questionsLocked && !isBusy && !conflict && questions.length < questionLimit;
  const copyQuestion = index => {
    if (!canAddQuestion) return;
    const id = createId();
    edit({ questions: duplicateQuestion(questions, index, id) });
    setFeedback(`${index + 1}번 질문을 바로 아래에 복제했어요.`);
    requestAnimationFrame(() => document.getElementById(`question-${id}`)?.focus());
  };
  const historyEnabled = editorReady && !previewMode && !isBusy && !conflict;
  const canUndo = historyEnabled && history.past.length > 0;
  const canRedo = historyEnabled && history.future.length > 0;
  const moveHistory = useCallback(type => {
    dispatch({ type });
    setFeedback('');
    setPageError('');
  }, []);

  useEffect(() => {
    if (!historyEnabled) return;
    const shortcut = event => {
      if (event.defaultPrevented || event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)) return;
      if (event.target !== document.body && !event.target.closest?.('.survey-editor-page')) return;
      const key = event.key.toLowerCase();
      if (key !== 'z' && !(key === 'y' && event.ctrlKey && !event.shiftKey)) return;
      event.preventDefault();
      if (key === 'y' || event.shiftKey) {
        if (canRedo) moveHistory('redo');
      } else if (canUndo) moveHistory('undo');
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [historyEnabled, canUndo, canRedo, moveHistory]);

  if (!editorReady) {
    if (loadFailure && loadFailure.key === key) {
      const cached = readEditorDraft(key);
      return (
        <div className="survey-page">
          <Notice>{loadFailure.message} 기존 내용을 보호하기 위해 편집을 잠시 중단했어요.</Notice>
          <div className="survey-editor-actions">
            <button className="survey-button survey-button-primary" type="button" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>다시 불러오기</button>
            {cached && <DraftDownload snapshot={cached.snapshot} />}
            <Link className="survey-button survey-button-secondary" to="/surveys"><ArrowLeft size={16} />내 설문으로</Link>
          </div>
        </div>
      );
    }
    return <div className="survey-loading survey-editor-loading" role="status"><LoaderCircle className="survey-spinner" size={23} /> 설문을 불러오고 있어요…</div>;
  }

  const savedLimits = JSON.parse(savedDraft)?.limits ?? {};
  const confirmedClosed = collectionCheck?.id === routeSurveyId && collectionCheck?.version === serverSaveTime
    ? collectionCheck.closed : null;
  const collection = collectionStatus(status, {
    deadline: koreaDeadline(savedLimits.closesAt), maximum: savedLimits.maximum, count: responseCount, serverClosed: confirmedClosed,
  });
  const automaticClosure = automaticClosureHelp[collection];
  const linkClosed = collection === 'published' ? null : collection !== 'collecting';

  return (
    <section className="survey-page survey-editor-page">
      <div className="survey-editor-heading">
        <div><Link className="survey-back-link" to="/surveys"><ArrowLeft size={15} />내 설문</Link><h1>{routeSurveyId ? '설문 편집' : '새 설문 만들기'}</h1><p>질문을 작성하고 저장한 뒤, 응답자 미리보기에서 내용을 확인해요.</p></div>
        <div className="survey-editor-actions">
          <button className="survey-button survey-button-secondary" type="button" onClick={() => setPreviewMode((value) => !value)} aria-pressed={previewMode}><Eye size={16} />{previewMode ? '편집으로 돌아가기' : '미리보기'}</button>
          <button className="survey-button survey-button-secondary" type="button" onClick={saveSurvey} disabled={isBusy || conflict}><Save size={16} />{saving ? '저장 중…' : '임시 저장'}</button>
          {status === 'published' && <button className="survey-button survey-button-secondary" type="button" onClick={() => changePublication('draft')} disabled={isBusy || conflict}>발행 취소</button>}
          <button className="survey-button survey-button-primary" type="button" onClick={() => changePublication(status === 'published' ? 'closed' : 'published')} disabled={isBusy || conflict}>{publishing ? <LoaderCircle className="survey-spinner" size={16} /> : <Check size={16} />}{status === 'published' ? '응답 수집 마감' : status === 'closed' ? '응답 수집 재개' : '발행하기'}</button>
        </div>
      </div>
      {!previewMode && <div className="survey-history" role="group" aria-label="편집 기록">
        <button type="button" className="survey-button survey-button-secondary" disabled={!canUndo}
          aria-keyshortcuts="Control+Z Meta+Z" title="실행 취소 (Ctrl 또는 ⌘ + Z)" onClick={() => moveHistory('undo')}>
          <Undo2 size={16} />실행 취소
        </button>
        <button type="button" className="survey-button survey-button-secondary" disabled={!canRedo}
          aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y" title="다시 실행 (Ctrl 또는 ⌘ + Shift + Z)" onClick={() => moveHistory('redo')}>
          <Redo2 size={16} />다시 실행
        </button>
      </div>}
      {pageError && <Notice>{pageError}</Notice>}{feedback && <Notice tone="success">{feedback}</Notice>}
      {!routeSurveyId && !previewMode && !hasUnsavedChanges && !isBusy && !conflict &&
        <DraftImport draftKey={key} onRestore={draft => {
          edit(editorValues(draft));
          setPageError('');
          setFeedback('백업을 새 설문으로 복원했어요. 내용과 수집 설정을 확인한 뒤 저장해 주세요.');
          document.getElementById('survey-title')?.focus();
        }} />}
      {conflict && <Notice>
        설문이 변경되거나 응답이 접수되어 저장을 중단했어요. 최신본을 불러오기 전에 이 탭의 편집본을 내려받을 수 있어요.
        <div className="survey-editor-actions">
          <Link className="survey-button survey-button-secondary" to={`/surveys/${routeSurveyId}`} target="_blank" rel="noopener noreferrer">최신본 새 탭에서 확인</Link>
          <DraftDownload snapshot={snapshot} />
          <button className="survey-button survey-button-secondary" type="button" onClick={() => {
            if (hasUnsavedChanges && !window.confirm('이 탭의 편집 내용을 버리고 최신 저장본을 불러올까요?')) return;
            discardOnLoad.current = { key, snapshot };
            setLoadAttempt(attempt => attempt + 1);
          }}>최신본으로 다시 편집</button>
        </div>
      </Notice>}
      {selectedPlan && !plan && <Notice tone="info">질문 구성이 바뀌었어요. 기본 비교를 사용하려면 분류 질문과 비교 질문을 다시 선택하세요.</Notice>}
      {hasUnsavedChanges && !conflict && <div className="survey-notice survey-notice-info">
        {!draftStorage ? '임시 저장에 실패했어요. 나가기 전에 서버에 저장하거나 편집본을 내려받으세요.' :
          draftStorage === 'tab' ? '현재 탭에만 임시 저장했어요. 탭을 닫기 전에 서버에 저장하거나 편집본을 내려받으세요.' :
          localSaveTime ? `이 브라우저에 자동 임시 저장됨 · ${new Date(localSaveTime).toLocaleString('ko-KR')}. 서버에 반영하려면 변경 내용을 저장해 주세요.` : '임시 저장 중…'}
        <DraftDownload snapshot={snapshot} />
        {pageError && !routeSurveyId && <Link className="survey-button survey-button-secondary" to="/surveys" target="_blank" rel="noopener noreferrer">내 설문 확인 (새 탭)</Link>}
        {' '}<button className="survey-button survey-button-secondary" type="button" disabled={isBusy} onClick={() => {
          if (window.confirm('편집 중인 변경사항을 버릴까요?')) { applySnapshot(JSON.parse(savedDraft)); setFeedback(''); }
        }}>변경사항 버리기</button>
      </div>}
      {!hasUnsavedChanges && serverSaveTime && <Notice tone="info">마지막 서버 저장 · {new Date(serverSaveTime).toLocaleString('ko-KR')}
        {!conflict && <DraftDownload snapshot={snapshot} />}</Notice>}
      {questionsLocked && <Notice tone="info">{responseCount === null ? '응답 여부를 확인할 수 없어' : `응답 ${responseCount}건이 있어`} 질문 내용·유형·선택지와 필수 설정은 변경할 수 없어요. 질문 순서와 설문 제목·설명은 수정할 수 있습니다.</Notice>}
      {status === 'published' && <Notice tone="info">링크를 가진 사람은 로그인 없이 제목, 설명, 질문을 볼 수 있어요. 공개해도 되는 내용인지 확인한 뒤 링크를 공유하세요.</Notice>}
      {status === 'closed' && <Notice tone="info">수동으로 마감했어요. 같은 링크로 다시 받으려면 마감 시각과 응답 한도를 확인한 뒤 ‘응답 수집 재개’를 눌러 주세요.</Notice>}
      {automaticClosure && <Notice tone="info">{collectionLabels[collection]} 상태예요. {automaticClosure} 변경을 저장하면 같은 링크에 적용돼요.</Notice>}
      {collection === 'restricted' && <Notice tone="info">현재 공개 링크에서 응답을 받을 수 없어요. 최신 접수 건수와 수집 설정을 확인해 주세요.</Notice>}
      {previewMode ? <SurveyLivePreview title={title} description={description} questions={questions} /> : (
        <div className="survey-editor-layout" inert={isBusy ? '' : undefined}>
          <div className="survey-editor-main">
            {status !== 'draft' && routeSurveyId && <SurveyShareLink surveyId={routeSurveyId} closed={linkClosed} />}
            <div className="survey-editor-card survey-details-card"><div className="survey-card-heading"><span className="survey-step-number">01</span><div><h2>설문 기본 정보</h2><p>응답자가 보게 될 제목과 안내를 입력해요.</p></div></div>
              <label className="survey-field-label" htmlFor="survey-title">설문 제목</label><input id="survey-title" className="survey-text-input survey-title-input" value={title} onChange={(event) => edit({ title: event.target.value }, 'title')} maxLength={120} placeholder="예: 서비스 이용 경험을 들려주세요" /><div className="survey-input-meta">{title.length}/120자</div>
              <label className="survey-field-label" htmlFor="survey-description">설문 설명 <span>선택</span></label><textarea id="survey-description" aria-describedby="survey-description-help" className="survey-text-input survey-description-input" value={description} onChange={(event) => edit({ description: event.target.value }, 'description')} maxLength={500} placeholder={'수집 목적: 서비스 만족도 개선\n보관 기간: 작성자가 정한 기간\n삭제 문의: 응답자가 연락할 수 있는 문의처'} rows={3} />
              <p className="survey-editor-description-help" id="survey-description-help">응답자에게 공개되는 내용이에요. 실제 수집 목적, 보관 기간, 삭제 문의처를 적어 주세요.</p>
              <label className="survey-field-label" htmlFor="survey-closes-at">마감 시각 (한국 시간) <span>선택</span></label>
              <input id="survey-closes-at" className="survey-text-input" type="datetime-local" value={closesAt} onChange={event => edit({ closesAt: event.target.value }, 'closesAt')} />
              <label className="survey-field-label" htmlFor="survey-max-responses">최대 응답 수 <span>선택</span></label>
              <input id="survey-max-responses" className="survey-text-input" type="number" min="1" max="1000000" step="1" value={maximum} onChange={event => edit({ maximum: event.target.value }, 'maximum')} />
              <p className="survey-editor-description-help">둘 중 하나에 먼저 도달하면 새 응답 수집을 마감해요. 스팸으로 표시한 응답도 접수 한도에 포함돼요.</p>
            </div>
            <div className="survey-questions-heading"><div><span className="survey-step-number">02</span><div><h2>질문</h2><p>질문 번호를 끌거나 화살표를 눌러 순서를 바꿀 수 있어요.</p></div></div><button className="survey-button survey-button-secondary survey-add-question" type="button" disabled={!canAddQuestion} onClick={() => setQuestions((current) => [...current, createQuestion()])}><Plus size={16} />질문 추가</button></div>
            {questions.length >= questionLimit && <Notice tone="info">질문은 {questionLimit}개까지 추가하거나 복제할 수 있어요.</Notice>}
            {!questions.length && <div className="survey-no-questions">질문을 추가하면 설문이 완성돼요.</div>}
            <QuestionStack questions={questions} disabled={isBusy || conflict} onMove={moveQuestion}>{(question, index, grip) => <>
              <div className="survey-question-topline">{grip}<div className="survey-question-tools">
                <button className="survey-icon-action" type="button" disabled={conflict || index === 0} onClick={() => moveQuestion(index, index - 1)} aria-label={`${index + 1}번 질문 위로 이동`}><ArrowDown className="survey-arrow-up" size={16} /></button>
                <button className="survey-icon-action" type="button" disabled={conflict || index === questions.length - 1} onClick={() => moveQuestion(index, index + 1)} aria-label={`${index + 1}번 질문 아래로 이동`}><ArrowDown size={16} /></button>
                <button className="survey-icon-action survey-duplicate" type="button" disabled={!canAddQuestion} onClick={() => copyQuestion(index)} title="질문 복제" aria-label={`${index + 1}번 질문 복제`}><Copy size={16} /><span>복제</span></button>
                <button className="survey-icon-action survey-delete-action" type="button" disabled={questionsLocked} onClick={() => setQuestions((current) => current.filter((item) => item.id !== question.id))} aria-label={`${index + 1}번 질문 삭제`}><Trash2 size={16} /></button>
              </div></div>
              <label className="survey-field-label" htmlFor={`question-${question.id}`}>질문 내용</label><input id={`question-${question.id}`} className="survey-text-input" value={question.prompt} disabled={questionsLocked} onChange={(event) => updateQuestion(question.id, { prompt: event.target.value }, `prompt-${question.id}`)} maxLength={300} placeholder="무엇을 알고 싶으신가요?" />
              <div className="survey-question-settings"><label className="survey-select-label">응답 유형<select className="survey-select" value={question.type} disabled={questionsLocked} onChange={(event) => updateQuestion(question.id, { type: event.target.value })}><option value="single">객관식 · 하나 선택</option><option value="multiple">객관식 · 여러 개 선택</option><option value="text">주관식 · 짧은 답변</option></select></label><label className="survey-required-toggle"><input type="checkbox" checked={Boolean(question.required)} disabled={questionsLocked} onChange={(event) => updateQuestion(question.id, { required: event.target.checked })} /><span className="survey-toggle-track" /><span>필수 응답</span></label></div>
              {question.type !== 'text' && <div className="survey-options-editor"><span className="survey-field-label">선택지</span>{(question.options ?? []).map((option, optionIndex) => <div className="survey-option-row" key={`${question.id}-option-${optionIndex}`}><span className={question.type === 'single' ? 'survey-option-control survey-option-radio' : 'survey-option-control'} aria-hidden="true" /><input className="survey-text-input" aria-label={`${index + 1}번 질문 선택지 ${optionIndex + 1}`} value={option} disabled={questionsLocked} maxLength={120} onChange={(event) => updateQuestion(question.id, { options: question.options.map((item, i) => i === optionIndex ? event.target.value : item) }, `option-${question.id}-${optionIndex}`)} placeholder={`선택지 ${optionIndex + 1}`} /><button className="survey-icon-action survey-delete-action" type="button" disabled={questionsLocked} onClick={() => updateQuestion(question.id, { options: question.options.filter((_, i) => i !== optionIndex) })} aria-label={`선택지 ${optionIndex + 1} 삭제`}><X size={15} /></button></div>)}<button className="survey-add-option" type="button" disabled={questionsLocked} onClick={() => updateQuestion(question.id, { options: [...(question.options ?? []), ''] })}><Plus size={14} />선택지 추가</button></div>}
              <QuestionCondition questions={questions} index={index} locked={questionsLocked}
                onChange={display_if => { setPageError(''); updateQuestion(question.id, { display_if }); }} />
            </>}</QuestionStack>
            <button className="survey-add-question-bottom" type="button" disabled={!canAddQuestion} onClick={() => setQuestions((current) => [...current, createQuestion()])}><Plus size={17} />질문 추가하기</button>
            <button className="survey-button survey-button-secondary" type="button" disabled={!canAddQuestion}
              onClick={() => setQuestions(current => [...current, { ...createQuestion(), prompt: '얼마나 만족하셨나요? (1~5점)', options: [...ratingOptions] }])}><Plus size={17} />만족도 1~5점 질문 추가</button>
            <AnalysisPlanner questions={questions} plan={plan} onChange={value => edit({ plan: value })} locked={questionsLocked} onAddExample={addAnalysisExample} />
          </div>
          <aside className="survey-editor-aside"><div className="survey-editor-card survey-publish-card"><span className="survey-aside-kicker">수집 상태</span><span className={`survey-status survey-status-${collection}`}><span />{collectionLabels[collection]}</span><p>{status === 'published' ? '저장한 수집 설정과 마지막으로 조회한 접수 건수를 기준으로 표시해요.' : status === 'closed' ? '수집한 응답은 결과 화면에서 볼 수 있어요.' : '임시 저장한 설문은 나만 볼 수 있어요.'}</p><button className="survey-button survey-button-primary survey-full-button" type="button" onClick={saveSurvey} disabled={isBusy || conflict}><Save size={16} />{saving ? '저장 중…' : '변경 내용 저장'}</button><Link className="survey-back-link survey-aside-back" to="/surveys"><ArrowLeft size={14} />목록으로 돌아가기</Link>{status !== 'draft' && routeSurveyId && <Link className="survey-back-link survey-aside-back" to={`/surveys/${routeSurveyId}/responses`}><ArrowRight size={14} />응답 결과 보기</Link>}</div>
            <div className="survey-tip-card"><CircleHelp size={17} /><div><strong>응답이 있는 설문</strong><p>응답이 제출된 뒤에는 질문 내용과 선택지를 바꿀 수 없어요. 새 질문지로 운영하려면 새 설문을 만들어 주세요.</p></div></div>
          </aside>
        </div>
      )}
    </section>
  );
}
