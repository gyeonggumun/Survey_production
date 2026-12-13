import { useEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { isProductionDeployment } from '../lib/supabase.js';
import './share.css';

export default function SurveyShareLink({ surveyId, closed = false }) {
  const [feedback, setFeedback] = useState('');
  const address = useRef(null);
  const publicOrigin = isProductionDeployment && window.location.hostname.endsWith('.vercel.app')
    ? 'https://survey-production.vercel.app'
    : window.location.origin;
  const publicUrl = `${publicOrigin}/s/${surveyId}`;

  useEffect(() => {
    if (feedback !== 'copied') return undefined;
    const timer = window.setTimeout(() => setFeedback(''), 2200);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setFeedback('copied');
    } catch {
      address.current?.focus();
      address.current?.select();
      setFeedback('manual');
    }
  };

  return (
    <aside className="survey-share-card" aria-label="설문 공개 링크">
      <div className="survey-share-copy">
        <strong>응답 링크</strong>
        <p>{closed === null ? '링크를 열어 현재 응답 가능 여부를 확인할 수 있어요.' : closed ? '현재 이 링크에서는 새 응답을 받지 않아요.' : '이 링크로 로그인 없이 응답할 수 있어요.'}</p>
        <input ref={address} className="survey-share-address" type="text" value={publicUrl} readOnly
          aria-label="설문 응답 링크 주소" />
        <span className={feedback === 'manual' ? 'survey-share-feedback' : 'sr-only'} role="status">
          {feedback === 'manual' ? '자동 복사가 제한됐어요. 선택된 주소를 직접 복사해 주세요.' : feedback === 'copied' ? '응답 링크를 복사했어요.' : ''}
        </span>
      </div>
      <div className="survey-share-actions">
        <a className="survey-button survey-button-secondary" href={publicUrl} target="_blank" rel="noreferrer">
          <ExternalLink size={15} /> 링크 열기
        </a>
        <button className="survey-button survey-button-primary" type="button" onClick={copyLink}>
          {feedback === 'copied' ? <Check size={15} /> : <Copy size={15} />}
          {feedback === 'copied' ? '복사했어요' : '링크 복사'}
        </button>
      </div>
    </aside>
  );
}
