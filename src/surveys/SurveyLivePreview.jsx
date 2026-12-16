import { useState } from 'react';
import { Monitor, Send, Smartphone } from 'lucide-react';
import { getRequiredProgress } from './requiredProgress.js';
import { branchState } from './questionConditions.js';
import { SurveyResponseIntro, SurveyResponseProgress, SurveyResponseQuestion } from './SurveyResponseContent.jsx';

export default function SurveyLivePreview({ title, description, questions }) {
  const [mobile, setMobile] = useState(false);
  const [answers, setAnswers] = useState({});
  const { visible } = branchState(questions, answers);
  const { total, completed } = getRequiredProgress(visible, answers);

  return (
    <section className="survey-live-preview-wrap" aria-label="응답자 미리보기">
      <div className="survey-live-preview-toolbar">
        <p>시험 입력한 답변은 저장되거나 제출되지 않아요.</p>
        <div className="survey-filter-group" role="group" aria-label="미리보기 화면 크기">
          <button className={`survey-filter${mobile ? '' : ' survey-filter-active'}`} type="button"
            aria-pressed={!mobile} onClick={() => setMobile(false)}><Monitor size={15} aria-hidden="true" /> 넓게</button>
          <button className={`survey-filter${mobile ? ' survey-filter-active' : ''}`} type="button"
            aria-pressed={mobile} onClick={() => setMobile(true)}><Smartphone size={15} aria-hidden="true" /> 휴대폰</button>
        </div>
      </div>
      <div className={`survey-preview-frame${mobile ? ' survey-preview-frame-mobile' : ''}`}>
        <div className="public-survey-shell">
          <article className="public-survey-card">
            <SurveyResponseIntro title={title.trim() || '설문 제목을 입력해 주세요'} description={description.trim()} />
            <SurveyResponseProgress questionCount={visible.length} total={total} completed={completed} />
            {visible.length ? visible.map((question, index) => (
              <SurveyResponseQuestion key={question.id} index={index}
                question={{ ...question, prompt: question.prompt.trim() || '질문 내용을 입력해 주세요',
                  options: question.options?.map((option, i) => option.trim() || `선택지 ${i + 1}`) }}
                answer={answers[question.id]} onAnswer={(id, value) => setAnswers(current =>
                  branchState(questions, { ...current, [id]: value }).values)} />
            )) : <p className="public-survey-meta">질문을 추가하면 여기에 표시돼요.</p>}
            <button className="survey-button survey-button-primary public-submit-button" type="button" disabled>
              <Send size={16} aria-hidden="true" /> 응답 제출하기
            </button>
          </article>
        </div>
      </div>
    </section>
  );
}
