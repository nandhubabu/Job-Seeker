import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, ExternalLink, RefreshCw, ShieldAlert, Sparkles } from 'lucide-react';
import {
  EligibilityBadge,
  ErrorBanner,
  LoadingState,
  MatchScoreBadge,
  PageHeader,
  StatusBadge,
} from '../components/Badges';
import { applicationsApi, extractErrorMessage, jobsApi, matchesApi } from '../services/api';
import type { JobDto, JobMatchDto } from '../types/api';

export function JobDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [job, setJob] = useState<JobDto | null>(null);
  const [match, setMatch] = useState<JobMatchDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [j, allMatches] = await Promise.all([jobsApi.get(id), matchesApi.list()]);
      setJob(j);
      const found = allMatches.find((m) => m.job_id === id);
      if (found) {
        const fullMatch = await matchesApi.get(found.id);
        setMatch(fullMatch);
      } else {
        setMatch(null);
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [id]);

  const handleRematch = async () => {
    if (!id) return;
    setBusy(true);
    try {
      const m = await jobsApi.match(id);
      setMatch(m);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleStartApplication = async () => {
    if (!id) return;
    setBusy(true);
    try {
      const app = await applicationsApi.create({ job_id: id, status: 'Saved' });
      navigate(`/assistant?applicationId=${app.id}&jobId=${id}`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleMarkAlreadyApplied = async () => {
    if (!id) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await jobsApi.markApplied(id);
      setJob(res.job);
      setMessage('Marked as Already Applied — added to Application Tracker and hidden from Job Discovery.');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading || !job) return <LoadingState label="Loading job details..." />;

  const isAlreadyApplied = ['Applied', 'Assessment', 'Interview', 'Offer', 'Rejected', 'Withdrawn'].includes(
    job.application_status || ''
  );

  return (
    <div>
      <PageHeader
        title={job.title}
        subtitle={`${job.company_name} • ${job.location || 'Unspecified'} • Source: ${job.primary_source}`}
        actions={
          <>
            <button
              type="button"
              disabled={busy}
              onClick={handleRematch}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
              Recalculate Match
            </button>
            <button
              type="button"
              disabled={busy || isAlreadyApplied}
              onClick={handleMarkAlreadyApplied}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-sm font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" />
              {isAlreadyApplied ? `Already ${job.application_status}` : 'Already Applied'}
            </button>
            <button
              type="button"
              disabled={busy || job.status === 'expired'}
              onClick={handleStartApplication}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              Prepare Application
            </button>
          </>
        }
      />

      <ErrorBanner message={error} />
      {message && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      )}

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <MatchScoreBadge score={match?.effective_score ?? job.match_score} />
        <EligibilityBadge status={match?.eligibility_status ?? job.eligibility_status} />
        <StatusBadge status={job.status} />
        <StatusBadge status={job.work_mode} />
        {job.contact_email && (
          <span className="rounded-full bg-emerald-50 px-3 py-0.5 text-xs font-semibold text-emerald-700">
            HR Email: {job.contact_email}
          </span>
        )}
        {job.application_url && (
          <a
            href={job.application_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:underline"
          >
            Official Application Link <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {match && (
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">AI Match Explanation ({match.match_category})</h2>
                <span className="text-xs text-slate-500">Model: {match.model_used}</span>
              </div>
              <p className="mt-2 text-sm text-slate-700">{match.explanation}</p>

              {match.eligibility_reasons.length > 0 && (
                <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <ShieldAlert className="h-4 w-4" /> Eligibility Assessment ({match.eligibility_status})
                  </div>
                  <ul className="mt-1 list-disc pl-5">
                    {match.eligibility_reasons.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {Object.entries(match.factor_scores).map(([factor, info]) => (
                  <div key={factor} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
                      <span className="capitalize">{factor.replace(/_/g, ' ')}</span>
                      <span>
                        {info.score} / {info.maxWeight}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500">{info.note}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="mb-3 text-base font-semibold text-slate-900">Job Description</h2>
            <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-700">
              {job.description || 'No description text available.'}
            </pre>
          </div>
        </div>

        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="mb-3 text-sm font-semibold text-slate-900">Skills Gap Analysis</h3>
            <div className="space-y-3 text-xs">
              <div>
                <div className="mb-1 font-medium text-emerald-700">Exact Matches</div>
                <div className="flex flex-wrap gap-1">
                  {(match?.matched_skills || []).length > 0 ? (
                    match!.matched_skills.map((s) => (
                      <span key={s} className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-emerald-700">
                        <CheckCircle2 className="h-3 w-3" /> {s}
                      </span>
                    ))
                  ) : (
                    <span className="text-slate-400">None</span>
                  )}
                </div>
              </div>

              {(match?.related_skills?.length ?? 0) > 0 && (
                <div>
                  <div className="mb-1 font-medium text-amber-700">Related (Unverified)</div>
                  <ul className="space-y-1 text-amber-800">
                    {match!.related_skills.map((r) => (
                      <li key={r.requiredSkill} className="rounded bg-amber-50 px-2 py-1">
                        {r.relationship}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <div className="mb-1 font-medium text-rose-700">Missing Skills</div>
                <div className="flex flex-wrap gap-1">
                  {(match?.missing_skills || []).length > 0 ? (
                    match!.missing_skills.map((s) => (
                      <span key={s} className="rounded bg-rose-50 px-2 py-0.5 text-rose-700">
                        {s}
                      </span>
                    ))
                  ) : (
                    <span className="text-slate-400">None</span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {match && match.relevant_projects.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="mb-3 text-sm font-semibold text-slate-900">Supporting Resume Projects</h3>
              <ul className="space-y-2 text-xs">
                {match.relevant_projects.map((p) => (
                  <li key={p.name} className="rounded-lg bg-slate-50 p-2.5">
                    <div className="font-semibold text-slate-900">{p.name}</div>
                    <div className="mt-0.5 text-slate-600">{p.reason}</div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(job.source_references?.length ?? 0) > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="mb-2 text-sm font-semibold text-slate-900">Source References ({job.source_references!.length})</h3>
              <ul className="space-y-1.5 text-xs text-slate-600">
                {job.source_references!.map((ref) => (
                  <li key={ref.id} className="flex items-center justify-between">
                    <span className="font-medium capitalize">{ref.source_name}</span>
                    {ref.source_url && (
                      <a href={ref.source_url} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline">
                        View
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
