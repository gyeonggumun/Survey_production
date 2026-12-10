import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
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
      const result = await supabase.rpc('operations_metrics', { p_days: days });
      if (result.error) throw result.error;
      return { state: 'ready', report: result.data };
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
      {view.state === 'ready' && <OperationsReport report={view.report} days={days} onDaysChange={setDays} />}
    </main>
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

function OperationsReport({ report, days, onDaysChange }) {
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
