import { useEffect, useState } from 'react';
import { Clock, Download, Mail, Play, Save, Trash2 } from 'lucide-react';
import { AiProviderCredentialsCard } from '../components/AiProviderCredentialsCard';
import { ErrorBanner, PageHeader } from '../components/Badges';
import { PasswordSecurityCard } from '../components/PasswordSecurityCard';
import { useAuth } from '../contexts/AuthContext';
import { analyticsApi, authApi, extractErrorMessage, settingsApi } from '../services/api';

export function SettingsPage() {
  const { user, logout } = useAuth();
  const [scheduler, setScheduler] = useState<{ active: boolean; isRunningCycle: boolean } | null>(null);
  const [smtpHost, setSmtpHost] = useState('smtp.gmail.com');
  const [smtpPort, setSmtpPort] = useState(465);
  const [smtpSecure, setSmtpSecure] = useState(true);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [maskedPass, setMaskedPass] = useState('');
  const [fromName, setFromName] = useState('');
  const [busy, setBusy] = useState(false);
  const [smtpRefreshKey, setSmtpRefreshKey] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void analyticsApi.schedulerStatus().then(setScheduler).catch(() => undefined);
    void settingsApi
      .getSmtp()
      .then((s) => {
        setSmtpHost(s.smtp_host);
        setSmtpPort(s.smtp_port);
        setSmtpSecure(s.smtp_secure);
        setSmtpUser(s.smtp_user);
        setMaskedPass(s.masked_pass);
        setFromName(s.from_name);
      })
      .catch(() => undefined);
  }, []);

  const handleSaveSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const saved = await settingsApi.saveSmtp({
        smtp_host: smtpHost,
        smtp_port: smtpPort,
        smtp_secure: smtpSecure,
        smtp_user: smtpUser,
        smtp_pass: smtpPass || undefined,
        from_name: fromName || user?.full_name,
        from_email: smtpUser,
      });
      setSmtpPass('');
      setMaskedPass(saved.masked_pass);
      setSmtpRefreshKey((k) => k + 1);
      setMessage('Saved encrypted SMTP settings.');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleTestSmtp = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await settingsApi.testSmtp();
      setMessage(res.message);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExportAllData = async () => {
    try {
      const data = await authApi.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `job_seeker_personal_data_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setMessage('Exported all personal data as JSON.');
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleDeleteAccount = async () => {
    if (!window.confirm('Permanently delete your account, resumes, generated documents, and job records? This cannot be undone.')) {
      return;
    }
    try {
      await authApi.deleteAccount();
      logout();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  return (
    <div>
      <PageHeader
        title="Settings & Privacy"
        subtitle="Upload write-only AI API URL & credentials, configure SMTP email sending, background schedules, and account privacy."
      />

      <ErrorBanner message={error} />
      {message && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      )}

      <div className="mb-6">
        <AiProviderCredentialsCard
          showAllStatusCards={false}
          onSuccess={(msg) => {
            setError(null);
            setMessage(msg);
          }}
          onError={(msg) => setError(msg || null)}
        />
      </div>

      <PasswordSecurityCard
        userEmail={user?.email || ''}
        smtpRefreshKey={smtpRefreshKey}
        onSuccess={(msg) => {
          setError(null);
          setMessage(msg || null);
        }}
        onError={(msg) => setError(msg || null)}
      />

      <form onSubmit={handleSaveSmtp} className="mb-6 rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="mb-2 flex items-center gap-2 text-base font-semibold text-slate-900">
          <Mail className="h-4 w-4 text-indigo-600" /> Email Sending (SMTP / Gmail App Password)
        </h2>
        <p className="mb-4 text-xs text-slate-500">
          Optional: configure your email &amp; App Password (stored AES-256 encrypted locally) to send approved applications with resume attachments directly from Application Tracker. Without SMTP, you can still use 1-click Gmail / mailto drafts.
        </p>

        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">SMTP Host</label>
            <input
              required
              value={smtpHost}
              onChange={(e) => setSmtpHost(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Port</label>
            <input
              type="number"
              required
              value={smtpPort}
              onChange={(e) => setSmtpPort(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Your Email (SMTP User)</label>
            <input
              type="email"
              required
              value={smtpUser}
              onChange={(e) => setSmtpUser(e.target.value)}
              placeholder="you@gmail.com"
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">
              App Password {maskedPass ? `(${maskedPass})` : ''}
            </label>
            <input
              type="password"
              value={smtpPass}
              onChange={(e) => setSmtpPass(e.target.value)}
              placeholder="16-char Gmail App Password"
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={smtpSecure} onChange={(e) => setSmtpSecure(e.target.checked)} />
            Use SSL/TLS (port 465)
          </label>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Save className="h-3.5 w-3.5" /> Save SMTP Settings
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleTestSmtp}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Play className="h-3.5 w-3.5" /> Test SMTP Connection
          </button>
        </div>
      </form>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-slate-900">
            <Clock className="h-4 w-4 text-indigo-600" /> Background Scheduler
          </h2>
          <p className="text-sm text-slate-600">
            Status: <span className="font-semibold text-slate-900">{scheduler?.active ? 'Running' : 'Idle / Manual'}</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Checks enabled job sources on their configured schedule (6h, 12h, daily, weekly), triggers due follow-up reminders, and verifies stale vacancies.
          </p>
          <button
            type="button"
            onClick={() =>
              void analyticsApi
                .runSchedulerNow()
                .then((r) => setMessage(`Scheduler cycle completed: ${r.syncedSources} sources synced, ${r.checkedJobs} jobs verified.`))
                .catch((err) => setError(extractErrorMessage(err)))
            }
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Play className="h-3.5 w-3.5" /> Run Scheduled Cycle Now
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="mb-3 text-base font-semibold text-slate-900">Account & Privacy Controls</h2>
          <p className="text-sm text-slate-600">Account: {user?.email}</p>
          <p className="mt-1 text-xs text-slate-500">
            Your resume and profile are never sent to external AI cloud providers unless you explicitly configure and enable that provider in AI Configuration.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleExportAllData}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" /> Export All Personal Data (JSON)
            </button>
            <button
              type="button"
              onClick={handleDeleteAccount}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete Account & All Data
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
