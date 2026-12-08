export const loadFailure = '설문을 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 불러와 주세요.';
export const linkUnavailable = '이 링크로 응답할 수 없어요. 설문을 보낸 사람에게 현재 응답 링크를 요청해 주세요.';

export function submissionIssue(error) {
  if (error?.code === 'PT429') return {
    action: 'rate-limited',
    message: '이 설문에 응답이 몰리고 있어요. 답변은 보관되어 있으니 잠시 기다렸다가 같은 답변으로 다시 제출해 주세요.',
  };
  if (error?.code === '22023') return {
    action: 'reload',
    message: '현재 질문과 입력한 답이 맞지 않아요. 질문을 다시 불러온 뒤 답변을 확인해 주세요.',
  };
  if (!error?.code || /fetch|network|timeout/i.test(error.message ?? '')) return {
    action: 'retry',
    message: '접수 여부를 확인할 수 없어요. 연결을 확인한 뒤 같은 답변으로 다시 제출해 주세요. 이미 접수됐다면 기존 접수를 확인해 드려요.',
  };
  return {
    action: 'retry',
    message: '응답을 제출하지 못했어요. 입력한 답은 이 화면에 있어요. 잠시 후 다시 제출해 주세요.',
  };
}
