import { useState } from 'react';
import { TEXT_ANSWERS_PER_PAGE, useResultRpc } from './resultQueries.js';

const dateTime = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });

export default function ResultTextAnswers({ label, scope, questionId, basisId = null, group = null, total }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="insights-comments" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>{label}</summary>
      {open && <AnswerPage args={{ ...scope, p_question_id: questionId, p_basis_id: basisId, p_group: group }} total={total} />}
    </details>
  );
}

function AnswerPage({ args, total }) {
  const [page, setPage] = useState(0);
  const pages = Math.ceil(total / TEXT_ANSWERS_PER_PAGE);
  const { data = [], loading, failed, timeoutMessage, retry } = useResultRpc('get_survey_text_answers',
    { ...args, p_offset: page * TEXT_ANSWERS_PER_PAGE });

  return <>
    {loading && <p role="status">의견을 불러오고 있어요…</p>}
    {failed && <div role="alert">{timeoutMessage || '의견을 불러오지 못했어요.'} <button className="survey-button survey-button-secondary" type="button" onClick={retry}>다시 불러오기</button></div>}
    {!loading && !failed && <div className="survey-result-text-list">
      {data.length ? data.map(answer => (
        <blockquote key={answer.id}>
          <p>{Array.isArray(answer.value) ? answer.value.join(', ') : String(answer.value)}</p>
          <time dateTime={answer.submitted_at}>{dateTime.format(new Date(answer.submitted_at))}</time>
        </blockquote>
      )) : <p>이 페이지에 표시할 의견이 없어요.</p>}
    </div>}
    {pages > 1 && <nav className="survey-pagination" aria-label="의견 페이지">
      <span>{page + 1} / {pages} 페이지</span>
      <div>
        <button className="survey-button survey-button-secondary" type="button" disabled={loading || page === 0} onClick={() => setPage(value => value - 1)}>이전</button>
        <button className="survey-button survey-button-secondary" type="button" disabled={loading || page + 1 >= pages} onClick={() => setPage(value => value + 1)}>다음</button>
      </div>
    </nav>}
  </>;
}
