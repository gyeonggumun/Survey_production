import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  CircleAlert,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';
import { getSafeReturnPath } from './authRedirect.js';
import { googleLoginEnabled, isPreviewDeployment } from '../lib/supabase.js';
import { beginGoogleLogin } from './googleAuth.js';
import './AuthPage.css';

const authModes = {
  login: ['다시 만나 반가워요', '이메일과 비밀번호로 로그인해 작업을 이어가세요.', '로그인'],
  signup: ['새 계정을 만들어요', '이메일 주소를 등록하고 모아 설문을 시작해 보세요.', '계정 만들기'],
  forgot: ['비밀번호를 다시 설정해요', '가입한 이메일로 재설정 링크를 보내 드려요.', '재설정 링크 보내기'],
  resend: ['가입 확인 메일을 다시 보내요', '가입할 때 입력한 이메일 주소를 알려 주세요.', '가입 확인 메일 다시 보내기'],
  'reset-password': ['새 비밀번호를 입력해요', '계정에 사용할 새 비밀번호를 입력해 주세요.', '비밀번호 변경하기'],
};
const checkInbox = '메일이 보이지 않으면 스팸함도 확인해 주세요.';

function getAuthErrorMessage(error, offerGoogle = false) {
  const code = String(error?.code ?? '').toLowerCase();
  const message = String(error?.message ?? '').toLowerCase();

  if (code.includes('invalid_credentials') || message.includes('invalid login credentials')) {
    return '이메일 또는 비밀번호가 올바르지 않습니다.';
  }
  if (code.includes('email_not_confirmed') || message.includes('email not confirmed')) {
    return '이메일 인증을 먼저 완료해 주세요.';
  }
  if (code === 'email_address_not_authorized' || message.includes('email address not authorized')) {
    return offerGoogle
      ? '이 주소로는 인증 메일을 보낼 수 없어요. 위의 ‘Google로 계속하기’로 가입해 주세요.'
      : '이 주소로는 인증 메일을 보낼 수 없어요. 아래 계정 도움말을 확인해 주세요.';
  }
  if (code.includes('user_already_exists') || message.includes('user already registered')) {
    return '이미 가입된 이메일입니다. 로그인해 주세요.';
  }
  if (code.includes('weak_password') || message.includes('password should be')) {
    return '비밀번호 기준을 확인해 주세요. 8자 이상으로 설정하는 것을 권장합니다.';
  }
  if (code.includes('same_password')) {
    return '기존 비밀번호와 다른 비밀번호를 입력해 주세요.';
  }
  if (code.includes('redirect_to_not_allowed') || message.includes('redirect url')) {
    return 'Supabase 인증 설정에서 현재 사이트 주소를 허용된 리디렉션 URL에 추가해 주세요.';
  }
  if (code.includes('over_email_send_rate_limit') || code.includes('over_request_rate_limit') || error?.status === 429 || message.includes('rate limit')) {
    return '요청이 잠시 많아요. 잠시 기다린 뒤 다시 요청해 주세요.';
  }
  if (message.includes('failed to fetch') || message.includes('network')) {
    return 'Supabase에 연결할 수 없습니다. 연결 정보와 네트워크를 확인해 주세요.';
  }
  return '요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.';
}

export default function AuthPage() {
  const { canResetPassword, isConfigured, signIn, signUp, resendSignupEmail, requestPasswordReset, updatePassword } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mode, setMode] = useState(() => {
    if (location.pathname === '/reset-password') return 'reset-password';
    const requested = new URLSearchParams(location.search).get('mode');
    return ['signup', 'forgot', 'resend'].includes(requested) ? requested : 'login';
  });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [errorMessage, setErrorMessage] = useState(() => {
    const status = new URLSearchParams(location.search).get('google');
    if (status === 'cancelled') return 'Google 로그인을 취소했어요. 다른 방법으로 로그인할 수 있어요.';
    if (status === 'failed') return 'Google 로그인에 실패했어요. 같은 탭에서 다시 시도하거나 이메일로 로그인해 주세요.';
    return '';
  });
  const [noticeMessage, setNoticeMessage] = useState('');
  const [mailCooldown, setMailCooldown] = useState(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const emailOnly = mode === 'forgot' || mode === 'resend';
  const resetUnavailable = mode === 'reset-password' && !canResetPassword;
  const waitingForMail = (emailOnly || mode === 'signup') &&
    remainingSeconds > 0 && mailCooldown?.email === email.trim().toLowerCase();
  const [heading, description, submitLabel] = authModes[mode];
  const showSocial = mode === 'login' || mode === 'signup';

  useEffect(() => {
    if (!showSocial || !isConfigured) return;
    const controller = new AbortController();
    googleLoginEnabled(controller.signal).then(enabled => {
      if (!controller.signal.aborted) setGoogleEnabled(enabled);
    }).catch(() => {
      if (!controller.signal.aborted) setGoogleEnabled(false);
    });
    return () => controller.abort();
  }, [showSocial, isConfigured]);

  function loginWithGoogle() {
    if (isSubmitting) return;
    try {
      beginGoogleLogin(location);
    } catch {
      setErrorMessage('Google 로그인을 시작할 수 없어요. 브라우저 저장소를 허용하거나 이메일로 로그인해 주세요.');
    }
  }

  useEffect(() => {
    if (!mailCooldown) return;
    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((mailCooldown.until - Date.now()) / 1000));
      setRemainingSeconds(seconds);
      if (!seconds) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [mailCooldown]);

  function startMailCooldown(recipient) {
    setMailCooldown({ email: recipient.toLowerCase(), until: Date.now() + 60_000 });
    setRemainingSeconds(60);
  }

  const chooseMode = (nextMode) => {
    setMode(nextMode);
    setErrorMessage('');
    setNoticeMessage('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isSubmitting || waitingForMail || resetUnavailable) return;
    const recipient = email.trim();
    setErrorMessage('');
    setNoticeMessage('');

    if ((mode === 'signup' || mode === 'reset-password') && password !== passwordConfirmation) {
      setErrorMessage('비밀번호 확인이 일치하지 않습니다. 다시 확인해 주세요.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (emailOnly) {
        const { error } = mode === 'forgot'
          ? await requestPasswordReset(recipient, { redirectTo: `${window.location.origin}/reset-password` })
          : await resendSignupEmail(recipient, window.location.origin);
        if (error) {
          setErrorMessage(getAuthErrorMessage(error));
          return;
        }
        startMailCooldown(recipient);
        setNoticeMessage(mode === 'forgot'
          ? `해당 이메일로 가입된 계정이 있다면 재설정 링크를 보냈어요. ${checkInbox}`
          : `이메일 확인이 필요한 계정이 있다면 가입 확인 메일을 다시 보냈어요. ${checkInbox}`);
        return;
      }

      if (mode === 'reset-password') {
        const { error } = await updatePassword(password);
        if (error) {
          setErrorMessage(getAuthErrorMessage(error));
          return;
        }
        setPassword('');
        setPasswordConfirmation('');
        navigate('/', { replace: true });
        return;
      }

      if (mode === 'signup') {
        const { data, error } = await signUp({
          email: recipient,
          password,
          options: { emailRedirectTo: window.location.origin },
        });

        if (error) {
          setErrorMessage(getAuthErrorMessage(error, googleEnabled));
          return;
        }

        if (data?.session) {
          navigate(getSafeReturnPath(location), { replace: true });
          return;
        }

        startMailCooldown(recipient);
        setNoticeMessage(`가입 요청을 받았어요. 이메일로 받은 링크를 열어 가입을 확인해 주세요. ${checkInbox}`);
        setMode('login');
        setPassword('');
        setPasswordConfirmation('');
        return;
      }

      const { data, error } = await signIn({ email: recipient, password });
      if (error) {
        setErrorMessage(getAuthErrorMessage(error));
        return;
      }
      if (!data?.session) {
        setErrorMessage('로그인 세션을 확인하지 못했어요. 다시 시도해 주세요.');
        return;
      }

      navigate(getSafeReturnPath(location), { replace: true });
    } catch (error) {
      setErrorMessage(getAuthErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  const busy = isSubmitting;

  return (
    <main className="auth-page">
      <div className="auth-layout">
        <section className="auth-intro" aria-label="모아 설문 소개">
          <Link className="auth-brand" to="/" aria-label="모아 설문 홈">
            <img className="auth-brand-mark" src="/moa-logo.svg" alt="" />
            <span className="auth-brand-name">모아<span>설문</span></span>
          </Link>

          <div className="auth-intro-copy">
            <span className="auth-eyebrow"><Sparkles size={15} aria-hidden="true" /> MOA SURVEY</span>
            <h1>의견을 모으는 일,<br /><span>함께 시작해요.</span></h1>
            <p>질문을 만들고 생각을 모아 더 나은 다음을 준비해 보세요.</p>
            <ul className="auth-benefit-list">
              <li><span><Check size={14} aria-hidden="true" /></span>내 계정으로 설문 공간을 안전하게 관리해요</li>
              <li><span><Check size={14} aria-hidden="true" /></span>로그인 후 나만의 작업 화면으로 이동해요</li>
              <li><span><Check size={14} aria-hidden="true" /></span>모바일에서도 편안하게 사용할 수 있어요</li>
            </ul>
            <Link className="auth-demo-link" to="/demo">가입 전에 설문 체험하기 <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>

          <div className="auth-intro-footnote">
            <ShieldCheck size={16} aria-hidden="true" />
            <span>인증은 Supabase Auth로 처리되며 비밀번호를 앱에서 직접 저장하지 않습니다.</span>
          </div>
          <span className="auth-decoration auth-decoration-one" aria-hidden="true" />
          <span className="auth-decoration auth-decoration-two" aria-hidden="true" />
        </section>

        <section className="auth-content" aria-labelledby="auth-heading">
          <div className="auth-content-top">
            <span>나의 작업 공간</span>
            <span className="auth-stage-pill"><span /> MVP · 인증 단계</span>
          </div>

          <div className="auth-card">
            <div className="auth-card-icon" aria-hidden="true"><LockKeyhole size={21} /></div>
            <span className="auth-card-kicker">WELCOME TO MOA</span>
            <h2 id="auth-heading">{heading}</h2>
            <p className="auth-card-description">
              {mode === 'signup' && googleEnabled
                ? '일부 주소는 가입 확인 메일을 받을 수 없어요. Google로 가입하면 확인 메일 없이 시작할 수 있어요.'
                : description}
            </p>

            {showSocial && <div className="auth-mode-tabs" role="tablist" aria-label="계정 작업 선택">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                className={mode === 'login' ? 'auth-mode-tab auth-mode-tab-active' : 'auth-mode-tab'}
                onClick={() => chooseMode('login')}
              >로그인</button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                className={mode === 'signup' ? 'auth-mode-tab auth-mode-tab-active' : 'auth-mode-tab'}
                onClick={() => chooseMode('signup')}
              >회원가입</button>
            </div>}

            {showSocial && googleEnabled && <>
              <button className="auth-google-button" type="button" onClick={loginWithGoogle} disabled={busy}>
                <img src="/google.svg" width="20" height="20" alt="" />Google로 계속하기
              </button>
              <div className="auth-divider">또는 이메일로 {mode === 'signup' ? '회원가입' : '로그인'}</div>
            </>}

            {!isConfigured && (
              <div className="auth-feedback auth-feedback-setup" role="alert">
                <CircleAlert size={17} aria-hidden="true" />
                {isPreviewDeployment ? <span>미리보기용 테스트 DB를 연결하면 로그인할 수 있어요. <Link to="/demo">계정 없이 체험하기</Link></span> :
                  <span>로컬 테스트 DB의 URL과 공개 키를 <code>.env</code>에 설정한 뒤 개발 서버를 다시 시작해 주세요.</span>}
              </div>
            )}

            {noticeMessage && (
              <div className="auth-feedback auth-feedback-success" role="status" aria-live="polite">
                <CheckCircle2 size={17} aria-hidden="true" /><span>{noticeMessage}</span>
              </div>
            )}
            {errorMessage && (
              <div className="auth-feedback auth-feedback-error" role="alert">
                <CircleAlert size={17} aria-hidden="true" /><span>{errorMessage}</span>
              </div>
            )}

            {resetUnavailable ? (
              <div className="auth-feedback auth-feedback-error" role="status">
                <CircleAlert size={17} aria-hidden="true" />
                <span>재설정 링크가 유효하지 않거나 만료됐어요. 새 링크를 요청해 주세요.</span>
              </div>
            ) : <form className="auth-form" onSubmit={handleSubmit}>
              {mode !== 'reset-password' && <div className="auth-field">
                <label htmlFor="auth-email">이메일</label>
                <div className="auth-input-shell">
                  <Mail size={17} aria-hidden="true" />
                  <input
                    id="auth-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    placeholder="name@example.com"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    disabled={!isConfigured || busy}
                  />
                </div>
              </div>}

              {!emailOnly && <div className="auth-field">
                <label htmlFor="auth-password">비밀번호</label>
                <div className="auth-input-shell">
                  <LockKeyhole size={17} aria-hidden="true" />
                  <input
                    id="auth-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    placeholder={mode === 'login' ? '비밀번호를 입력해 주세요' : '8자 이상 입력해 주세요'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    minLength={mode === 'signup' || mode === 'reset-password' ? 8 : undefined}
                    required
                    disabled={!isConfigured || busy}
                  />
                  <button
                    className="auth-password-toggle"
                    type="button"
                    aria-label={showPassword ? '비밀번호 숨기기' : '비밀번호 표시'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((visible) => !visible)}
                    disabled={!isConfigured || busy}
                  >
                    {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                  </button>
                </div>
                {mode !== 'login' && <span className="auth-field-hint">비밀번호는 8자 이상으로 입력해 주세요.</span>}
              </div>}

              {(mode === 'signup' || mode === 'reset-password') && (
                <div className="auth-field">
                  <label htmlFor="auth-password-confirmation">비밀번호 확인</label>
                  <div className="auth-input-shell">
                    <LockKeyhole size={17} aria-hidden="true" />
                    <input
                      id="auth-password-confirmation"
                      name="passwordConfirmation"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="비밀번호를 한 번 더 입력해 주세요"
                      value={passwordConfirmation}
                      onChange={(event) => setPasswordConfirmation(event.target.value)}
                      minLength={8}
                      required
                      disabled={!isConfigured || busy}
                    />
                  </div>
                </div>
              )}

              <button className="auth-submit-button" type="submit" disabled={!isConfigured || busy || waitingForMail}>
                <span>
                  {!isConfigured
                    ? 'Supabase 설정이 필요해요'
                    : busy
                      ? '처리 중이에요'
                      : waitingForMail ? `${remainingSeconds}초 뒤에 다시 요청할 수 있어요` : submitLabel}
                </span>
                {!busy && isConfigured && <ArrowRight size={17} aria-hidden="true" />}
                {busy && <span className="auth-spinner" aria-hidden="true" />}
              </button>
            </form>}

            {mode === 'login' && <button className="auth-text-button" type="button" onClick={() => chooseMode('forgot')}>비밀번호를 잊으셨나요?</button>}
            {mode === 'login' && <button className="auth-text-button" type="button" onClick={() => chooseMode('resend')}>가입 확인 메일 다시 받기</button>}
            {emailOnly && <button className="auth-text-button" type="button" onClick={() => chooseMode('login')}>로그인으로 돌아가기</button>}
            {resetUnavailable && <Link className="auth-text-button" to="/auth?mode=forgot">새 재설정 링크 요청</Link>}
            <Link className="auth-text-button" to="/help#account">계정 도움말</Link>

            <div className="auth-card-footer">
              <ShieldCheck size={15} aria-hidden="true" />
              <span>계정 인증 정보를 안전하게 보호하세요. 다른 사람과 비밀번호를 공유하지 마세요.</span>
            </div>
          </div>

          <p className="auth-content-footer">모아 설문 <span>·</span> 더 나은 질문을 위한 작은 시작</p>
        </section>
      </div>
    </main>
  );
}
