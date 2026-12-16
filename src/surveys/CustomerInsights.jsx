import { useMemo, useState } from 'react';
import { compareGroups } from './groupAnalytics.js';
import { bucketDailyCounts } from './resultPeriod.js';
import { downloadGroupCsv } from './resultExport.js';
import { resolvePlan } from './analysisPlan.js';
import { formatRatingAverage, isRatingScale } from './ratingScale.js';
import { loadResultExport, summarizeCounts, useResultRpc } from './resultQueries.js';
import ResultCsvButton from './ResultCsvButton.jsx';
import ResultTextAnswers from './ResultTextAnswers.jsx';
import './customer-insights.css';

function SubmissionTrend({ counts, start, end }) {
  const days = useMemo(() => bucketDailyCounts(counts, start, end), [counts, start, end]);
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

function GroupResults({ rows, target, basisId, scope }) {
  if (target.type === 'text') return rows.map(({ label, size, summary }) => {
    const heading = `${label ?? '분류 질문 미응답'} · 의견 ${summary.total}건 / 그룹 ${size}명`;
    return summary.total
      ? <ResultTextAnswers key={JSON.stringify([scope, basisId, target.id, label])} label={heading}
          scope={scope} questionId={target.id} basisId={basisId} group={label} total={summary.total} />
      : <p key={JSON.stringify(label)}>{heading}</p>;
  });
  return (
    <div className="insights-table" tabIndex={0} role="region" aria-label="분야별 비교표">
      <table>
        <caption>{target.prompt} · 그룹 내 유효 응답자 기준</caption>
        <thead><tr><th scope="col">분야</th><th scope="col">답변 / 그룹 인원</th>
          {isRatingScale(target) && <th scope="col">평균</th>}
          {target.options.map(option => <th scope="col" key={option}>{option}</th>)}
        </tr></thead>
        <tbody>{rows.map(({ label, size, summary }) => (
          <tr key={JSON.stringify(label)}>
            <th scope="row">{label ?? '분류 질문 미응답'}</th><td>{summary.total} / {size}명</td>
            {isRatingScale(target) && <td>{formatRatingAverage(summary)}</td>}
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

export default function CustomerInsights({ questions, report, scope, plan, surveyId, title, start, end }) {
  const [initialPlan] = useState(() => resolvePlan(questions, plan));
  const [basisId, setBasisId] = useState(initialPlan?.basisId ?? '');
  const [targetId, setTargetId] = useState(initialPlan?.targetId ?? '');
  const choices = questions.filter(question => ['single', 'multiple'].includes(question.type));
  const basis = choices.find(question => question.id === basisId) ?? choices[0];
  const targets = questions.filter(question => question.id !== basis?.id);
  const target = targets.find(question => question.id === targetId) ?? targets[0];
  const { data, loading, failed, timeoutMessage, retry } = useResultRpc('get_survey_group_summary',
    report?.count && basis && target ? { ...scope, p_basis_id: basis.id, p_target_id: target.id } : null);
  if (!report?.count) return null;

  const groups = new Map((data ?? []).map(group => [group.label, group]));
  const labels = [...(basis?.options ?? [])];
  if (groups.has(null)) labels.push(null);
  const rows = target ? labels.map(label => {
    const group = groups.get(label);
    return { label, size: group?.size ?? 0, summary: summarizeCounts(target, group) };
  }) : [];

  async function downloadComparison(signal) {
    let exportRows = rows;
    if (target.type === 'text') {
      const { responses, answers } = await loadResultExport(scope, signal, [basis.id, target.id]);
      exportRows = compareGroups(basis, target, answers, responses);
    }
    signal.throwIfAborted();
    downloadGroupCsv(title, start, end, basis, target, exportRows);
  }
  return (
    <>
      <SubmissionTrend counts={report.days} start={start} end={end} />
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
          {target.display_if && <p>그룹 인원에는 이 질문을 건너뛴 사람도 포함됩니다. 질문이 표시된 경우의 응답률은 아래 선택 경로별 분석에서 확인하세요.</p>}
          {loading && <p role="status">분야별 결과를 불러오고 있어요…</p>}
          {failed && <div role="alert">{timeoutMessage || '분야별 결과를 불러오지 못했어요.'} <button className="survey-button survey-button-secondary" type="button" onClick={retry}>다시 불러오기</button></div>}
          {data && !failed && <>
            <GroupResults rows={rows} target={target} basisId={basis.id} scope={scope} />
            <ResultCsvButton key={JSON.stringify([scope, basis.id, target.id])} onDownload={downloadComparison}>그룹 비교표 CSV 내려받기</ResultCsvButton>
          </>}
          {target.type === 'multiple' && <p>복수 선택이므로 한 그룹의 비율 합계가 100%를 넘을 수 있습니다.</p>}
        </> : <p>분야별 비교에는 그룹을 나눌 선택형 질문과 비교할 질문이 하나씩 필요합니다.</p>}
      </section>
    </>
  );
}
