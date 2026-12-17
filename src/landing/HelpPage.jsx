import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import './welcome.css';

const topics = [
  ['account', '계정과 로그인'],
  ['submission', '응답 제출'],
  ['response-data', '응답 확인·삭제'],
  ['reporting', '설문 신고'],
  ['creator', '설문 작성·결과'],
];

export default function HelpPage() {
  const { hash } = useLocation();
  const { user } = useAuth();

  useEffect(() => {
    const topic = topics.find(([id]) => `#${id}` === hash);
    const heading = document.getElementById(topic?.[0] ?? 'help-title');
    heading?.focus({ preventScroll: true });
    if (topic) heading?.scrollIntoView({ block: 'start' });
    else window.scrollTo(0, 0);
  }, [hash]);

  return (
    <main className="public-survey-shell">
      <article className="public-survey-card response-data-page help-page">
        <Link to="/">모아 설문 홈</Link>
        <h1 id="help-title" tabIndex={-1}>모아 설문 도움말</h1>
        <nav className="help-topics" aria-label="도움말 항목">
          {topics.map(([id, label]) => <Link key={id} to={`/help#${id}`}>{label}</Link>)}
        </nav>

        <section aria-labelledby="account">
          <h2 id="account" tabIndex={-1}>계정과 로그인</h2>
          <p>Google로 가입했다면 로그인 화면에서 ‘Google로 계속하기’를 선택하고 처음 사용한 Google 계정으로 로그인하세요.</p>
          <p>인증 메일 발송이 제한된 주소는 재요청해도 메일을 받을 수 없어요. 처음 가입한다면 화면에 표시된 Google 버튼으로 시작할 수 있어요. 다른 이메일로 새로 가입하면 기존 설문은 보이지 않아요.</p>
          <p>가입 확인 메일이 보이지 않으면 가입에 사용한 주소와 스팸함을 확인하세요. 비밀번호를 잊었다면 재설정 메일을 요청할 수 있어요.</p>
          <div className="help-links">
            {!user && <Link to="/auth">로그인 화면으로 이동</Link>}
            {!user && <Link to="/auth?mode=resend">가입 확인 메일 다시 받기</Link>}
            <Link to="/auth?mode=forgot">비밀번호 재설정 요청</Link>
          </div>
        </section>

        <section aria-labelledby="submission">
          <h2 id="submission" tabIndex={-1}>응답 제출</h2>
          <p>접수 결과를 확인할 수 없다고 표시되면 작성 중인 탭에서 ‘같은 답변으로 다시 제출’을 누르세요. 이미 접수됐다면 기존 접수를 확인할 수 있어요.</p>
          <p>응답을 받지 않는다고 표시되면 ‘응답 상태 다시 확인’으로 수집이 재개됐는지 확인하세요. 링크를 열 수 없으면 설문을 보낸 사람에게 현재 링크를 요청하세요. 다른 설문이나 로그인 화면도 열리지 않으면 서비스 상태를 확인해 보세요.</p>
          <Link to="/status">서비스 상태 확인</Link>
        </section>

        <section aria-labelledby="response-data">
          <h2 id="response-data" tabIndex={-1}>응답 확인·삭제</h2>
          <p>설문 설명에 있는 문의처나 링크를 받은 경로로 작성자에게 문의하세요. 설문 주소와 대략적인 제출 시각을 알려주면 작성자가 대상 응답을 확인하는 데 도움이 됩니다.</p>
          <Link to="/response-data">응답 데이터 안내</Link>
        </section>

        <section aria-labelledby="reporting">
          <h2 id="reporting" tabIndex={-1}>설문 신고</h2>
          <p>스팸, 피싱 또는 과도한 개인정보 수집이 의심되면 공개 설문 하단의 ‘이 설문 신고하기’에서 사유를 선택해 접수하세요.</p>
        </section>

        <section aria-labelledby="creator">
          <h2 id="creator" tabIndex={-1}>설문 작성·결과</h2>
          <p>후속 질문의 ‘표시 조건’에서 앞선 객관식 질문과 선택지를 고르세요. 예를 들어 ‘불만족’을 선택한 사람에게만 이유를 물을 수 있어요. 복수 선택에서는 해당 항목이 포함되면 질문이 나타나요.</p>
          <p>숨겨진 질문은 필수 항목에서도 빠지며, 앞선 답을 바꿔 질문이 숨겨지면 입력한 답은 지워져요. 발행 전에 미리보기에서 확인하세요. 응답을 받은 뒤에는 표시 조건을 바꿀 수 없어요.</p>
          <p>질문의 ‘복제’ 버튼을 누르면 유형, 선택지, 필수 여부가 같은 질문이 바로 아래에 생겨요. 복제본을 수정해도 원본은 그대로예요. 질문은 최대 100개까지 만들 수 있어요.</p>
          <p>질문 번호를 마우스나 손가락으로 끌어 원하는 위치에 놓으세요. 화면 가장자리에서 계속 끌면 자동으로 스크롤되고 Esc를 누르면 이동이 취소돼요. 화살표 버튼을 누르거나 질문 번호에 초점을 두고 위아래 방향키로도 옮길 수 있어요. 응답이 들어온 뒤에는 복제가 제한되지만 순서는 바꿀 수 있어요.</p>
          <p>편집기 상단의 ‘실행 취소’와 ‘다시 실행’으로 최근 50단계까지 되돌리거나 다시 적용할 수 있어요. 단축키는 Ctrl+Z와 Ctrl+Shift+Z예요. Mac에서는 Ctrl 대신 ⌘를 사용하세요.</p>
          <p>편집 기록은 현재 탭에서만 유지돼요. 서버에 저장하거나 변경사항을 버리면 기록이 비워져요. 화면을 다시 열면 임시 저장된 내용만 복원돼요.</p>
          <p>저장 전 편집 내용은 같은 브라우저와 계정에서 해당 설문을 다시 열면 복원돼요. 처음 저장하기 전이라면 ‘새 설문 만들기’를 여세요. 현재 탭에만 저장됐다는 안내가 보이면 탭을 닫기 전에 서버에 저장하거나 편집본을 내려받으세요.</p>
          <p>서버 저장 여부가 불확실하면 ‘내 설문’에서 저장된 내용을 먼저 확인하세요. ‘내 편집본 내려받기’로 저장한 JSON 파일은 빈 ‘새 설문 만들기’ 화면의 ‘JSON 백업에서 복원’에서 열 수 있어요. 작성 중인 새 설문이 있다면 먼저 저장하고 새 설문을 여세요.</p>
          <p>파일을 선택하고 제목과 질문 수를 확인한 뒤 ‘새 설문으로 복원’을 누르세요. 질문과 비교 설정, 마감 시각, 최대 응답 수가 복원돼요. 기존 응답과 발행 상태는 가져오지 않아요. 수집 조건을 확인한 뒤 ‘임시 저장’을 눌러 새 설문을 저장하세요.</p>
          <p>편집 화면의 미리보기에서 휴대폰 크기로 확인한 뒤 발행하세요. 발행 후 자동 복사가 제한되면 선택된 응답 링크 주소를 직접 복사할 수 있어요. 응답 분석에서 기간을 설정하거나 CSV를 내려받을 수 있어요.</p>
          <p>표시 조건이 있는 설문은 ‘선택 경로별 응답 분포’에서 질문을 눌러 상세 결과로 이동할 수 있어요. 응답률은 선택한 기간에 제출된 설문 중 해당 질문이 표시된 건을 기준으로 계산해요. 표시된 건이 없으면 ‘—’, 표시됐지만 답변이 없으면 ‘0%’로 나와요.</p>
          <p>‘참여와 이탈’은 기간 내 처음 열어 본 방문을 기준으로 집계해요. 답변 입력을 시작했거나 바로 제출하면 응답 시작으로 계산해요. 제출일 기준 응답 수와 다를 수 있어요. 다른 탭에서 열거나 저장소를 차단하면 방문이 중복될 수 있고 통신 오류로 일부 기록이 빠질 수도 있어요.</p>
          <div className="help-links"><Link to="/surveys">내 설문 열기</Link><Link to="/results">응답 분석 열기</Link></div>
        </section>
      </article>
    </main>
  );
}
