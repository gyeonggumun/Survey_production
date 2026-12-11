import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';

export default function ResultCsvButton({ children, onDownload }) {
  const job = useRef(null);
  const [status, setStatus] = useState('idle');
  const [processed, setProcessed] = useState(0);
  const busy = status === 'preparing';

  useEffect(() => () => {
    job.current?.abort();
    job.current = null;
  }, []);

  async function download() {
    if (job.current) return;
    const controller = new AbortController();
    job.current = controller;
    setStatus('preparing');
    setProcessed(0);
    try {
      await onDownload(controller.signal, count => {
        if (job.current === controller) setProcessed(count);
      });
      if (job.current === controller) setStatus('idle');
    } catch {
      if (job.current === controller) setStatus('failed');
    } finally {
      if (job.current === controller) job.current = null;
    }
  }

  function cancel() {
    const controller = job.current;
    job.current = null;
    controller?.abort();
    setStatus('cancelled');
  }

  return <div className="result-csv-control">
    <div className="result-csv-actions">
      <button className="survey-button survey-button-secondary" type="button" onClick={download} disabled={busy}>
        <Download size={15} aria-hidden="true" />{children}
      </button>
      {busy && <button className="survey-button survey-button-secondary" type="button" onClick={cancel}>준비 취소</button>}
    </div>
    {busy && <p role="status">{processed ? `CSV 준비 중 · ${processed.toLocaleString('ko-KR')}건 처리` : 'CSV 준비 중…'}</p>}
    {status === 'cancelled' && <p role="status">CSV 준비를 취소했어요.</p>}
    {status === 'failed' && <p role="alert">CSV를 준비하지 못했어요. 잠시 후 다시 시도해 주세요.</p>}
  </div>;
}
