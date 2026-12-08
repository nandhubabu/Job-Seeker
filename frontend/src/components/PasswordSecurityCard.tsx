import { useEffect, useState } from 'react';
import { Globe, KeyRound, MailCheck, Play, Save, ShieldCheck, Trash2 } from 'lucide-react';
import { authApi, extractErrorMessage, settingsApi } from '../services/api';

interface PasswordSecurityCardProps {
  userEmail: string;
  smtpRefreshKey?: number;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
}

const SMTP_PRESETS: Array<{ label: string; host: string; port: number; secure: boolean }> = [
  { label: 'Gmail (App Password)', host: 'smtp.gmail.com', port: 465, secure: true },
  { label: 'Outlook / Microsoft 365', host: 'smtp.office365.com', port: 587, secure: false },
  { label: 'Brevo Relay', host: 'smtp-relay.brevo.com', port: 587, secure: false },
];

export function PasswordSecurityCard({
  userEmail,
  smtpRefreshKey = 0,
  onSuccess,
  onError,
}: PasswordSecurityCardProps) {
  const [status, setStatus] = useState<{
    systemSmtpConfigured: boolean;
    userSmtpConfigured: boolean;
    passwordRecoveryReady: boolean;
    activeChannel: 'system_smtp' | 'user_smtp' | 'unconfigured';
  } | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busyChange, setBusyChange] = useState(false);

  const [otpRequested, setOtpRequested] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [resetConfirmVal, setResetConfirmVal] = useState('');
  const [busyReset, setBusyReset] = useState(false);

  // Universal Email (All-account password recovery sender)
  const [uSource, setUSource] = useState<'db' | 'env' | 'none'>('none');
  const [uHost, setUHost] = useState('smtp.gmail.com');
  const [uPort, setUPort] = useState(465);
  const [uSecure, setUSecure] = useState(true);
  const [uUser, setUUser] = useState('');
  const [uPass, setUPass] = useState('');
  const [uMaskedPass, setUMaskedPass] = useState('');
  const [uFromName, setUFromName] = useState('AI Job Seeker Platform');
  const [busyUniversal, setBusyUniversal] = useState(false);

  const refreshStatusAndUniversal = async () => {
    const [authStatus, univ] = await Promise.all([
      authApi.emailAuthStatus().catch(() => null),
      settingsApi.getUniversalEmail().catch(() => null),
    ]);
    if (authStatus) setStatus(authStatus);
    if (univ) {
      setUSource(univ.source);
      setUHost(univ.smtp_host);
      setUPort(univ.smtp_port);
      setUSecure(univ.smtp_secure);
      setUUser(univ.smtp_user);
      setUMaskedPass(univ.masked_pass);
      setUFromName(univ.from_name || 'AI Job Seeker Platform');
    }
  };

  useEffect(() => {
    void refreshStatusAndUniversal();
  }, [smtpRefreshKey]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    onError('');
    if (newPassword !== confirmPassword) {
      onError('New password and confirmation do not match.');
      return;
    }
    setBusyChange(true);
    try {
      const res = await authApi.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onSuccess(res.message);
    } catch (err) {
      onError(extractErrorMessage(err));
    } finally {
      setBusyChange(false);
    }
  };

  const handleSendResetCode = async () => {
    if (!userEmail) return;
    onError('');
    setBusyReset(true);
    try {
      const res = await authApi.forgotPassword(userEmail);
      setOtpRequested(true);
      onSuccess(`${res.message} (Expires in ${res.expiresMinutes} minutes)`);
    } catch (err) {
      onError(extractErrorMessage(err));
    } finally {
      setBusyReset(false);
    }
  };

  const handleVerifyAndReset = async (e: React.FormEvent) => {
    e.preventDefault();
    onError('');
    if (resetPasswordVal !== resetConfirmVal) {
      onError('Reset password and confirmation do not match.');
      return;
    }
    setBusyReset(true);
    try {
      const res = await authApi.resetPassword({
        email: userEmail,
        code: otpCode.trim(),
        newPassword: resetPasswordVal,
      });
      setOtpCode('');
      setResetPasswordVal('');
      setResetConfirmVal('');
      setOtpRequested(false);
      onSuccess(res.message);
    } catch (err) {
      onError(extractErrorMessage(err));
    } finally {
      setBusyReset(false);
    }
  };

  const handleSaveUniversal = async (e: React.FormEvent) => {
    e.preventDefault();
    onError('');
    setBusyUniversal(true);
    try {
      const saved = await settingsApi.saveUniversalEmail({
        smtp_host: uHost,
        smtp_port: uPort,
        smtp_secure: uSecure,
        smtp_user: uUser,
        smtp_pass: uPass || undefined,
        from_name: uFromName || 'AI Job Seeker Platform',
        from_email: uUser,
      });
      setUPass('');
      setUMaskedPass(saved.masked_pass);
      setUSource(saved.source);
      await refreshStatusAndUniversal();
      onSuccess('Saved encrypted Universal Email authentication sender for all user accounts.');
    } catch (err) {
      onError(extractErrorMessage(err));
    } finally {
      setBusyUniversal(false);
    }
  };

  const handleTestUniversal = async () => {
    onError('');
    setBusyUniversal(true);
    try {
      const res = await settingsApi.testUniversalEmail();
      onSuccess(res.message);
    } catch (err) {
      onError(extractErrorMessage(err));
    } finally {
      setBusyUniversal(false);
    }
  };

  const handleClearUniversal = async () => {
    onError('');
    setBusyUniversal(true);
    try {
      const res = await settingsApi.clearUniversalEmail();
      setUMaskedPass(res.smtp.masked_pass);
      setUSource(res.smtp.source);
      setUUser(res.smtp.smtp_user);
      await refreshStatusAndUniversal();
      onSuccess('Cleared stored Universal Email sender.');
    } catch (err) {
      onError(extractErrorMessage(err));
    } finally {
      setBusyUniversal(false);
    }
  };

  const badgeText =
    status?.activeChannel === 'system_smtp'
      ? 'Ready via Universal Email'
      : status?.activeChannel === 'user_smtp'
        ? 'Ready via Your Saved SMTP'
        : 'Configure Universal Email Below';

  const badgeStyle = status?.passwordRecoveryReady
    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
    : 'border-amber-200 bg-amber-50 text-amber-800';

  return (
    <div className="mb-6 rounded-xl border border-slate-200 bg-white p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <KeyRound className="h-4 w-4 text-indigo-600" /> Password &amp; Email Authentication Settings
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Configure one Universal Email sender for password-reset OTPs across all accounts, update your password, or verify via OTP sent to{' '}
            <span className="font-medium text-slate-700">{userEmail}</span>.
          </p>
        </div>
        <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${badgeStyle}`}>
          <ShieldCheck className="h-3.5 w-3.5" />
          {badgeText}
        </span>
      </div>

      {/* Universal Email Sender (Works for all accounts including signed-out Forgot Password) */}
      <form onSubmit={handleSaveUniversal} className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-indigo-950">
              <Globe className="h-4 w-4 text-indigo-600" /> Universal Email Sender (Password Authentication for All Accounts)
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              One encrypted sender used automatically when any user clicks &ldquo;Forgot password?&rdquo; on the login screen &mdash; no manual <code className="rounded bg-white px-1 py-0.5 text-[11px]">.env</code> edit needed.
              {uSource === 'env' ? ' Currently using .env fallback.' : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SMTP_PRESETS.map((p) => (
              <button
                key={p.host}
                type="button"
                onClick={() => {
                  setUHost(p.host);
                  setUPort(p.port);
                  setUSecure(p.secure);
                }}
                className="rounded border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-5">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">SMTP Host</label>
            <input
              required
              value={uHost}
              onChange={(e) => setUHost(e.target.value)}
              placeholder="smtp.gmail.com"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Port</label>
            <input
              type="number"
              required
              value={uPort}
              onChange={(e) => setUPort(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Universal Sender Email</label>
            <input
              type="email"
              required
              value={uUser}
              onChange={(e) => setUUser(e.target.value)}
              placeholder="noreply-auth@gmail.com"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              App Password / SMTP Key {uMaskedPass ? `(${uMaskedPass})` : ''}
            </label>
            <input
              type="password"
              value={uPass}
              onChange={(e) => setUPass(e.target.value)}
              placeholder={uMaskedPass ? 'Saved (enter new to update)' : '16-char Gmail App Password'}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Display Name</label>
            <input
              value={uFromName}
              onChange={(e) => setUFromName(e.target.value)}
              placeholder="AI Job Seeker Platform"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={uSecure} onChange={(e) => setUSecure(e.target.checked)} />
            Use SSL/TLS (port 465)
          </label>
          <button
            type="submit"
            disabled={busyUniversal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" /> Save Universal Email
          </button>
          <button
            type="button"
            disabled={busyUniversal}
            onClick={handleTestUniversal}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" /> Test Universal Email
          </button>
          {uSource === 'db' && (
            <button
              type="button"
              disabled={busyUniversal}
              onClick={handleClearUniversal}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear Universal Email
            </button>
          )}
        </div>
      </form>

      <div className="grid gap-6 lg:grid-cols-2">
        <form onSubmit={handleChangePassword} className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 space-y-3">
          <h3 className="text-sm font-semibold text-slate-800">Change Current Password</h3>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Current Password</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Enter current password"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">New Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min 8 characters"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Confirm New Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat new password"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={busyChange}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {busyChange ? 'Updating...' : 'Update Password'}
          </button>
        </form>

        <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-800">Forgot Current Password? (Email OTP Reset)</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Receive a single-use 6-digit verification code via email authentication (15-min expiry).
              </p>
            </div>
            <button
              type="button"
              disabled={busyReset}
              onClick={handleSendResetCode}
              className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <MailCheck className="h-3.5 w-3.5" />
              {otpRequested ? 'Resend Code' : 'Send Email Code'}
            </button>
          </div>

          <form onSubmit={handleVerifyAndReset} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">6-Digit Email Verification Code</label>
              <input
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                required
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="e.g. 482910"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm tracking-widest"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">New Password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  placeholder="Min 8 characters"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Confirm Password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={resetConfirmVal}
                  onChange={(e) => setResetConfirmVal(e.target.value)}
                  placeholder="Repeat new password"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busyReset}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-4 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
            >
              {busyReset ? 'Verifying...' : 'Verify Code & Reset Password'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
