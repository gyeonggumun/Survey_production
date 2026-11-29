import './customer-insights.css';

export default function AnalysisPlanner({ questions, plan, onChange, locked, onAddExample }) {
  const choices = questions.filter(q => ['single', 'multiple'].includes(q.type));
  const available = choices.length > 0 && questions.length >= 2;
  const basis = choices.find(q => q.id === plan?.basisId);
  const target = questions.find(q => q.id === plan?.targetId);
  const name = q => q.prompt.trim() || `질문 ${questions.indexOf(q) + 1}`;
  function selectBasis(id) {
    const nextTarget = target && target.id !== id ? target : questions.find(q => q.id !== id);
    onChange({ basisId: id, targetId: nextTarget.id });
  }
  const columns = target?.type === 'text' ? ['주관식 의견'] : (target?.options ?? []);
  return (
    <section className="survey-editor-card survey-details-card insights-panel">
      <h2>분야별로 분석하기</h2>
      <p>예를 들어 ‘방문 유형’으로 그룹을 나누면 첫 방문 고객과 재방문 고객의 ‘만족도’를 비교할 수 있어요.</p>
      {available ? <label><input type="checkbox" checked={Boolean(plan)}
        onChange={event => event.target.checked ? selectBasis(choices[0].id) : onChange(null)} /> 기본 비교 설정 사용</label>
        : <><p>{locked ? '이 구성으로 비교하려면 설문을 복제한 뒤' : '비교를 준비하려면'} 그룹을 나눌 선택형 질문과 비교할 다른 질문을 추가하세요.</p>
          {!locked && questions.length <= 98 && <button type="button" className="survey-button survey-button-secondary" onClick={onAddExample}>
            방문 유형·만족도 질문 추가
          </button>}</>}
      {basis && target && <>
        <div className="insights-controls">
          <label>그룹을 나눌 질문<select value={basis.id} onChange={e => selectBasis(e.target.value)}>
            {choices.map(q => <option key={q.id} value={q.id}>{name(q)}</option>)}
          </select></label>
          <label>비교할 질문<select value={target.id} onChange={e => onChange({ ...plan, targetId: e.target.value })}>
            {questions.filter(q => q.id !== basis.id).map(q => <option key={q.id} value={q.id}>{name(q)}</option>)}
          </select></label>
        </div>
        <div className="insights-table" tabIndex={0} role="region" aria-label="예상 비교표">
          <table><caption>예상 비교표 · {name(basis)}별 {name(target)}</caption>
            <thead><tr><th scope="col">{name(basis)}</th>{columns.map((label, i) =>
              <th key={i} scope="col">{label.trim() || `선택지 ${i + 1}`}</th>)}</tr></thead>
            <tbody>{basis.options.map((label, i) => <tr key={i}><th scope="row">{label.trim() || `그룹 ${i + 1}`}</th>
              {columns.map((_, j) => <td key={j}>{target.type === 'text' ? '의견 목록' : '인원 · 비율'}</td>)}</tr>)}</tbody>
          </table>
        </div>
        <p>설문을 저장하면 이 브라우저에서 같은 계정으로 결과를 열 때 이 조합이 먼저 표시됩니다.</p>
      </>}
    </section>
  );
}
