import { lazy, useEffect, useRef } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import PublicSurveyPage from '../surveys/PublicSurveyPage.jsx';
import { useAuth } from './AuthContext.jsx';
import { getSafeReturnPath } from './authRedirect.js';
import { googlePath, handleGoogleLogin } from './googleAuth.js';
import { supabase } from '../lib/supabase.js';

const AuthPage = lazy(() => import('./AuthPage.jsx'));
const WelcomePage = lazy(() => import('../landing/WelcomePages.jsx').then(({ WelcomePage }) => ({ default: WelcomePage })));
const DemoPage = lazy(() => import('../landing/WelcomePages.jsx').then(({ DemoPage }) => ({ default: DemoPage })));
const ResponseDataPage = lazy(() => import('../landing/WelcomePages.jsx').then(({ ResponseDataPage }) => ({ default: ResponseDataPage })));
const ServiceStatusPage = lazy(() => import('../landing/ServiceStatusPage.jsx'));
const HelpPage = lazy(() => import('../landing/HelpPage.jsx'));
const Workspace = lazy(() => import('../App.jsx'));
const SurveyFlow = lazy(() => import('../surveys/SurveyFlow.jsx'));
const OperationsPage = lazy(() => import('./OperationsPage.jsx'));

export function LoadingScreen({ message = '화면을 불러오고 있어요' }) {
  return (
    <main className="auth-loading-screen" role="status" aria-live="polite">
      <span className="auth-loading-mark" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      <strong>{message}</strong>
      <span>잠시만 기다려 주세요.</span>
    </main>
  );
}

export function RouteLoadError() {
  return <main className="auth-loading-screen" role="alert">
    <strong>화면을 불러오지 못했어요</strong>
    <button className="survey-button survey-button-secondary" type="button" onClick={() => window.location.reload()}>새로고침</button>
  </main>;
}

function GoogleLogin() {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    async function connect() {
      try {
        const destination = await handleGoogleLogin(supabase?.auth, window.location, sessionStorage);
        window.location.replace(destination);
      } catch {
        window.location.replace('/auth?google=failed');
      }
    }
    connect();
  }, []);
  return <LoadingScreen message="Google 계정으로 연결하고 있어요" />;
}

export default function AuthGate() {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  // 공개 설문 응답은 로그인 없이 접근할 수 있습니다.
  if (/^\/s\/[^/]+\/?$/.test(location.pathname)) {
    return <Routes><Route path="/s/:surveyId" element={<PublicSurveyPage />} /></Routes>;
  }

  if (location.pathname === '/demo') return <DemoPage />;
  if (location.pathname === '/response-data') return <ResponseDataPage />;
  if (location.pathname === '/status' || location.pathname === '/status/') return <ServiceStatusPage />;
  if (location.pathname === '/help' || location.pathname === '/help/') return <HelpPage />;

  if (isLoading) return <LoadingScreen message="계정 정보를 확인하고 있어요" />;
  if (location.pathname === googlePath) return <GoogleLogin />;

  // 비밀번호 복구 링크는 세션이 생성된 뒤에도 재설정 화면에 남아야 합니다.
  if (location.pathname === '/reset-password') return <AuthPage key="reset-password" />;

  if (location.pathname === '/auth') {
    const recoveryRequest = new URLSearchParams(location.search).get('mode') === 'forgot';
    return user && !recoveryRequest ? <Navigate to={getSafeReturnPath(location)} replace /> : <AuthPage key={recoveryRequest ? 'forgot' : 'auth'} />;
  }

  if (location.pathname === '/' && !user) return <WelcomePage />;

  if (!user) {
    return <Navigate to="/auth" replace state={{ from: location }} />;
  }

  const Page = location.pathname === '/admin' ? OperationsPage :
    /^\/(?:surveys|results)(?:\/|$)/.test(location.pathname) ? SurveyFlow : Workspace;
  return <Page key={user.id} />;
}
