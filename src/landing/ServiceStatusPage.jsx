import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { checkRunsUrl, checksUrl, unavailableStatus } from '../lib/serviceStatus.js';
import './welcome.css';

const messages = {
  passed: '최근 자동 점검 통과',
  failed: '최근 자동 점검 실패',
  stale: '새 점검 결과를 기다리고 있어요',
  unavailable: '점검 결과를 확인할 수 없어요',
};
const koreaTime = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Seoul' });

export default function ServiceStatusPage() {
  const [status, setStatus] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timeout = window.setTimeout(() => controller.abort(), 8_000);
    async function load() {
      const response = await fetch('/api/service-status', { signal: controller.signal });
      if (!response.ok) throw new Error('Status unavailable');
      const data = await response.json();
      if (active) setStatus(Object.hasOwn(messages, data?.state) ? data : unavailableStatus);
    }
    load().catch(() => {
      if (active) setStatus(unavailableStatus);
    }).finally(() => window.clearTimeout(timeout));
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, []);

  const checkedAt = Date.parse(status?.checkedAt);
  const detailsUrl = Number.isSafeInteger(status?.runId) && status.runId > 0 ? `${checkRunsUrl}/${status.runId}` : checksUrl;

  return (
    <main className="public-survey-shell">
      <article className="public-survey-card response-data-page service-status-page">
        <Link to="/">모아 설문 홈</Link>
        <h1>서비스 상태</h1>
        <div className={`service-status-summary service-status-${status?.state ?? 'loading'}`} role="status">
          <h2>{status ? messages[status.state] : '최근 점검 결과를 불러오고 있어요'}</h2>
          {Number.isFinite(checkedAt) && <p>마지막 점검 <time dateTime={status.checkedAt}>{koreaTime.format(checkedAt)} (한국 시간)</time></p>}
          {status?.state === 'stale' && <p>마지막 자동 점검 후 30시간 이상 지났어요.</p>}
        </div>
        <p>공개 설문을 열 수 있는지, 인증과 제출 API가 응답하는지 확인하는 자동 점검입니다. 매일과 운영 배포 후에 실행됩니다.</p>
        <a href={detailsUrl}>GitHub 점검 기록 보기</a>
      </article>
    </main>
  );
}
