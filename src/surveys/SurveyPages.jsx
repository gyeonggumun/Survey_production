import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CircleHelp,
  Copy,
  FilePlus2,
  FileText,
  LoaderCircle,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { supabase } from '../lib/supabase.js';
import { summarizeQuestion } from './resultAnalytics.js';
import { summarizeBranches } from './branchResults.js';
import BranchResults from './BranchResults.jsx';
import ParticipationReport from './ParticipationReport.jsx';
import { presetPeriod, readResultPeriod, resultPeriodBounds, writeResultPeriod } from './resultPeriod.js';
import { loadAnswersForResponses } from './resultPagination.js';
import { downloadResponsesCsv } from './resultExport.js';
import { readResultExportPages } from './resultExportPages.js';
import { resultScope, runResultQuery, summarizeCounts, useResultRpc } from './resultQueries.js';
import { createSurveyCopyPayload } from './surveyCopy.js';
import { branchState } from './questionConditions.js';
import SurveyShareLink from './SurveyShareLink.jsx';
import SurveyLivePreview from './SurveyLivePreview.jsx';
import CustomerInsights from './CustomerInsights.jsx';
import { formatRatingAverage, isRatingScale } from './ratingScale.js';
import { loadAnalysisPlan } from './analysisPlan.js';
import ResultCsvButton from './ResultCsvButton.jsx';
import ResultTextAnswers from './ResultTextAnswers.jsx';
import './surveys.css';
import './results.css';

import { collectionLabels, collectionStatus, statusLabels } from './surveyStatus.js';
const RESPONSES_PER_PAGE = 20;
const COLLECTION_CHECK_BATCH_SIZE = 6;
const DEFAULT_LIST_FILTERS = { filter: 'all', query: '' };

function errorText(error, fallback) {
  const detail = error?.message ? ` (${error.message})` : '';
  return `${fallback}${detail}`;
}

function formatDate(value) {
  if (!value) return '날짜 정보 없음';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '날짜 정보 없음';
  return new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' }).format(date);
}

function DatabaseNotice({ children, tone = 'error' }) {
  return <div className={`survey-notice survey-notice-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>{children}</div>;
}

export function SurveyListPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const showTrash = params.get('view') === 'trash';
  return <SurveyList key={`${user?.id}:${showTrash ? 'trash' : 'active'}`} userId={user?.id} showTrash={showTrash} />;
}

function readListFilters(key) {
  if (!key) return DEFAULT_LIST_FILTERS;
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    const filter = saved?.filter;
    return {
      filter: typeof filter === 'string' && Object.hasOwn(statusLabels, filter) ? filter : 'all',
      query: typeof saved?.query === 'string' ? saved.query : '',
    };
  } catch { return DEFAULT_LIST_FILTERS; }
}

function listedCollectionStatus(survey) {
  return collectionStatus(survey.status, {
    deadline: survey.closes_at, maximum: survey.max_responses, count: survey.responses?.[0]?.count,
    serverClosed: survey.serverClosed,
  });
}

function SurveyList({ userId, showTrash }) {
  const navigate = useNavigate();
  const [surveys, setSurveys] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const filtersKey = userId ? `moa:survey-list:v1:${userId}:${showTrash ? 'trash' : 'active'}` : null;
  const [{ filter, query }, setFilters] = useState(() => readListFilters(filtersKey));
  const [movingId, setMovingId] = useState('');
  const [copyingId, setCopyingId] = useState('');
  const [notice, setNotice] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    if (!filtersKey) return;
    try {
      if (filter === 'all' && !query) sessionStorage.removeItem(filtersKey);
      else sessionStorage.setItem(filtersKey, JSON.stringify({ filter, query }));
    } catch { /* 현재 화면에서는 검색과 필터를 계속 사용할 수 있습니다. */ }
  }, [filter, query, filtersKey]);

  useEffect(() => {
    const controller = new AbortController();
    async function loadSurveys() {
      if (!supabase || !userId) {
        setLoadError('Supabase 연결 또는 로그인 정보를 확인해 주세요.');
        setLoading(false);
        return;
      }
      setLoading(true);
      setLoadError('');
      const request = showTrash
        ? supabase.rpc('list_trashed_surveys').order('trashed_at', { ascending: false })
        : supabase.from('surveys').select('id, title, description, status, updated_at, closes_at, max_responses, responses(count)')
          .eq('owner_id', userId).order('updated_at', { ascending: false });
      const { data, error } = await request.abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      if (error) {
        setLoadError(showTrash ? '휴지통을 불러오지 못했어요. 잠시 후 다시 열어 주세요.' : '설문 목록을 불러오지 못했어요.');
        setSurveys([]);
        setLoading(false);
        return;
      }
      const rows = data ?? [];
      setSurveys(rows);
      setLoading(false);
      if (showTrash) return;

      const unchecked = rows.filter(survey => listedCollectionStatus(survey) === 'published');
      for (let start = 0; start < unchecked.length; start += COLLECTION_CHECK_BATCH_SIZE) {
        const batch = unchecked.slice(start, start + COLLECTION_CHECK_BATCH_SIZE);
        const results = await Promise.allSettled(batch.map(async ({ id }) => {
          const { data: closed, error: statusError } = await supabase.rpc('is_survey_closed', { p_survey_id: id })
            .abortSignal(controller.signal);
          return { id, closed: statusError ? null : closed };
        }));
        if (controller.signal.aborted) return;

        const confirmed = new Map();
        for (const result of results) {
          if (result.status === 'fulfilled' && typeof result.value.closed === 'boolean') {
            confirmed.set(result.value.id, result.value.closed);
          }
        }
        if (confirmed.size) setSurveys(current => current.map(survey => confirmed.has(survey.id)
          ? { ...survey, serverClosed: confirmed.get(survey.id) } : survey));
      }
    }
    loadSurveys().catch(() => {
      if (controller.signal.aborted) return;
      setLoadError('설문을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.');
      setLoading(false);
    });
    return () => controller.abort();
  }, [userId, showTrash, loadAttempt]);

  const visibleSurveys = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase('ko');
    return surveys.map((survey) => ({
      ...survey,
      collection: listedCollectionStatus(survey),
    })).filter((survey) => {
      const published = survey.collection === 'published' || survey.collection === 'collecting';
      const filterStatus = published ? 'published' : survey.collection === 'draft' ? 'draft' : 'closed';
      const matchesStatus = filter === 'all' || filterStatus === filter;
      const matchesQuery = !normalized || `${survey.title ?? ''} ${survey.description ?? ''}`.toLocaleLowerCase('ko').includes(normalized);
      return matchesStatus && matchesQuery;
    });
  }, [filter, query, surveys]);

  const moveSurvey = async (survey) => {
    if (movingId) return;
    if (!showTrash && !window.confirm(`“${survey.title || '제목 없는 설문'}”을(를) 휴지통으로 옮길까요? 응답 수집은 중단되며, 휴지통에서 질문과 응답을 함께 복구할 수 있어요.`)) return;
    setMovingId(survey.id);
    setLoadError('');
    setNotice('');
    try {
      const { data: status, error } = await supabase.rpc('set_survey_trashed', {
        p_survey_id: survey.id,
        p_trashed: !showTrash,
      });
      if (error) throw error;
      setSurveys(current => current.filter(item => item.id !== survey.id));
      setNotice(showTrash
        ? (status === 'closed' ? '설문을 복구했어요. 편집 화면에서 응답 수집을 재개할 수 있어요.' : '설문을 복구했어요. 내 설문에서 확인할 수 있어요.')
        : '휴지통으로 옮겼어요. 질문과 응답은 함께 보관됩니다.');
    } catch {
      setLoadError(showTrash ? '설문을 복구하지 못했어요. 잠시 후 다시 시도해 주세요.' : '설문을 휴지통으로 옮기지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setMovingId('');
    }
  };

  const copySurvey = async (survey) => {
    if (copyingId) return;
    setCopyingId(survey.id);
    setLoadError('');
    try {
      const { data: source, error: surveyError } = await supabase.from('surveys')
        .select('title, description').eq('id', survey.id).eq('owner_id', userId).maybeSingle();
      if (surveyError || !source) throw surveyError ?? new Error('원본 설문을 찾지 못했어요.');
      const { data: questions, error: questionError } = await supabase.from('questions')
        .select('id, prompt, type, required, options, display_if').eq('survey_id', survey.id).order('position', { ascending: true });
      if (questionError) throw questionError;
      const { data: newId, error: copyError } = await supabase.rpc('save_survey', createSurveyCopyPayload(source, questions ?? []));
      if (copyError || !newId) throw copyError ?? new Error('복사본 ID를 받지 못했어요.');
      navigate(`/surveys/${newId}/edit`);
    } catch (error) {
      setLoadError(errorText(error, '설문을 복제하지 못했어요.'));
    } finally { setCopyingId(''); }
  };

  return (
    <section className="survey-page">
      <div className="survey-page-heading">
        <div>
          <span className="survey-eyebrow">WORKSPACE</span>
          <h1>{showTrash ? '휴지통' : '내 설문'}</h1>
          <p>{showTrash ? '휴지통에 옮긴 설문을 질문·응답과 함께 복구할 수 있어요.' : '직접 만든 설문을 저장하고 관리해요.'}</p>
        </div>
        <div className="survey-editor-actions">
          {showTrash ? <Link className="survey-button survey-button-secondary" to="/surveys"><ArrowLeft size={16} />내 설문으로</Link> : <>
            <button className="survey-button survey-button-secondary" type="button" disabled={loading || Boolean(movingId || copyingId)}
              onClick={() => setLoadAttempt(value => value + 1)}>목록 새로고침</button>
            <Link className="survey-button survey-button-secondary" to="/surveys?view=trash"><Trash2 size={16} />휴지통</Link>
            <Link className="survey-button survey-button-primary" to="/surveys/new"><Plus size={17} />새 설문 만들기</Link>
          </>}
        </div>
      </div>

      {loadError && <DatabaseNotice>{loadError}</DatabaseNotice>}
      {notice && <DatabaseNotice tone="success">{notice}</DatabaseNotice>}
      <div className="survey-list-panel">
        <div className="survey-list-tools">
          {!showTrash && <div className="survey-filter-group" role="group" aria-label="설문 상태 필터">
            {Object.entries({ all: '전체', ...statusLabels }).map(([value, label]) => (
              <button key={value} className={filter === value ? 'survey-filter survey-filter-active' : 'survey-filter'} type="button"
                aria-pressed={filter === value} onClick={() => setFilters(current => ({ ...current, filter: value }))}>{label}</button>
            ))}
          </div>}
          <label className="survey-search-field">
            <span className="sr-only">설문 검색</span>
            <input type="search" placeholder="제목 또는 설명 검색" value={query} onChange={(event) => {
              const value = event.target.value;
              setFilters(current => ({ ...current, query: value }));
            }} />
          </label>
          {(query || filter !== 'all') && <button type="button" className="survey-button survey-button-secondary"
            onClick={() => setFilters(DEFAULT_LIST_FILTERS)}>{showTrash ? '검색 초기화' : '필터 초기화'}</button>}
        </div>

        {loading ? (
          <div className="survey-loading" role="status"><LoaderCircle className="survey-spinner" size={22} /> 설문을 불러오고 있어요…</div>
        ) : visibleSurveys.length ? (
          <div className="survey-list-items">
            {visibleSurveys.map((survey) => (
              <article className="survey-list-item" key={survey.id}>
                <div className="survey-list-icon"><FileText size={19} /></div>
                <div className="survey-list-copy">
                  {showTrash
                    ? <strong className="survey-list-title">{survey.title || '제목 없는 설문'}</strong>
                    : <Link to={`/surveys/${survey.id}`} className="survey-list-title">{survey.title || '제목 없는 설문'}</Link>}
                  <span className="survey-list-description">{survey.description || '설명 없음'} · {showTrash ? '이동' : '수정'} {formatDate(showTrash ? survey.trashed_at : survey.updated_at)}</span>
                </div>
                {!showTrash && <span className={`survey-status survey-status-${survey.collection}`}><span />{collectionLabels[survey.collection] ?? '상태 확인 필요'}</span>}
                <div className="survey-list-actions">
                  {showTrash ? <button className="survey-button survey-button-secondary" type="button" disabled={Boolean(movingId)} onClick={() => moveSurvey(survey)} aria-label={`${survey.title || '제목 없는 설문'} 복구`}>
                    {movingId === survey.id ? <LoaderCircle className="survey-spinner" size={16} /> : <RotateCcw size={16} />}복구
                  </button> : <>
                  <Link className="survey-icon-action" to={`/surveys/${survey.id}`} aria-label={`${survey.title} 미리보기`} title="미리보기"><span className="sr-only">미리보기</span><FileText size={17} /></Link>
                  <Link className="survey-icon-action" to={`/surveys/${survey.id}/edit`} aria-label={`${survey.title} 수정`} title="수정"><span className="sr-only">수정</span><ArrowRight size={17} /></Link>
                  <button className="survey-icon-action" type="button" disabled={copyingId === survey.id} onClick={() => copySurvey(survey)} aria-label={`${survey.title} 복제`} title="복제"><span className="sr-only">복제</span>{copyingId === survey.id ? <LoaderCircle className="survey-spinner" size={16} /> : <Copy size={16} />}</button>
                  <Link className="survey-icon-action" to={`/surveys/${survey.id}/responses`} aria-label={`${survey.title} 응답 결과`} title="응답 결과"><span className="sr-only">응답 결과</span><BarChart3 size={16} /></Link>
                  <button className="survey-icon-action survey-delete-action" type="button" disabled={Boolean(movingId)} onClick={() => moveSurvey(survey)} aria-label={`${survey.title || '제목 없는 설문'} 휴지통으로 이동`} title="휴지통으로 이동">{movingId === survey.id ? <LoaderCircle className="survey-spinner" size={16} /> : <Trash2 size={16} />}</button>
                  </>}
                </div>
              </article>
            ))}
          </div>
        ) : showTrash ? (
          <div className="survey-empty-state">
            <span className="survey-empty-icon"><Trash2 size={25} /></span>
            <h2>{surveys.length ? '검색 결과가 없어요' : '휴지통이 비어 있어요'}</h2>
          </div>
        ) : (
          <div className="survey-empty-state">
            <span className="survey-empty-icon"><FilePlus2 size={25} /></span>
            <h2>{surveys.length ? '검색 결과가 없어요' : '첫 설문을 만들어 보세요'}</h2>
            <p>{surveys.length ? '검색어나 상태 필터를 바꿔 다시 확인해 주세요.' : '설문 제목과 질문을 작성한 뒤 임시 저장하거나 발행할 수 있어요.'}</p>
            {surveys.length === 0 && <Link className="survey-button survey-button-primary" to="/surveys/new"><Plus size={17} />새 설문 만들기</Link>}
          </div>
        )}
      </div>
      <p className="survey-privacy-note"><CircleHelp size={15} /> 내 계정이 소유한 설문만 표시됩니다. 계정 간 접근은 Supabase RLS 정책으로 제한돼요.</p>
    </section>
  );
}

export function SurveyPreviewPage() {
  const { surveyId } = useParams();
  const { user } = useAuth();
  const [survey, setSurvey] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [serverClosed, setServerClosed] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      if (!supabase) {
        setError('Supabase 연결 설정을 확인해 주세요.');
        setLoading(false);
        return;
      }
      setLoading(true);
      setError('');
      const { data, error: surveyError } = await supabase.from('surveys')
        .select('id, title, description, status, owner_id, created_at, updated_at, closes_at, max_responses, responses(count)')
        .eq('id', surveyId)
        .maybeSingle();
      if (!active) return;
      if (surveyError || !data) {
        setError(errorText(surveyError, '설문을 찾을 수 없거나 열람 권한이 없어요.'));
        setSurvey(null);
        setQuestions([]);
        setLoading(false);
        return;
      }
      const [questionResult, closureResult] = await Promise.all([
        supabase.from('questions').select('id, prompt, type, required, options, position, display_if')
          .eq('survey_id', surveyId).order('position', { ascending: true }),
        data.status === 'published' ? supabase.rpc('is_survey_closed', { p_survey_id: surveyId }) : null,
      ]);
      if (!active) return;
      if (questionResult.error) setError(errorText(questionResult.error, '질문을 불러오지 못했어요.'));
      else {
        setSurvey(data);
        setQuestions(questionResult.data ?? []);
        setServerClosed(closureResult?.data ?? null);
      }
      setLoading(false);
    }
    load();
    return () => { active = false; };
  }, [surveyId]);

  if (loading) return <div className="survey-loading survey-editor-loading" role="status"><LoaderCircle className="survey-spinner" size={23} /> 설문을 불러오고 있어요…</div>;
  if (error || !survey) return <section className="survey-page"><DatabaseNotice>{error || '설문을 찾을 수 없어요.'}</DatabaseNotice><Link className="survey-button survey-button-secondary" to="/surveys"><ArrowLeft size={16} />내 설문으로</Link></section>;

  const collection = collectionStatus(survey.status, {
    deadline: survey.closes_at, maximum: survey.max_responses, count: survey.responses?.[0]?.count, serverClosed,
  });
  return (
    <section className="survey-page">
      <div className="survey-editor-heading">
        <div><Link className="survey-back-link" to="/surveys"><ArrowLeft size={15} />내 설문</Link><h1>설문 미리보기</h1><p>응답자 화면의 내용을 확인해요.</p></div>
        <div className="survey-editor-actions">
          <span className={`survey-status survey-status-${collection}`}><span />{collectionLabels[collection]}</span>
          {survey.owner_id === user?.id && <Link className="survey-button survey-button-primary" to={`/surveys/${survey.id}/edit`}>편집하기<ArrowRight size={16} /></Link>}
        </div>
      </div>
      {survey.status !== 'draft' && survey.owner_id === user?.id && <SurveyShareLink surveyId={survey.id} closed={collection === 'published' ? null : collection !== 'collecting'} />}
      <SurveyLivePreview title={survey.title} description={survey.description} questions={questions} />
    </section>
  );
}

function useResultPeriod() {
  const [params, setParams] = useSearchParams();
  const period = readResultPeriod(params);
  const setPreset = preset => setParams(writeResultPeriod(params, preset,
    preset === 'custom' ? (period.start ? period : presetPeriod('month')) : undefined));
  const setCustom = dates => setParams(writeResultPeriod(params, 'custom', dates), { replace: true });
  return { ...period, search: params.toString(), setPreset, setCustom };
}

function FilteredResponsesEmpty({ onReset }) {
  return <div className="survey-empty-state"><h2>선택한 기간에 응답이 없어요</h2><button type="button" className="survey-button survey-button-secondary" onClick={onReset}>전체 기간 보기</button></div>;
}

function EmptySurveyResponses({ survey, icon: Icon }) {
  const { data: closed, loading, timeoutMessage, retry } = useResultRpc('is_survey_closed',
    survey.status === 'published' ? { p_survey_id: survey.id } : null);
  const editPath = `/surveys/${survey.id}/edit`;
  let nextAction;
  if (survey.status === 'draft') {
    nextAction = <><p>설문을 발행하면 응답을 받을 수 있어요.</p>
      <Link className="survey-button survey-button-primary" to={editPath}>편집 화면에서 발행하기</Link></>;
  } else if (survey.status === 'closed' || closed === true) {
    nextAction = <><p>현재 응답을 받지 않아요. 편집 화면에서 마감이나 공개 제한 상태를 확인하세요.</p>
      <Link className="survey-button survey-button-secondary" to={editPath}>수집 상태 확인</Link></>;
  } else if (loading) {
    nextAction = <p role="status">응답을 받을 수 있는지 확인하고 있어요.</p>;
  } else if (closed === false) {
    nextAction = <SurveyShareLink surveyId={survey.id} />;
  } else {
    nextAction = <><p role="status">{timeoutMessage || '현재 수집 상태를 확인하지 못했어요.'}</p>
      <button type="button" className="survey-button survey-button-secondary" onClick={retry}>수집 상태 다시 확인</button></>;
  }

  return <div className="survey-empty-state">
    <span className="survey-empty-icon"><Icon size={25} /></span><h2>표시할 유효 응답이 없어요</h2>{nextAction}
  </div>;
}

export function SurveyResponsesPage() {
  const { surveyId } = useParams();
  const period = useResultPeriod();
  const params = new URLSearchParams(period.search);
  const showSpam = params.get('spam') === '1';
  params.delete('spam');
  const summarySearch = params.toString();
  if (!showSpam) params.set('spam', '1');
  return <SurveyResponses key={JSON.stringify([surveyId, period.start, period.end, period.invalid, showSpam])}
    surveyId={surveyId} period={period} showSpam={showSpam} summarySearch={summarySearch} toggleSpamSearch={params.toString()} />;
}

function SurveyResponses({ surveyId, period, showSpam, summarySearch, toggleSpamSearch }) {
  const { user } = useAuth();
  const { start, end, invalid, setPreset } = period;
  const [survey, setSurvey] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [responses, setResponses] = useState([]);
  const [answers, setAnswers] = useState([]);
  const [navigation, setNavigation] = useState({ starts: [null], upper: null });
  const [hasNext, setHasNext] = useState(false);
  const [totalResponses, setTotalResponses] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionNotice, setActionNotice] = useState(null);
  const [moderatingId, setModeratingId] = useState(null);
  const [reload, setReload] = useState(0);
  const { starts, upper } = navigation;
  const cursor = starts.at(-1);

  useEffect(() => {
    async function loadResponses(signal) {
      if (!supabase || !user?.id) {
        setError('Supabase 연결 또는 로그인 정보를 확인해 주세요.');
        setLoading(false);
        return;
      }
      setLoading(true);
      setError('');
      const { data: surveyData, error: surveyError } = await supabase.from('surveys')
        .select('id, title, status')
        .eq('id', surveyId)
        .eq('owner_id', user.id)
        .abortSignal(signal)
        .maybeSingle();
      if (signal.aborted) return;
      if (surveyError || !surveyData) {
        setError(errorText(surveyError, '설문을 찾을 수 없거나 열람 권한이 없어요.'));
        setLoading(false);
        return;
      }
      if (invalid) {
        setSurvey(surveyData);
        setLoading(false);
        return;
      }
      const responseQuery = supabase.from('responses').select('id, submitted_at', upper ? {} : { count: 'exact' })
        .eq('survey_id', surveyId).eq('is_spam', showSpam);
      if (start && end) {
        const { from, before } = resultPeriodBounds(start, end);
        responseQuery.gte('submitted_at', from).lt('submitted_at', before);
      }
      const boundary = cursor ?? upper;
      if (boundary) {
        // 두 정렬 열을 함께 비교해 제출 시각이 같은 응답도 건너뛰지 않습니다.
        const { submitted_at: timestamp, id } = boundary;
        const idComparison = cursor ? 'lt' : 'lte';
        responseQuery.or(`submitted_at.lt.${timestamp},and(submitted_at.eq.${timestamp},id.${idComparison}.${id})`);
      }
      const [questionResult, responseResult] = await Promise.all([
        supabase.from('questions').select('id, prompt, type, position, display_if').eq('survey_id', surveyId)
          .order('position', { ascending: true }).abortSignal(signal),
        responseQuery.order('submitted_at', { ascending: false }).order('id', { ascending: false })
          .limit(RESPONSES_PER_PAGE + 1).abortSignal(signal),
      ]);
      if (signal.aborted) return;
      if (questionResult.error || responseResult.error) {
        setError('응답 결과를 불러오지 못했어요. 응답 SQL과 소유자 RLS 정책을 적용했는지 확인해 주세요.');
        setLoading(false);
        return;
      }
      const fetchedRows = responseResult.data ?? [];
      const responseRows = fetchedRows.slice(0, RESPONSES_PER_PAGE);
      let answerRows;
      try {
        answerRows = await loadAnswersForResponses(supabase, responseRows.map((response) => response.id), { signal });
      } catch (answerError) {
        if (signal.aborted) return;
        setError(errorText(answerError, '응답 내용을 불러오지 못했어요.'));
        setLoading(false);
        return;
      }
      if (signal.aborted) return;
      setSurvey(surveyData);
      setQuestions(questionResult.data ?? []);
      setResponses(responseRows);
      setAnswers(answerRows);
      if (!upper) setTotalResponses(responseResult.count ?? responseRows.length);
      setHasNext(fetchedRows.length > RESPONSES_PER_PAGE);
      setLoading(false);
    }
    return runResultQuery(loadResponses, message => {
      setError(message || '응답 결과를 불러오지 못했어요.');
      setLoading(false);
    });
  }, [cursor, upper, surveyId, user?.id, start, end, invalid, showSpam, reload]);

  function refreshResponses() {
    setNavigation({ starts: [null], upper: null });
    setReload(value => value + 1);
  }

  async function moveResponse(responseId) {
    if (moderatingId) return;
    setModeratingId(responseId);
    setActionNotice(null);
    try {
      const { data, error: updateError } = await supabase.from('responses').update({ is_spam: !showSpam })
        .eq('survey_id', surveyId).eq('id', responseId).eq('is_spam', showSpam).select('id').maybeSingle();
      if (updateError) throw updateError;
      setActionNotice(data ? { tone: 'success', message: showSpam ? '응답을 복원했어요.' : '스팸으로 표시했어요. 분석과 CSV에서 제외됩니다.' }
        : { tone: 'info', message: '응답 상태가 바뀌어 목록을 새로 불러왔어요.' });
      refreshResponses();
    } catch {
      setActionNotice({ tone: 'error', message: '응답 상태를 변경하지 못했어요. 잠시 후 다시 시도해 주세요.' });
    } finally {
      setModeratingId(null);
    }
  }

  function renderResponseAnswers(responseId) {
    const values = Object.fromEntries(answers.filter(answer => answer.response_id === responseId)
      .map(answer => [answer.question_id, answer.value]));
    const visible = new Set(branchState(questions, values).visible.map(question => question.id));
    return questions.map(question => {
      const value = values[question.id];
      const text = Array.isArray(value) ? value.join(', ') : String(value ?? '').trim();
      const empty = visible.has(question.id) ? '응답 없음' : '표시 조건에 따라 건너뜀';
      return <div className="survey-response-answer" key={question.id}><strong>{question.prompt}</strong><span>{text || empty}</span></div>;
    });
  }

  if (loading) return <div className="survey-loading survey-editor-loading" role="status"><LoaderCircle className="survey-spinner" size={23} /> 응답을 불러오고 있어요…</div>;
  if (error || !survey) return <section className="survey-page"><DatabaseNotice>{error || '설문을 찾을 수 없어요.'}</DatabaseNotice><button type="button" className="survey-button survey-button-secondary" onClick={() => setReload(value => value + 1)}>다시 불러오기</button><Link className="survey-button survey-button-secondary" to="/surveys"><ArrowLeft size={16} />내 설문으로</Link></section>;

  return (
    <section className="survey-page">
      <div className="survey-editor-heading">
        <div><Link className="survey-back-link" to={`/surveys/${surveyId}`}><ArrowLeft size={15} />설문 미리보기</Link><h1>응답 결과</h1><p>{survey.title}</p></div>
        <div className="survey-editor-actions">
          <Link className="survey-button survey-button-secondary" to={{ pathname: `/results/${surveyId}`, search: summarySearch }}><BarChart3 size={15} />요약 분석</Link>
          <Link className="survey-button survey-button-secondary" to={{ pathname: `/surveys/${surveyId}/responses`, search: toggleSpamSearch }}>{showSpam ? '유효 응답 보기' : '스팸 응답 보기'}</Link>
          <Link className="survey-button survey-button-secondary" to={`/surveys/${surveyId}/edit`}>설문 편집<ArrowRight size={16} /></Link>
          {!invalid && <button className="survey-button survey-button-secondary" type="button" disabled={moderatingId !== null} onClick={refreshResponses}>목록 새로고침</button>}
        </div>
      </div>
      {actionNotice && <DatabaseNotice tone={actionNotice.tone}>{actionNotice.message}</DatabaseNotice>}
      {invalid ? <DatabaseNotice>요약 분석에서 시작일과 종료일을 확인해 주세요.</DatabaseNotice> :
        <p role="status">{start ? start + ' ~ ' + end : '전체 기간'} · {showSpam ? '스팸 응답' : '응답'} {totalResponses}건{upper && ' (첫 조회 기준)'}</p>}
      {responses.length ? (
        <div className="survey-response-list">
          {responses.map((response) => (
            <article className="survey-response-card" key={response.id}>
              <h2>응답</h2>
              <time>{response.submitted_at && !Number.isNaN(new Date(response.submitted_at).getTime()) ? new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(response.submitted_at)) : '시간 정보 없음'}</time>
              <div className="survey-response-answers">
                {renderResponseAnswers(response.id)}
              </div>
              <button className="survey-button survey-button-secondary survey-response-moderation" type="button"
                disabled={moderatingId !== null} onClick={() => moveResponse(response.id)}>
                {moderatingId === response.id ? '변경 중…' : showSpam ? '유효 응답으로 복원' : '스팸으로 표시'}
              </button>
            </article>
          ))}
        </div>
      ) : invalid ? null : cursor ? <div className="survey-empty-state"><h2>이 페이지에 표시할 응답이 없어요</h2><p>이전 페이지로 돌아가거나 목록을 새로고침해 주세요.</p></div> : start ? <FilteredResponsesEmpty onReset={() => setPreset('all')} /> : showSpam ?
        <div className="survey-empty-state"><h2>스팸으로 표시한 응답이 없어요</h2></div> :
        <EmptySurveyResponses survey={survey} icon={FileText} />}
      {(cursor || hasNext) && <nav className="survey-pagination" aria-label="응답 페이지">
        <span>{starts.length} 페이지</span>
        <div>
          <button className="survey-button survey-button-secondary" type="button" disabled={!cursor || moderatingId !== null}
            onClick={() => setNavigation({ starts: starts.slice(0, -1), upper })}>이전</button>
          <button className="survey-button survey-button-secondary" type="button" disabled={!hasNext || moderatingId !== null}
            onClick={() => setNavigation({ starts: [...starts, responses.at(-1)], upper: upper ?? responses[0] })}>다음</button>
        </div>
      </nav>}
    </section>
  );
}

export function ResultsIndexPage() {
  const { user } = useAuth();
  const [surveys, setSurveys] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    async function load(signal) {
      if (!supabase || !user?.id) {
        setError('Supabase 연결 또는 로그인 정보를 확인해 주세요.');
        setLoading(false);
        return;
      }
      setLoading(true);
      setError('');
      const { data, error: queryError } = await supabase.from('surveys')
        .select('id, title, status, updated_at')
        .eq('owner_id', user.id)
        .order('updated_at', { ascending: false }).abortSignal(signal);
      if (signal.aborted) return;
      if (queryError) setError(errorText(queryError, '설문 목록을 불러오지 못했어요.'));
      else setSurveys(data ?? []);
      setLoading(false);
    }
    return runResultQuery(load, message => {
      setError(message || '설문 목록을 불러오지 못했어요.');
      setLoading(false);
    });
  }, [user?.id, attempt]);

  return (
    <section className="survey-page">
      <div className="survey-page-heading"><div><span className="survey-eyebrow">RESPONSE INSIGHTS</span><h1>응답 분석</h1><p>발행된 설문의 응답과 질문별 결과를 확인해요.</p></div></div>
      {error ? <DatabaseNotice>{error} <button type="button" className="survey-button survey-button-secondary" onClick={() => setAttempt(value => value + 1)}>다시 불러오기</button></DatabaseNotice>
        : loading ? <div className="survey-loading" role="status"><LoaderCircle className="survey-spinner" size={22} /> 설문을 불러오고 있어요…</div> : surveys.length ? (
        <div className="survey-list-panel survey-results-survey-list">
          {surveys.map((survey) => <Link className="survey-list-item" to={`/results/${survey.id}`} key={survey.id}><span className="survey-list-icon"><FileText size={19} /></span><span className="survey-list-copy"><strong className="survey-list-title">{survey.title || '제목 없는 설문'}</strong><span className="survey-list-description">{statusLabels[survey.status]} · 수정 {formatDate(survey.updated_at)}</span></span><ArrowRight size={17} /></Link>)}
        </div>
      ) : <div className="survey-empty-state"><span className="survey-empty-icon"><FileText size={25} /></span><h2>설문이 아직 없어요</h2><p>설문을 만들고 발행하면 결과를 확인할 수 있어요.</p><Link className="survey-button survey-button-primary" to="/surveys/new"><Plus size={16} />새 설문 만들기</Link></div>}
    </section>
  );
}

export function ResultsDetailPage() {
  const { surveyId } = useParams();
  const { user } = useAuth();
  const [survey, setSurvey] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [analysisSettings, setAnalysisSettings] = useState({ plan: null, failed: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    async function loadResults(signal) {
      if (!supabase || !user?.id) {
        setError('Supabase 연결 또는 로그인 정보를 확인해 주세요.');
        setLoading(false);
        return;
      }
      setLoading(true);
      setError('');
      const { data: surveyData, error: surveyError } = await supabase.from('surveys')
        .select('id, title, status')
        .eq('id', surveyId)
        .eq('owner_id', user.id)
        .abortSignal(signal)
        .maybeSingle();
      if (signal.aborted) return;
      if (surveyError || !surveyData) {
        setError(errorText(surveyError, '설문을 찾을 수 없거나 열람 권한이 없어요.'));
        setLoading(false);
        return;
      }
      const [questionResult, settings] = await Promise.all([
        supabase.from('questions').select('id, prompt, type, options, position, display_if')
          .eq('survey_id', surveyId).order('position', { ascending: true }).abortSignal(signal),
        loadAnalysisPlan(supabase, user.id, surveyId, signal)
          .then(plan => ({ plan, failed: false }), () => ({ plan: null, failed: true })),
      ]);
      if (signal.aborted) return;
      if (questionResult.error) {
        setError('응답 데이터를 읽지 못했어요. 응답 SQL과 소유자 RLS 정책 적용을 확인해 주세요.');
        setLoading(false);
        return;
      }
      setSurvey(surveyData);
      setQuestions(questionResult.data ?? []);
      setAnalysisSettings(settings);
      setLoading(false);
    }
    return runResultQuery(loadResults, message => {
      setError(message || '응답 분석을 불러오지 못했어요.');
      setLoading(false);
    });
  }, [surveyId, user?.id, attempt]);

  if (loading) return <div className="survey-loading survey-editor-loading" role="status"><LoaderCircle className="survey-spinner" size={23} /> 결과를 불러오고 있어요…</div>;
  if (error || !survey) return <section className="survey-page"><DatabaseNotice>{error || '설문을 찾을 수 없어요.'}</DatabaseNotice><button type="button" className="survey-button survey-button-secondary" onClick={() => setAttempt(value => value + 1)}>다시 불러오기</button><Link className="survey-button survey-button-secondary" to="/results"><ArrowLeft size={16} />분석 목록으로</Link></section>;

  return <ResultsReport key={survey.id} survey={survey} questions={questions} analysisSettings={analysisSettings} />;
}

function ResultsReport({ survey, questions, analysisSettings }) {
  const surveyId = survey.id;
  const { preset, start, end, invalid, search, setPreset, setCustom } = useResultPeriod();
  const scope = resultScope(surveyId, invalid ? '' : start, invalid ? '' : end);
  const scopeKey = JSON.stringify(scope);
  const { data: report, loading, failed, timeoutMessage, retry } = useResultRpc('get_survey_result_summary',
    invalid ? null : { ...scope, p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
  const responseCount = report?.count ?? 0;
  const branches = responseCount ? summarizeBranches(questions, report) : null;
  const recent = report?.recent ?? [];
  const dateTime = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });

  function downloadResponses(signal, onProgress) {
    return downloadResponsesCsv(survey.title, questions, readResultExportPages(supabase, scope, signal), signal, onProgress);
  }

  return (
    <section className="survey-page">
      <div className="survey-editor-heading">
        <div><Link className="survey-back-link" to="/results"><ArrowLeft size={15} />응답 분석</Link><h1>{survey.title}</h1><p>{report && `전체 응답 ${report.allCount}건 · `}질문 {questions.length}개</p></div>
        <div className="survey-editor-actions">
          {responseCount > 0 && <ResultCsvButton key={scopeKey} onDownload={downloadResponses}>응답 CSV 내려받기</ResultCsvButton>}
          <Link className="survey-button survey-button-secondary" to={{ pathname: `/surveys/${surveyId}/responses`, search }}>개별 응답 보기<ArrowRight size={15} /></Link>
          <Link className="survey-button survey-button-secondary" to={`/surveys/${surveyId}/edit`}>설문 편집<ArrowRight size={15} /></Link>
        </div>
      </div>
      <section className="survey-result-card insights-panel" aria-label="응답 기간 필터">
        <div className="insights-controls">
          <label>분석 기간<select value={preset} onChange={event => setPreset(event.target.value)}>
            <option value="all">전체 기간</option><option value="week">최근 7일</option>
            <option value="30days">최근 30일</option><option value="month">이번 달</option><option value="custom">직접 선택</option>
          </select></label>
          {preset === 'custom' && <>
            <label>시작일<input type="date" value={start} max={end || '9999-12-31'} onChange={event => setCustom({ start: event.target.value, end })} /></label>
            <label>종료일<input type="date" value={end} min={start} max="9999-12-31" onChange={event => setCustom({ start, end: event.target.value })} /></label>
          </>}
        </div>
        {invalid && <p role="alert">시작일과 종료일을 날짜 순서대로 입력해 주세요.</p>}
        {loading && <p role="status">선택한 기간의 결과를 불러오고 있어요…</p>}
        {failed && <DatabaseNotice>{timeoutMessage || '분석 결과를 불러오지 못했어요.'} <button className="survey-button survey-button-secondary" type="button" onClick={retry}>다시 불러오기</button></DatabaseNotice>}
        {report && <p role="status">{start ? start + ' ~ ' + end : '전체 기간'} · 응답 {responseCount}건</p>}
      </section>
      {responseCount > 0 && <div className="results-summary-grid" aria-label="응답 요약"><article className="results-summary-card"><span className="results-summary-icon"><BarChart3 size={18} /></span><span>기간 내 응답</span><strong>{responseCount}</strong></article><article className="results-summary-card"><span className="results-summary-icon results-summary-icon-blue"><FileText size={18} /></span><span>질문 수</span><strong>{questions.length}</strong></article><article className="results-summary-card"><span className="results-summary-icon results-summary-icon-orange"><FileText size={18} /></span><span>최근 응답</span><strong className="results-date-value">{recent[0] ? dateTime.format(new Date(recent[0].submitted_at)) : '시간 정보 없음'}</strong></article></div>}
      {!invalid && <ParticipationReport scope={scope} questions={questions} />}
      {analysisSettings.failed && <DatabaseNotice>저장한 기본 비교 설정을 불러오지 못했어요. 새로고침하거나 비교 질문을 직접 선택해 주세요.</DatabaseNotice>}
      <CustomerInsights surveyId={surveyId} title={survey.title} plan={analysisSettings.plan} questions={questions} report={report} scope={scope} start={start} end={end} />
      {branches?.size > 0 && <BranchResults branches={branches} count={responseCount} />}
      {responseCount > 0 && questions.map((item, index) => {
        const question = summarizeCounts(item, report.questions[item.id]);
        const branch = branches.get(item.id);
        return (
        <article className="survey-result-card" key={question.id} id={`result-${question.id}`}>
          <header className="survey-result-heading"><span className="survey-result-number">질문 {String(index + 1).padStart(2, '0')}</span><h2>{question.prompt}</h2><span className="survey-result-response-count">응답 {question.total}건</span></header>
          {branch && <p className="branch-summary">표시 {branch.shown}건 중 답변 {branch.answered}건 · 응답률 {branch.rate}</p>}
          {isRatingScale(item) && question.total > 0 && <p className="survey-result-footnote">평균 {formatRatingAverage(question)}</p>}
          {branch?.shown === 0 ? <p className="survey-result-empty">이 기간에 표시 조건을 충족한 제출 건이 없어요.</p> : question.type === 'text' ? (
            question.total > 0 ? <ResultTextAnswers key={scopeKey} label={`주관식 응답 ${question.total}건 보기`}
              scope={scope} questionId={question.id} total={question.total} /> : <p className="survey-result-empty">아직 주관식 응답이 없어요.</p>
          ) : (
            <div className="survey-result-options">{question.options.map(({ label, count, percentage }) => <div className="survey-result-option" key={label}><div className="survey-result-option-label"><span>{label}</span><strong>{count}명 <small>({percentage}%)</small></strong></div><div className="survey-result-bar"><span style={{ width: `${percentage}%` }} /></div></div>)}{question.type === 'multiple' && <p className="survey-result-footnote">복수 선택 비율은 응답자 기준이며, 합계가 100%를 넘을 수 있습니다.</p>}</div>
          )}
        </article>
      );
      })}
      {report && responseCount === 0 && (start ? <FilteredResponsesEmpty onReset={() => setPreset('all')} /> :
        <EmptySurveyResponses survey={survey} icon={BarChart3} />)}
      {recent.length > 0 && <div className="survey-result-time-card"><h2>최근 제출</h2>{recent.map(response => <time key={response.id} dateTime={response.submitted_at}>{dateTime.format(new Date(response.submitted_at))}</time>)}</div>}
    </section>
  );
}

export { summarizeQuestion };
