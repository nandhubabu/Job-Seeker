import { useEffect, useState } from 'react';
import { ArrowLeft, Briefcase, KeyRound, MailCheck } from 'lucide-react';
import { ErrorBanner } from '../components/Badges';
import { useAuth } from '../contexts/AuthContext';
import { authApi, extractErrorMessage } from '../services/api';

type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

export function AuthPage() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [universalEmailReady, setUniversalEmailReady] = useState<boolean | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void authApi
      .recoveryStatus()
      .then((s) => setUniversalEmailReady(s.universalEmailReady))
      .catch(() => undefined);
    const params = new URLSearchParams(window.location.search);
    const urlMode = params.get('mode');
    const urlEmail = params.get('email');
    const urlCode = params.get('code');
    if (urlEmail) setEmail(urlEmail);
    if (urlCode) setResetCode(urlCode.replace(/\D/g, '').slice(0, 6));
    if (urlMode === 'reset') {
      setMode('reset');
    } else if (urlMode === 'forgot') {
      setMode('forgot');
    }
  }, []);

  const switchMode = (next: AuthMode) => {
    setError(null);
    setNotice(null);
    setMode(next);
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else if (mode === 'register') {
        await register(email, password, fullName);
      } else if (mode === 'forgot') {
        const res = await authApi.forgotPassword(email);
        setNotice(`${res.message} (Code valid for ${res.expiresMinutes} minutes.)`);
        setMode('reset');
      } else {
        if (password !== confirmPassword) {
          setError('New password and confirmation password do not match.');
          return;
        }
        const res = await authApi.resetPassword({
          email,
          code: resetCode.trim(),
          newPassword: password,
        });
        setPassword('');
        setConfirmPassword('');
        setResetCode('');
        setNotice(res.message);
        setMode('login');
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white">
            <Briefcase className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">AI Job Seeker Platform</h1>
            <p className="text-xs text-slate-500">Multi-model job discovery, matching &amp; tracking</p>
          </div>
        </div>

        {(mode === 'login' || mode === 'register') && (
          <div className="mb-6 grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-sm font-medium">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`rounded-md py-1.5 ${mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`rounded-md py-1.5 ${mode === 'register' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
            >
              Create Account
            </button>
          </div>
        )}

        {(mode === 'forgot' || mode === 'reset') && (
          <div className="mb-5 flex items-center justify-between rounded-lg border border-indigo-100 bg-indigo-50/60 px-3 py-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-indigo-900">
              {mode === 'forgot' ? <MailCheck className="h-4 w-4 text-indigo-600" /> : <KeyRound className="h-4 w-4 text-indigo-600" />}
              {mode === 'forgot' ? 'Email Password Recovery' : 'Verify Email Code & Reset Password'}
            </div>
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-700 hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Sign In
            </button>
          </div>
        )}

        {mode === 'forgot' && universalEmailReady === false && (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
            Universal Email sender is not configured yet. If your account does not have personal SMTP saved, sign in and set up{' '}
            <span className="font-semibold">Universal Email Sender</span> under Settings &rarr; Password &amp; Email Authentication (or set{' '}
            <code className="rounded bg-white px-1">SMTP_USER</code> &amp; <code className="rounded bg-white px-1">SMTP_PASS</code> in <code className="rounded bg-white px-1">.env</code>).
          </div>
        )}

        <ErrorBanner message={error} />
        {notice && (
          <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
            {notice}
          </div>
        )}

        <form onSubmit={onSubmit} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Full Name</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Priya Nair"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="candidate@example.com"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {mode === 'reset' && (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">6-Digit Email Verification Code</label>
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="text-xs font-medium text-indigo-600 hover:underline"
                >
                  Resend code
                </button>
              </div>
              <input
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                required
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Enter 6-digit code from your email"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tracking-widest focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

          {mode !== 'forgot' && (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">
                  {mode === 'reset' ? 'New Password' : 'Password'}
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-xs font-medium text-indigo-600 hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

          {mode === 'reset' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Confirm New Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat new password"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {busy
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign In'
                : mode === 'register'
                  ? 'Create Account'
                  : mode === 'forgot'
                    ? 'Send Email Verification Code'
                    : 'Verify Code & Reset Password'}
          </button>

          {mode === 'forgot' && (
            <button
              type="button"
              onClick={() => switchMode('reset')}
              className="w-full text-center text-xs font-medium text-indigo-600 hover:underline"
            >
              Already have a 6-digit verification code? Enter it here
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
