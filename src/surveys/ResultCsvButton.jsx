import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';

export default function ResultCsvButton({ children, onDownload }) {
  const job = useRef(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => () => job.current?.abort(), []);

  async function download() {
    if (job.current) return;
    const controller = new AbortController();
    job.current = controller;
    setBusy(true);
    setFailed(false);
    try {
      await onDownload(controller.signal);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      job.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <>
    <button className="survey-button survey-button-secondary" type="button" onClick={download} disabled={busy}>
      <Download size={15} />{busy ? 'CSV 준비 중…' : children}
    </button>
    {failed && <span role="alert">CSV를 준비하지 못했어요. 잠시 후 다시 시도해 주세요.</span>}
  </>;
}
