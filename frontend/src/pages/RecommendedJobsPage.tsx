import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, RefreshCw } from 'lucide-react';
import {
  EligibilityBadge,
  EmptyState,
  ErrorBanner,
  LoadingState,
  MatchScoreBadge,
  PageHeader,
} from '../components/Badges';
import { extractErrorMessage, jobsApi, matchesApi } from '../services/api';
import type { JobMatchDto } from '../types/api';

export function RecommendedJobsPage() {
  const [matches, setMatches] = useState<JobMatchDto[]>([]);
  const [fresherOnly, setFresherOnly] = useState(true);
  const [devOnly, setDevOnly] = useState(true);
  const [hideApplied, setHideApplied] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const items = await matchesApi.list({
        ...(fresherOnly ? { fresher_only: 'true' } : {}),
        ...(devOnly ? { dev_only: 'true' } : {}),
        ...(hideApplied ? { exclude_applied: 'true' } : {}),
      });
      setMatches(items);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [fresherOnly, devOnly, hideApplied]);

  const handleMarkAlreadyApplied = async (m: JobMatchDto) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await jobsApi.markApplied(m.job_id);
      if (hideApplied) {
        setMatches((prev) => prev.filter((item) => item.id !== m.id));
      } else {
        await load();
      }
      setMessage(`Marked '${m.job_title}' (${m.company_name}) as Already Applied — moved to Application Tracker.`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRecalculate = async () => {
    setBusy(true);
    setError(null);
    try {
      await matchesApi.recalculate();
      await load();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleOverride = async (m: JobMatchDto) => {
    const val = window.prompt('Enter manual override score (0-100) or leave blank to clear:', String(m.effective_score));
    if (val === null) return;
    const score = val.trim() === '' ? null : Number(val);
    await matchesApi.override(m.id, { manual_override_score: score });
    await load();
  };

  return (
    <div>
      <PageHeader
        title="Recommended Jobs"
        subtitle="Vacancies ranked by the 6-factor hybrid matching engine with separate eligibility checks."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800">
              <input
                type="checkbox"
                checked={fresherOnly}
                onChange={(e) => setFresherOnly(e.target.checked)}
                className="rounded border-indigo-300 text-indigo-600"
              />
              Fresher Only
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
              <input
                type="checkbox"
                checked={devOnly}
                onChange={(e) => setDevOnly(e.target.checked)}
                className="rounded border-emerald-300 text-emerald-600"
              />
              Software / Dev Only
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={hideApplied}
                onChange={(e) => setHideApplied(e.target.checked)}
                className="rounded border-slate-400 text-slate-700"
              />
              Hide Already Applied
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={handleRecalculate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
              Recalculate All Matches
            </button>
          </div>
        }
      />

      <ErrorBanner message={error} />
      {message && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      )}

      {loading ? (
        <LoadingState label="Ranking vacancies..." />
      ) : matches.length === 0 ? (
        <EmptyState
          title="No job matches computed yet"
          description="Upload and approve a resume, add jobs in Job Discovery, then click Recalculate All Matches."
        />
      ) : (
        <div className="space-y-4">
          {matches.map((m) => (
            <div key={m.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <Link to={`/jobs/${m.job_id}`} className="text-base font-semibold text-slate-900 hover:text-indigo-600">
                    {m.job_title}
                  </Link>
                  <div className="text-sm text-slate-600">
                    {m.company_name} • {m.location || 'Unspecified'} • {m.work_mode}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <EligibilityBadge status={m.eligibility_status} />
                  <MatchScoreBadge score={m.effective_score} />
                </div>
              </div>

              <p className="mt-2 text-sm text-slate-700">{m.explanation}</p>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs">
                <div className="flex flex-wrap gap-1.5">
                  <span className="font-medium text-slate-500">Matched:</span>
                  {m.matched_skills.slice(0, 5).map((s) => (
                    <span key={s} className="rounded bg-emerald-50 px-2 py-0.5 text-emerald-700">
                      {s}
                    </span>
                  ))}
                  {m.missing_skills.slice(0, 3).map((s) => (
                    <span key={s} className="rounded bg-rose-50 px-2 py-0.5 text-rose-700">
                      Missing: {s}
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleMarkAlreadyApplied(m)}
                    className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Already Applied
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOverride(m)}
                    className="font-medium text-slate-600 hover:text-indigo-600"
                  >
                    Override Score
                  </button>
                  <Link to={`/jobs/${m.job_id}`} className="font-semibold text-indigo-600 hover:underline">
                    Inspect Evidence →
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
