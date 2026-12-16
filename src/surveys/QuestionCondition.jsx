import { conditionChoices } from './questionConditions.js';

export default function QuestionCondition({ questions, index, locked, onChange }) {
  const rule = questions[index].display_if;
  const sources = questions.slice(0, index).map((question, i) => ({
    id: question.id, label: `${i + 1}. ${question.prompt || '제목 없는 질문'}`, choices: conditionChoices(question),
  })).filter(source => source.choices.length);
  if (!sources.length && !rule) return null;
  const source = sources.find(item => item.id === rule?.question_id);
  const invalid = rule && !source?.choices.includes(rule.option);
  return <div className="survey-condition">
    <label className="survey-select-label">표시 조건
      <select className="survey-select" aria-label={`${index + 1}번 질문 표시 기준`} disabled={locked}
        value={rule?.question_id ?? ''} onChange={event => {
          const selected = sources.find(item => item.id === event.target.value);
          onChange(selected ? { question_id: selected.id, option: selected.choices[0] } : null);
        }}>
        <option value="">항상 표시</option>
        {rule && !source && <option disabled value={rule.question_id}>기준 질문을 다시 선택하세요</option>}
        {sources.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
    </label>
    {source && <label className="survey-select-label">다음 선택지를 고른 경우만 표시
      <select className="survey-select" aria-label={`${index + 1}번 질문 표시 선택지`} disabled={locked}
        value={rule.option} onChange={event => onChange({ ...rule, option: event.target.value })}>
        {invalid && <option disabled value={rule.option}>선택지를 다시 지정하세요</option>}
        {source.choices.map(choice => <option key={choice} value={choice}>{choice}</option>)}
      </select>
    </label>}
    {invalid && <p role="alert">기준 질문이나 선택지가 바뀌었어요. 표시 조건을 다시 지정해 주세요.</p>}
  </div>;
}
