import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.js';

const PAGE_SIZE = 20;
const reportViews = [['pending', '미처리 신고'], ['suspended', '차단 중'], ['resolved', '처리 완료']];
const reasons = {
  phishing: '피싱 또는 사기 의심',
  personal_data: '과도한 개인정보 수집',
  spam: '스팸 또는 광고',
  other: '기타 공개 설문 문제',
};
const actions = { dismissed: '신고 종결', suspended: '공개 차단', restore: '차단 해제' };
const dateTime = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul' });

function formatWait(reportedAt, now) {
  const hours = Math.max(0, Math.floor((now - Date.parse(reportedAt)) / 3_600_000));
  if (hours < 1) return '1시간 미만';
  if (hours < 24) return `${hours}시간`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days}일 ${hours % 24}시간` : `${days}일`;
}

export default function OperationsReports() {
  const [view, setView] = useState('pending');
  const [sort, setSort] = useState('newest');
  const [starts, setStarts] = useState([null]);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [review, setReview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const cursor = starts.at(-1);
  const queryView = view === 'pending' && sort === 'oldest' ? 'pending_oldest' : view;
  const now = Date.now();

  useEffect(() => {
    let active = true;
    setRows(null);
    setError('');
    async function load() {
      try {
        const result = await supabase.rpc('operations_report_queue', {
          p_view: queryView, p_before: cursor?.reported_at ?? null, p_before_id: cursor?.id ?? null,
        });
        if (result.error) throw result.error;
        if (active) setRows(result.data);
      } catch (failure) {
        if (!active) return;
        if (failure?.code === '42501') setError('현재 세션에서 신고 목록을 볼 권한이 없어요. 운영자 권한 또는 2단계 인증 상태를 확인해 주세요.');
        else if (failure?.code === '22023' && queryView === 'pending_oldest') setError('오래된 순 조회를 사용할 수 없어요. 최신순으로 바꿔 확인해 주세요.');
        else setError('신고 목록을 불러오지 못했어요.');
      }
    }
    load();
    return () => { active = false; };
  }, [queryView, cursor, attempt]);

  async function applyReview() {
    if (!review || busy) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const result = await supabase.rpc('operations_review_report', { p_report_id: review.id, p_action: review.action });
      if (result.error) throw result.error;
      setNotice(result.data ? '신고 처리 내역을 저장했어요.' : '이미 상태가 변경됐어요. 목록을 다시 불러왔습니다.');
      setReview(null);
      setStarts([null]);
      setAttempt(value => value + 1);
    } catch (failure) {
      // 권한을 잃은 세션에서 이전 목록을 계속 노출하지 않습니다.
      if (failure?.code === '42501') {
        setRows(null);
        setReview(null);
      }
      setError('신고를 처리하지 못했어요. 권한과 신고의 현재 상태를 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="survey-result-card" aria-labelledby="report-queue-title">
    <h2 id="report-queue-title">설문 신고 관리</h2>
    <div className="operations-queue-actions">
      <label className="survey-select-label">신고 상태
        <select className="survey-select" value={view} disabled={busy} onChange={event => {
          setView(event.target.value); setStarts([null]); setReview(null); setNotice('');
        }}>
          {reportViews.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {view === 'pending' && <label className="survey-select-label">접수 순서
        <select className="survey-select" value={sort} disabled={busy} onChange={event => {
          setSort(event.target.value); setRows(null); setStarts([null]); setReview(null); setNotice('');
        }}>
          <option value="newest">최신순</option>
          <option value="oldest">오래된 순</option>
        </select>
      </label>}
      <button type="button" className="survey-button survey-button-secondary" disabled={busy}
        onClick={() => { setStarts([null]); setReview(null); setNotice(''); setAttempt(value => value + 1); }}>목록 새로고침</button>
    </div>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {!rows && !error && <p role="status">신고 목록을 불러오고 있어요.</p>}
    {rows?.length === 0 && <p>이 상태에 해당하는 신고가 없어요.</p>}
    {rows?.slice(0, PAGE_SIZE).map(row => (
      <article className="operations-report-row" key={row.id}>
        <h3>{row.title}</h3>
        <p>{reasons[row.reason]} · 접수 <time dateTime={row.reported_at}>{dateTime.format(new Date(row.reported_at))}</time>
          {view === 'pending' && <> · <strong>대기 {formatWait(row.reported_at, now)}</strong></>}</p>
        {row.reviewed_at && <p>{row.restored_at ? '차단 해제' : actions[row.decision]} · {dateTime.format(new Date(row.restored_at ?? row.reviewed_at))}</p>}
        <div className="operations-queue-actions">
          {row.can_open && <a href={`/s/${row.survey_id}`} target="_blank" rel="noopener noreferrer">공개 설문 열기 (새 탭)</a>}
          {view !== 'resolved' && (view === 'pending' ? ['dismissed', 'suspended'] : ['restore']).map(action =>
            <button type="button" className="survey-button survey-button-secondary" key={action} disabled={busy || Boolean(review)}
              onClick={() => setReview({ id: row.id, action })}>{actions[action]}</button>)}
        </div>
        {review?.id === row.id && <div className="operations-queue-actions">
          <p>{review.action === 'suspended' ? '공개 설문을 숨기고 새 응답 접수를 중지합니다.' :
            review.action === 'restore' ? '이 신고의 차단을 해제합니다. 다른 차단이나 마감 조건은 계속 적용됩니다.' :
              '이 신고를 처리 완료로 이동합니다.'}</p>
          <button type="button" className="survey-button survey-button-primary" disabled={busy} onClick={applyReview}>
            {busy ? '처리 중…' : `${actions[review.action]} 확인`}
          </button>
          <button type="button" className="survey-button survey-button-secondary" disabled={busy} onClick={() => setReview(null)}>취소</button>
        </div>}
      </article>
    ))}
    {rows && (rows.length > PAGE_SIZE || starts.length > 1) && <nav className="operations-queue-actions" aria-label="신고 페이지">
      <button type="button" className="survey-button survey-button-secondary" disabled={starts.length === 1 || busy || Boolean(review)}
        onClick={() => setStarts(current => current.slice(0, -1))}>이전</button>
      <span>{starts.length} 페이지</span>
      <button type="button" className="survey-button survey-button-secondary" disabled={rows.length <= PAGE_SIZE || busy || Boolean(review)}
        onClick={() => setStarts(current => [...current, rows[PAGE_SIZE - 1]])}>다음</button>
    </nav>}
  </section>;
}
