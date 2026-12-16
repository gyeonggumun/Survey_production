import { useId } from 'react';
import './public-survey.css';

export function SurveyResponseIntro({ title, description, headingRef }) {
  const noticeId = useId();
  const Heading = headingRef ? 'h1' : 'h2';

  return (
    <>
      <header className="public-survey-brand"><img className="survey-preview-mark" src="/moa-logo.svg" alt="" />모아 설문</header>
      <span className="survey-eyebrow">SURVEY</span>
      <Heading className="public-survey-title" ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{title}</Heading>
      {description && <p className="public-survey-description">{description}</p>}
      <section className="public-response-notice" aria-labelledby={noticeId}>
        <h2 id={noticeId}>응답을 제출하기 전에</h2>
        <p>설문 작성자가 답변과 제출 시각을 확인할 수 있어요. {description
          ? '수집 목적, 보관 기간, 삭제 문의처는 설문 설명을 확인해 주세요.'
          : '수집 목적, 보관 기간, 삭제가 궁금하면 설문 링크를 받은 경로에서 작성자에게 문의해 주세요.'}
          {' '}설문에 필요하지 않은 개인정보는 입력하지 마세요.</p>
        <p>참여 통계를 위해 열람·입력 시각, 마지막으로 입력한 질문 번호와 제출 여부를 기록해요. 제출 전 답변 내용은 통계로 전송하지 않아요.</p>
        <a href="/response-data" target="_blank" rel="noopener">응답 데이터 안내 (새 탭)</a>
      </section>
    </>
  );
}

export function SurveyResponseProgress({ questionCount, total, completed, onFindMissing }) {
  return (
    <div className="public-survey-progress">
      <span>전체 질문 {questionCount}개</span>
      <strong role="status">{total ? `필수 ${total}개 중 ${completed}개 완료` : '모두 선택 질문'}</strong>
      {total > 0 && <progress value={completed} max={total} aria-label="필수 질문 완료 수" />}
      {onFindMissing && <button className="survey-button survey-button-secondary public-next-required"
        type="button" onClick={onFindMissing}>미응답 필수 질문으로 이동</button>}
    </div>
  );
}

export function SurveyResponseQuestion({ question, index, answer, onAnswer, invalid = false }) {
  const inputName = useId();
  const errorId = invalid ? `${inputName}-error` : undefined;
  const validation = { 'aria-invalid': invalid || undefined, 'aria-describedby': errorId };
  const multiple = question.type === 'multiple';
  const text = question.type === 'text';
  const selected = multiple ? answer ?? [] : [];

  return (
    <fieldset className="public-question" id={`public-question-${question.id}`} tabIndex={-1}>
      <legend>{index + 1}. {question.prompt}{question.required && <span className="survey-required-mark">필수</span>}</legend>
      {text ? (
        <textarea
          className="public-answer-text" value={answer ?? ''}
          onChange={event => onAnswer(question.id, event.target.value)}
          maxLength={5000} rows={4} placeholder="답변을 입력해 주세요"
          aria-label={question.prompt} required={question.required} {...validation}
        />
      ) : (
        <div className="public-answer-options">
          {(question.options ?? []).map((option, optionIndex) => {
            const checked = multiple ? selected.includes(option) : answer === option;
            return (
              <label className="public-answer-option" key={optionIndex}>
                <input
                  type={multiple ? 'checkbox' : 'radio'} name={multiple ? undefined : inputName}
                  value={option} checked={checked} required={!multiple && question.required}
                  onChange={() => onAnswer(question.id, multiple
                    ? (checked ? selected.filter(value => value !== option) : [...selected, option]) : option)}
                  {...validation}
                />
                <span className={`public-choice-control public-choice-${multiple ? 'checkbox' : 'radio'}`} aria-hidden="true" />
                <span>{option}</span>
              </label>
            );
          })}
        </div>
      )}
      {errorId && <p className="public-question-error" id={errorId}>
        {text ? '필수 질문이에요. 답변을 입력해 주세요.' :
          multiple ? '필수 질문이에요. 선택지를 하나 이상 골라 주세요.' : '필수 질문이에요. 선택지를 하나 골라 주세요.'}
      </p>}
    </fieldset>
  );
}
