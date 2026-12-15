const historyLimit = 50;
const typingInterval = 900;

export function editorValues({ title = '', description = '', questions = [], plan = null, limits } = {}) {
  return { title, description, questions, plan, closesAt: limits?.closesAt ?? '', maximum: limits?.maximum ?? '' };
}

export function startHistory(draft) {
  return { past: [], present: editorValues(draft), future: [] };
}

export function editorHistory(state, action) {
  const { past, present, future } = state;
  switch (action.type) {
    case 'reset':
      return startHistory(action.draft);
    case 'edit': {
      // 같은 입력란에서 연속으로 입력할 때만 이전 단계에 합칩니다.
      const merge = action.group && action.group === state.group && action.at - state.at < typingInterval;
      return {
        past: merge ? past : [...past, present].slice(-historyLimit),
        present: { ...present, ...action.patch },
        future: [],
        group: action.group,
        at: action.at,
      };
    }
    case 'undo':
      return past.length ? { past: past.slice(0, -1), present: past.at(-1), future: [...future, present] } : state;
    case 'redo':
      return future.length ? { past: [...past, present], present: future.at(-1), future: future.slice(0, -1) } : state;
    default:
      return state;
  }
}
