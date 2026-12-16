import { useResultRpc } from './resultQueries.js';

const percent = new Intl.NumberFormat('ko-KR', { style: 'percent', maximumFractionDigits: 1 });
const rate = (n, total) => total ? percent.format(n / total) : '—';

function ParticipationBar({ label, count, total }) {
  return <li>
    <div><span>{label}</span><strong>{count}건 · {rate(count, total)}</strong></div>
    <div className="survey-result-bar" aria-hidden="true">
      <span style={{ width: `${100 * count / total}%` }} />
    </div>
  </li>;
}

function ParticipationDetails({ data, questions }) {
  const { opened, started, completed, unstartedIdle, startedIdle, stops } = data;
  if (!opened) return <p>이 기간에 기록된 방문이 없어요. 참여 통계는 기능 적용 후 공개 링크를 연 시점부터 집계해요.</p>;
  const idle = unstartedIdle + startedIdle;
  const remaining = opened - completed - idle;
  const rows = questions.map((question, index) => ({
    id: question.id, label: `${index + 1}번 ${question.prompt}`, count: stops[question.id] ?? 0,
  })).filter(row => row.count).sort((a, b) => b.count - a.count);
  const unknown = startedIdle - rows.reduce((sum, row) => sum + row.count, 0);
  return <>
    <p>선택한 기간에 처음 열어 본 방문 기준이에요. 같은 탭에서 새로고침하면 한 번으로 세고, 스팸 처리한 제출은 제외해요.</p>
    <ol className="participation-bars">
      <ParticipationBar label="설문 열람" count={opened} total={opened} />
      <ParticipationBar label="응답 시작" count={started} total={opened} />
      <ParticipationBar label="제출 완료" count={completed} total={opened} />
    </ol>
    <div className="participation-rates">
      <div>시작 후 제출률<strong>{rate(completed, started)}</strong></div>
      <div>열람 후 추정 이탈률<strong>{rate(idle, opened)}</strong></div>
    </div>
    <p>입력 전 이탈 {unstartedIdle}건 · 작성 중 이탈 {startedIdle}건 · 판단 대기 {remaining}건</p>
    <p>열람이나 마지막 입력 후 30분 동안 추가 입력과 제출이 없으면 이탈로 추정해요. 이후 다시 작성하거나 제출하면 집계가 바뀝니다.</p>
    {startedIdle > 0 && <>
      <h3>이탈 전 마지막으로 입력한 질문</h3>
      <p>작성 중 이탈 {startedIdle}건에서 각 질문이 차지하는 비율이에요. 마지막 입력 위치만으로 이탈 이유를 알 수는 없어요.</p>
      <ol className="participation-bars participation-stops">
        {rows.map(row => <ParticipationBar key={row.id} label={row.label} count={row.count} total={startedIdle} />)}
        {unknown > 0 && <ParticipationBar label="삭제되었거나 확인할 수 없는 질문" count={unknown} total={startedIdle} />}
      </ol>
    </>}
  </>;
}

export default function ParticipationReport({ scope, questions }) {
  const { data, loading, failed, retry, timeoutMessage } = useResultRpc('get_survey_participation', scope);
  return (
    <section className="survey-result-card insights-panel participation" aria-label="참여와 이탈">
      <div className="participation-title">
        <h2>참여와 이탈</h2>
        <button type="button" className="survey-button survey-button-secondary" onClick={retry} disabled={loading}>
          {failed ? '참여 통계 다시 불러오기' : '참여 통계 새로고침'}
        </button>
      </div>
      {loading && <p role="status">참여 통계를 불러오고 있어요…</p>}
      {failed && <p role="alert">{timeoutMessage || '참여 통계를 불러오지 못했어요.'}</p>}
      {data && <ParticipationDetails data={data} questions={questions} />}
    </section>
  );
}
