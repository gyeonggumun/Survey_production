import { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { isProductionDeployment } from '../lib/supabase.js';
import './share.css';

export default function SurveyShareLink({ surveyId, closed = false }) {
  const [copied, setCopied] = useState(false);
  const publicOrigin = isProductionDeployment && window.location.hostname.endsWith('.vercel.app')
    ? 'https://survey-production.vercel.app'
    : window.location.origin;
  const publicUrl = `${publicOrigin}/s/${surveyId}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      window.prompt('아래 공개 링크를 복사해 주세요.', publicUrl);
    }
  };

  return (
    <aside className="survey-share-card" aria-label="설문 공개 링크">
      <div className="survey-share-copy">
        <strong>응답 링크</strong>
        <p>{closed === null ? '링크를 열어 현재 응답 가능 여부를 확인할 수 있어요.' : closed ? '현재 이 링크에서는 새 응답을 받지 않아요.' : '이 링크로 로그인 없이 응답할 수 있어요.'}</p>
        <code>{publicUrl}</code>
      </div>
      <div className="survey-share-actions">
        <a className="survey-button survey-button-secondary" href={publicUrl} target="_blank" rel="noreferrer">
          <ExternalLink size={15} /> 링크 열기
        </a>
        <button className="survey-button survey-button-primary" type="button" onClick={copyLink}>
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? '복사했어요' : '링크 복사'}
        </button>
      </div>
    </aside>
  );
}
