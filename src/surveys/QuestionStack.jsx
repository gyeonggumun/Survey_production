import { useEffect, useRef, useState } from 'react';
import { GripVertical } from 'lucide-react';

export default function QuestionStack({ questions, disabled, onMove, children }) {
  const stack = useRef(null);
  const badge = useRef(null);
  const pointer = useRef(null);
  const [drop, setDrop] = useState(null);

  function cancel() {
    const drag = pointer.current;
    if (!drag) return;
    pointer.current = null;
    cancelAnimationFrame(drag.frame);
    if (drag.handle.hasPointerCapture(drag.id)) drag.handle.releasePointerCapture(drag.id);
    setDrop(null);
  }

  useEffect(() => {
    const escape = event => { if (event.key === 'Escape') cancel(); };
    window.addEventListener('keydown', escape);
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('keydown', escape);
      window.removeEventListener('blur', cancel);
      cancel();
    };
  }, [questions, disabled]);

  function start(event, from) {
    if (pointer.current || event.button !== 0 || !event.isPrimary) return;
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    pointer.current = {
      handle, id: event.pointerId, from, startY: event.clientY,
      tops: Array.from(stack.current.children, card => card.getBoundingClientRect().top + window.scrollY),
    };
  }

  function destination(drag) {
    const bounds = stack.current.getBoundingClientRect();
    if (drag.x < bounds.left - 20 || drag.x > bounds.right + 20) return -1;
    // 카드 높이가 서로 달라도 포인터가 가리키는 질문 번호를 사용합니다.
    const y = drag.y + window.scrollY;
    return Math.max(0, drag.tops.findLastIndex(top => top <= y));
  }

  function follow() {
    const drag = pointer.current;
    if (!drag) return;
    const to = destination(drag);
    if (to !== drag.to) {
      drag.to = to;
      setDrop({ from: drag.from, to });
    }
    const top = Math.max(8, Math.min(window.innerHeight - 48, drag.y - 48));
    badge.current.style.top = top + 'px';
    badge.current.style.left = Math.max(8, Math.min(window.innerWidth - 158, drag.x + 12)) + 'px';
    const speed = drag.y < 140 ? -1 : drag.y > window.innerHeight - 64 ? 1 : 0;
    if (speed && to !== -1 && to + speed >= 0 && to + speed < questions.length) {
      window.scrollBy(0, speed * 10);
    }
    drag.frame = requestAnimationFrame(follow);
  }

  function move(event) {
    const drag = pointer.current;
    if (drag?.id !== event.pointerId) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (drag.frame == null && Math.abs(drag.y - drag.startY) >= 5) follow();
  }

  function finish(event) {
    const drag = pointer.current;
    if (drag?.id !== event.pointerId) return;
    move(event);
    const to = drag.frame == null ? -1 : destination(drag);
    cancel();
    if (to >= 0 && to !== drag.from) onMove(drag.from, to);
  }

  return <>
    <div className="survey-question-stack" ref={stack}>
      {questions.map((question, index) => {
        const target = drop?.to === index && drop.from !== index;
        const grip = <button type="button" className="survey-question-grip" id={`grip-${question.id}`}
          aria-label={`${index + 1}번 질문 순서 변경`} aria-keyshortcuts="ArrowUp ArrowDown"
          title="끌어서 이동하거나 위아래 방향키를 누르세요" disabled={disabled || questions.length < 2}
          onPointerDown={event => start(event, index)} onPointerMove={move} onPointerUp={finish}
          onPointerCancel={cancel} onLostPointerCapture={cancel}
          onKeyDown={event => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
            event.preventDefault();
            onMove(index, index + (event.key === 'ArrowUp' ? -1 : 1));
          }}>
          <GripVertical size={17} />질문 {String(index + 1).padStart(2, '0')}
        </button>;
        return <article key={question.id} className="survey-editor-card survey-question-card"
          data-dragging={drop?.from === index || undefined}
          data-drop={target ? (drop.from < index ? 'after' : 'before') : undefined}>
          {children(question, index, grip)}
        </article>;
      })}
    </div>
    <div ref={badge} className="survey-drag-badge" hidden={!drop} aria-hidden="true">
      {drop && (drop.to < 0 ? '이동 취소' : `질문 ${drop.from + 1} → ${drop.to + 1}번 위치`)}
    </div>
  </>;
}
