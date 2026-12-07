import { useEffect, useState } from 'react';
import { Clock, Download, Play, Trash2 } from 'lucide-react';
import { ErrorBanner, PageHeader } from '../components/Badges';
import { useAuth } from '../contexts/AuthContext';
import { analyticsApi, authApi, extractErrorMessage } from '../services/api';

export function SettingsPage() {
  const { user, logout } = useAuth();
  const [scheduler, setScheduler] = useState<{ active: boolean; isRunningCycle: boolean } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void analyticsApi.schedulerStatus().then(setScheduler).catch(() => undefined);
  }, []);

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
        subtitle="Manage background discovery schedules, personal data export, and account deletion."
      />

      <ErrorBanner message={error} />
      {message && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      )}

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
