import { useMemo, useState } from 'react';
import { compareGroups } from './groupAnalytics.js';
import { trendBuckets } from './resultPeriod.js';
import { downloadGroupCsv } from './resultExport.js';
import { readPlan, resolvePlan } from './analysisPlan.js';
import './customer-insights.css';

function SubmissionTrend({ responses, start, end }) {
  const days = useMemo(() => trendBuckets(responses, start, end), [responses, start, end]);
  if (!days.length) return null;
  const max = Math.max(...days.map(day => day.count));
  return (
    <section className="survey-result-card insights-panel">
      <h2>{days[0].start === days[0].end ? '일별 응답 추이' : '구간별 응답 추이'}</h2>
      <p>{days[0].start} ~ {days.at(-1).end}</p>
      <ol className="insights-days">
        {days.map(({ start: from, end: to, count }) => (
          <li key={from} title={`${from} ~ ${to} · ${count}건`}>
            <strong>{count}건</strong>
            <div className="insights-column" aria-hidden="true"><i style={{ height: `${100 * count / max}%` }} /></div>
            <span>{from.slice(5)}{from !== to && <> ~ {to.slice(5)}</>}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function GroupResults({ rows, target }) {
  if (target.type === 'text') return rows.map(({ label, size, summary }) => (
    <details className="insights-comments" key={JSON.stringify(label)}>
      <summary>{label ?? '분류 질문 미응답'} · 의견 {summary.total}건 / 그룹 {size}명</summary>
      {summary.total ? <ul>{summary.textAnswers.map(answer => <li key={answer.id}>{answer.value}</li>)}</ul> : <p>작성된 의견이 없습니다.</p>}
    </details>
  ));
  return (
    <div className="insights-table" tabIndex={0} role="region" aria-label="분야별 비교표">
      <table>
        <caption>{target.prompt} · 그룹 내 유효 응답자 기준</caption>
        <thead><tr><th scope="col">분야</th><th scope="col">답변 / 그룹 인원</th>
          {target.options.map(option => <th scope="col" key={option}>{option}</th>)}
        </tr></thead>
        <tbody>{rows.map(({ label, size, summary }) => (
          <tr key={JSON.stringify(label)}>
            <th scope="row">{label ?? '분류 질문 미응답'}</th><td>{summary.total} / {size}명</td>
            {summary.options.map(({ label: option, count, percentage }) => (
              <td key={option}>
                {summary.total ? <><strong>{percentage}%</strong> · {count}명
                  <span className="insights-meter" aria-hidden="true"><i style={{ width: `${percentage}%` }} /></span></> : '—'}
              </td>
            ))}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export default function CustomerInsights({ questions, responses, answers, ownerId, surveyId, title, start, end }) {
  const [initialPlan] = useState(() => resolvePlan(questions, readPlan(ownerId, surveyId)));
  const [basisId, setBasisId] = useState(initialPlan?.basisId ?? '');
  const [targetId, setTargetId] = useState(initialPlan?.targetId ?? '');
  const choices = questions.filter(question => ['single', 'multiple'].includes(question.type));
  const basis = choices.find(question => question.id === basisId) ?? choices[0];
  const targets = questions.filter(question => question.id !== basis?.id);
  const target = targets.find(question => question.id === targetId) ?? targets[0];
  const rows = useMemo(() => basis && target ? compareGroups(basis, target, answers, responses) : [],
    [basis, target, answers, responses]);
  if (!responses.length) return null;
  return (
    <>
      <SubmissionTrend responses={responses} start={start} end={end} />
      <section className="survey-result-card insights-panel">
        <h2>분야별 응답 비교</h2>
        {basis && target ? <>
          <p>업종이나 고객 유형을 묻는 질문으로 그룹을 나눈 뒤, 만족도나 개선 의견을 비교해 보세요.</p>
          <div className="insights-controls">
            <label>그룹을 나눌 질문<select value={basis.id} onChange={event => setBasisId(event.target.value)}>
              {choices.map(question => <option key={question.id} value={question.id}>{question.prompt}</option>)}
            </select></label>
            <label>비교할 질문<select value={target.id} onChange={event => setTargetId(event.target.value)}>
              {targets.map(question => <option key={question.id} value={question.id}>{question.prompt}</option>)}
            </select></label>
          </div>
          {basis.type === 'multiple' && <p>여러 분야를 선택한 응답자는 선택한 그룹마다 포함됩니다.</p>}
          <GroupResults rows={rows} target={target} />
          <button className="survey-button survey-button-secondary" type="button"
            onClick={() => downloadGroupCsv(title, start, end, basis, target, rows)}>그룹 비교표 CSV 내려받기</button>
          {target.type === 'multiple' && <p>복수 선택이므로 한 그룹의 비율 합계가 100%를 넘을 수 있습니다.</p>}
        </> : <p>분야별 비교에는 그룹을 나눌 선택형 질문과 비교할 질문이 하나씩 필요합니다.</p>}
      </section>
    </>
  );
}
