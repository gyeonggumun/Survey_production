export default function BranchResults({ branches, count }) {
  return (
    <section className="survey-result-card insights-panel" aria-label="선택 경로별 응답 분포">
      <h2>선택 경로별 응답 분포</h2>
      <p>막대는 기간 내 제출 {count}건을 기준으로 나눴어요. 응답률은 질문이 표시된 건 중 답변한 비율이에요. 한 사람이 여러 경로에 포함될 수 있어요.</p>
      <ul className="branch-list">
        {Array.from(branches, ([id, row]) => (
          <li key={id}>
            <div className="branch-path">{row.path}</div>
            <div className="branch-title">
              <a href={`#result-${id}`}>{row.number}번 {row.prompt}</a>
              <strong>표시 {row.shown}건 · 응답률 {row.rate}</strong>
            </div>
            <div className="branch-bar" aria-hidden="true">
              <span style={{ flex: row.answered }} />
              <span style={{ flex: row.missing }} />
              <span style={{ flex: row.skipped }} />
            </div>
            <div className="branch-counts">
              <span>답변 {row.answered}건</span>
              <span>표시 후 미응답 {row.missing}건</span>
              <span>조건에 따라 건너뜀 {row.skipped}건</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
