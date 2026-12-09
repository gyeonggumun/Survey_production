import { useState } from 'react';
import { supabase } from '../lib/supabase.js';

const reasons = [
  ['phishing', '피싱 또는 사기 의심'],
  ['personal_data', '과도한 개인정보 수집'],
  ['spam', '스팸 또는 광고'],
  ['other', '기타 공개 설문 문제'],
];

export default function SurveyReportForm({ surveyId }) {
  const [reason, setReason] = useState('');
  const [state, setState] = useState('idle');

  async function submitReport(event) {
    event.preventDefault();
    if (!supabase || !reason || state === 'sending' || state === 'sent') return;
    setState('sending');
    try {
      const { data, error } = await supabase.rpc('report_public_survey', { p_survey_id: surveyId, p_reason: reason });
      setState(!error && data === true ? 'sent' : 'failed');
    } catch {
      setState('failed');
    }
  }

  return (
    <details className="public-response-notice">
      <summary>이 설문 신고하기</summary>
      {state === 'sent' ? <p role="status">신고를 접수했어요. 운영자가 확인합니다.</p> : (
        <form onSubmit={submitReport}>
          <p>신고에는 설문과 신고 사유가 전달됩니다.</p>
          <label className="survey-field-label" htmlFor="report-reason">신고 사유</label>
          <select id="report-reason" className="survey-select" value={reason} onChange={event => setReason(event.target.value)} required>
            <option value="">사유를 선택해 주세요</option>
            {reasons.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <div className="public-retry-actions">
            <button type="submit" className="survey-button survey-button-secondary" disabled={!reason || state === 'sending'}>
              {state === 'sending' ? '신고 접수 중…' : '신고 접수'}
            </button>
          </div>
          {state === 'failed' && <p role="alert">신고를 접수하지 못했어요. 잠시 후 다시 시도해 주세요.</p>}
        </form>
      )}
    </details>
  );
}
