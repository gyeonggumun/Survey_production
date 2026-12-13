import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import OperationsReports from './OperationsReports.jsx';
import '../surveys/surveys.css';
import '../surveys/results.css';
import './operations.css';

const metrics = [
  ['confirmed_signups', '이메일 확인을 완료한 신규 가입'],
  ['new_creators', '설문을 생성한 계정'],
  ['new_surveys', '새로 만든 설문'],
  ['surveys_with_responses', '유효 응답을 받은 설문'],
  ['valid_responses', '유효 응답'],
  ['spam_responses', '스팸으로 분류된 응답'],
];
const number = new Intl.NumberFormat('ko-KR');
const dateTime = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul' });

export default function OperationsPage() {
  const [days, setDays] = useState(7);
  const [attempt, setAttempt] = useState(0);
  const [section, setSection] = useState('metrics');
  const [view, setView] = useState({ state: 'loading' });
  const reload = () => setAttempt(value => value + 1);

  useEffect(() => {
    let active = true;
    setView({ state: 'loading' });

    async function load() {
      const access = await supabase.rpc('operations_access');
      if (access.error) throw access.error;
      if (!access.data) return { state: 'denied' };

      const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assurance.error) throw assurance.error;
      if (assurance.data.currentLevel !== 'aal2') {
        const factors = await supabase.auth.mfa.listFactors();
        if (factors.error) throw factors.error;
        return { state: 'verify', factorId: factors.data.totp.find(item => item.status === 'verified')?.id };
      }
      const [result, activation] = await Promise.all([
        supabase.rpc('operations_metrics', { p_days: days }),
        supabase.rpc('operations_activation', { p_days: days }),
      ]);
      if (result.error) throw result.error;
      if (activation.error?.code === '42501') throw activation.error;
      return { state: 'ready', report: result.data, activation: activation.data };
    }

    load()
      .then(value => { if (active) setView(value); })
      .catch(error => {
        if (active) setView({ state: error?.code === '42501' ? 'denied' : 'error' });
      });
    return () => { active = false; };
  }, [days, attempt]);

  return (
    <main className="survey-page operations-page">
      <header><Link className="survey-back-link" to="/">내 작업 공간</Link><h1>서비스 운영 지표</h1></header>
      {view.state === 'loading' && <p role="status">접근 권한과 운영 지표를 확인하고 있어요.</p>}
      {view.state === 'denied' && <p role="alert">운영 지표를 볼 수 있는 계정이 아닙니다.</p>}
      {view.state === 'error' && <p role="alert">운영 지표를 불러오지 못했어요. <button type="button" onClick={reload}>다시 시도</button></p>}
      {view.state === 'verify' && <VerifyOperator factorId={view.factorId} onVerified={reload} />}
      {view.state === 'ready' && <>
        <nav className="operations-queue-actions" aria-label="관리자 메뉴">
          <button type="button" className="survey-button survey-button-secondary" aria-pressed={section === 'metrics'} onClick={() => {
            if (section !== 'metrics') { setSection('metrics'); reload(); }
          }}>운영 현황</button>
          <button type="button" className="survey-button survey-button-secondary" aria-pressed={section === 'reports'} onClick={() => setSection('reports')}>설문 신고 관리</button>
          <button type="button" className="survey-button survey-button-secondary" aria-pressed={section === 'checks'} onClick={() => setSection('checks')}>운영 점검</button>
        </nav>
        {section === 'metrics' && <OperationsReport report={view.report} activation={view.activation} days={days} onDaysChange={setDays} />}
        {section === 'reports' && <OperationsReports />}
        {section === 'checks' && <OperationsChecks />}
      </>}
    </main>
  );
}

function OperationsChecks() {
  return (
    <section className="survey-result-card operations-checks" aria-labelledby="operations-checks-heading">
      <h2 id="operations-checks-heading">운영 점검</h2>
      <ul>
        <li>
          <h3>서비스 상태</h3>
          <p>마지막 운영 점검 결과와 실패 기록을 확인합니다.</p>
          <Link className="survey-button survey-button-secondary" to="/status" target="_blank" rel="noopener">서비스 상태 열기 (새 탭)</Link>
        </li>
        <li>
          <h3>Vercel 사용량</h3>
          <p>survey-production의 최근 30일 데이터 전송량과 함수 호출 수를 확인합니다.</p>
          <a className="survey-button survey-button-secondary" href="https://vercel.com/gyeonggumuns-projects/survey-production/usage" target="_blank" rel="noopener">Vercel 사용량 열기 (새 탭)</a>
        </li>
        <li>
          <h3>Supabase 사용량</h3>
          <p>survey-maker의 현재 청구 주기 DB 크기, 전송량, 월간 활성 사용자를 확인합니다.</p>
          <a className="survey-button survey-button-secondary" href="https://supabase.com/dashboard/org/rnkukomctudmpjxbwojk/usage?projectRef=blhxyoloslthrdpiwfks" target="_blank" rel="noopener">Supabase 사용량 열기 (새 탭)</a>
        </li>
      </ul>
      <p>사용량과 한도는 각 대시보드에서 확인합니다. 해당 프로젝트나 조직의 접근 권한이 필요합니다.</p>
    </section>
  );
}

function VerifyOperator({ factorId, onVerified }) {
  const [enrollment, setEnrollment] = useState(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const selectedFactor = factorId ?? enrollment?.id;

  async function enroll() {
    setBusy(true);
    setError('');
    try {
      const result = await supabase.auth.mfa.enroll({ factorType: 'totp' });
      if (result.error) throw result.error;
      setEnrollment(result.data);
    } catch {
      setError('인증 앱 등록을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  async function verify(event) {
    event.preventDefault();
    if (busy || !/^\d{6}$/.test(code)) return;
    setBusy(true);
    setError('');
    try {
      const result = await supabase.auth.mfa.challengeAndVerify({ factorId: selectedFactor, code });
      if (result.error) throw result.error;
      onVerified();
    } catch {
      setError('인증 코드를 확인하지 못했어요. 인증 앱의 현재 코드를 입력해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="survey-result-card">
    <h2>운영자 2단계 인증</h2>
    {error && <p role="alert">{error}</p>}
    {!selectedFactor && <button className="survey-button survey-button-primary" type="button" disabled={busy} onClick={enroll}>인증 앱 등록</button>}
    {selectedFactor && <form className="operations-verify" onSubmit={verify}>
      {enrollment && <div>
        <p>인증 앱으로 QR 코드를 스캔하거나 설정 키를 직접 입력하세요.</p>
        {enrollment.totp.qr_code.startsWith('data:image/svg+xml;') &&
          <img width="180" height="180" src={enrollment.totp.qr_code} alt="인증 앱 등록 QR 코드" />}
        <p>설정 키 <code>{enrollment.totp.secret}</code></p>
      </div>}
      <label>인증 앱 코드
        <input className="survey-text-input" value={code} onChange={event => setCode(event.target.value)}
          inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" required />
      </label>
      <button className="survey-button survey-button-primary" type="submit" disabled={busy}>운영 지표 열기</button>
    </form>}
  </section>;
}

function OperationsReport({ report, activation, days, onDaysChange }) {
  return <>
    <section className="survey-result-card">
      <label className="survey-select-label">집계 기간
        <select className="survey-select" value={days} onChange={event => onDaysChange(Number(event.target.value))}>
          <option value="7">최근 7일</option>
          <option value="30">최근 30일</option>
        </select>
      </label>
      <p>{report.first_day} ~ {report.today} · 한국 시간 · 집계 시각 {dateTime.format(new Date(report.calculated_at))}</p>
      <p>현재 저장된 데이터 기준이며 데모 및 운영 점검 데이터가 포함될 수 있습니다.</p>
    </section>
    <div className="results-summary-grid" aria-label="기간별 운영 지표">
      {metrics.map(([key, label]) => <article className="results-summary-card" key={key}>
        <span>{label}</span><strong>{number.format(report[key])}</strong>
      </article>)}
      <article className="results-summary-card"><span>미처리 신고 · 전체 기간</span><strong>{number.format(report.pending_reports)}</strong></article>
    </div>
    <ActivationReport activation={activation} />
    <section className="survey-result-card">
      <h2>일별 설문과 유효 응답</h2>
      <div className="operations-table">
        <table>
          <thead><tr><th scope="col">날짜</th><th scope="col">새 설문</th><th scope="col">유효 응답</th></tr></thead>
          <tbody>{report.daily.map(row => <tr key={row.day}>
            <th scope="row"><time dateTime={row.day}>{row.day}</time></th>
            <td>{number.format(row.surveys)}</td><td>{number.format(row.responses)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>
  </>;
}

function ActivationReport({ activation }) {
  const steps = [
    ['joined', '가입'],
    ['confirmed', '이메일 확인'],
    ['saved', '첫 설문 저장'],
    ['published', '첫 발행'],
    ['received', '첫 유효 응답 수신'],
  ];
  return <section className="survey-result-card">
    <h2>가입 후 7일간 제작자 사용 흐름</h2>
    {!activation ? <p role="status">제작자 사용 흐름을 불러오지 못했어요.</p> :
      Date.parse(activation.cohort_end) < Date.parse(activation.tracking_started_at) ?
        <p>수집을 시작한 뒤 7일의 관찰 기간이 지난 계정부터 표시됩니다.</p> :
        <>
          <p>가입 시점 기준 {dateTime.format(new Date(activation.cohort_start))} ~ {dateTime.format(new Date(activation.cohort_end))} · 한국 시간</p>
          <p>가입한 지 7일이 지난 계정을 기준으로 계산합니다. 비율의 분모는 이 기간에 가입한 계정 수입니다.</p>
          <div className="operations-table">
            <table>
              <thead><tr><th scope="col">단계</th><th scope="col">계정 수</th><th scope="col">가입 대비</th></tr></thead>
              <tbody>{steps.map(([key, label]) => <tr key={key}>
                <th scope="row">{label}</th><td>{number.format(activation[key])}</td>
                <td>{activation.joined ? `${(100 * activation[key] / activation.joined).toFixed(1)}%` : '—'}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </>}
  </section>;
}
