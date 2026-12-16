import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, CheckCircle2, ExternalLink, Link2, Plus, RefreshCw, Search, Upload, XCircle } from 'lucide-react';
import {
  EligibilityBadge,
  EmptyState,
  ErrorBanner,
  LoadingState,
  MatchScoreBadge,
  PageHeader,
  StatusBadge,
} from '../components/Badges';
import { extractErrorMessage, jobsApi, sourcesApi } from '../services/api';
import type { JobDto } from '../types/api';

export function JobDiscoveryPage() {
  const [jobs, setJobs] = useState<JobDto[]>([]);
  const [search, setSearch] = useState('');
  const [workMode, setWorkMode] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [minScore, setMinScore] = useState('');
  const [fresherOnly, setFresherOnly] = useState(true);
  const [devOnly, setDevOnly] = useState(true);
  const [hideApplied, setHideApplied] = useState(true);
  const [sortBy, setSortBy] = useState('highest_match');
  const [importUrl, setImportUrl] = useState('');
  const [showManual, setShowManual] = useState(false);
  const [manualForm, setManualForm] = useState({ company_name: '', title: '', location: '', description: '', application_url: '' });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await jobsApi.list({
        search: search || undefined,
        work_mode: workMode || undefined,
        source: sourceFilter || undefined,
        min_score: minScore || undefined,
        fresher_only: fresherOnly ? 'true' : undefined,
        dev_only: devOnly ? 'true' : undefined,
        exclude_applied: hideApplied ? 'true' : undefined,
        sort_by: sortBy,
      });
      setJobs(res.items);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [sortBy, workMode, sourceFilter, fresherOnly, devOnly, hideApplied]);

  const handleMarkAlreadyApplied = async (job: JobDto) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await jobsApi.markApplied(job.id);
      setJobs((prev) =>
        hideApplied
          ? prev.filter((item) => item.id !== job.id)
          : prev.map((item) => (item.id === job.id ? { ...item, ...res.job, application_status: 'Applied' } : item))
      );
      setMessage(
        `Marked '${job.title}' (${job.company_name}) as Already Applied — added to Application Tracker and hidden from Job Discovery.`
      );
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDiscover = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const existingSources = await sourcesApi.list();
      if (existingSources.length === 0) {
        await sourcesApi.seedDefaults();
      }
      const res = await jobsApi.discover({ keywords: search || undefined, limit: 25 });
      setMessage(`Synced ${res.sourcesProcessed} enabled source(s) and recalculated matches.`);
      await load();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleImportUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importUrl.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await jobsApi.importUrl(importUrl.trim());
      setImportUrl('');
      setMessage(`Imported '${res.job.title}' (${res.match.match_score}% match).`);
      await load();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await jobsApi.addManual(manualForm);
      setManualForm({ company_name: '', title: '', location: '', description: '', application_url: '' });
      setShowManual(false);
      setMessage(`Added '${res.job.title}' (${res.match.match_score}% match).`);
      await load();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Job Discovery"
        subtitle="Browse normalized vacancies across enabled official APIs and user-provided URLs."
        actions={
          <>
            <button
              type="button"
              onClick={() => setShowManual((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-4 w-4" />
              Add Vacancy
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  const res = await jobsApi.syncStartupLeads();
                  setMessage(
                    `Synced ${res.totalLeads} startup launch leads (${res.created} new, ${res.updated} updated) into outreach & HR email queue.`
                  );
                  await load();
                } catch (err) {
                  setError(extractErrorMessage(err));
                } finally {
                  setBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500 bg-amber-50 px-3.5 py-2 text-sm font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
              Sync Startup & Sheet Leads
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              <Upload className="h-4 w-4" />
              Import Leads (PDF/CSV)
              <input
                type="file"
                accept=".pdf,.csv,.txt"
                className="hidden"
                disabled={busy}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setBusy(true);
                  setError(null);
                  try {
                    const res = await jobsApi.importStartupLeads(file);
                    setMessage(
                      `Imported ${res.totalLeads} startup leads from ${file.name} (${res.created} new, ${res.updated} updated).`
                    );
                    await load();
                  } catch (err) {
                    setError(extractErrorMessage(err));
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  const res = await sourcesApi.syncWatchlist(fresherOnly, devOnly);
                  setMessage(
                    `Scanned ${res.companiesChecked} companies (India startups, Kerala IT parks & global remote): ${res.newJobsCreated} new matching jobs added.`
                  );
                  await load();
                } catch (err) {
                  setError(extractErrorMessage(err));
                } finally {
                  setBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-50 px-3.5 py-2 text-sm font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
              Scan Startup Watchlist
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleDiscover}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
              Sync Enabled Sources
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

      {showManual && (
        <form onSubmit={handleManualSubmit} className="mb-6 space-y-3 rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">Add Job Vacancy Manually</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              required
              placeholder="Company Name"
              value={manualForm.company_name}
              onChange={(e) => setManualForm({ ...manualForm, company_name: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <input
              required
              placeholder="Job Title"
              value={manualForm.title}
              onChange={(e) => setManualForm({ ...manualForm, title: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <input
              placeholder="Location (e.g., Bengaluru / Remote)"
              value={manualForm.location}
              onChange={(e) => setManualForm({ ...manualForm, location: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <input
            placeholder="Official Application URL"
            value={manualForm.application_url}
            onChange={(e) => setManualForm({ ...manualForm, application_url: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
          <textarea
            required
            rows={4}
            placeholder="Paste full job description..."
            value={manualForm.description}
            onChange={(e) => setManualForm({ ...manualForm, description: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button type="submit" disabled={busy} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white">
            Save & Match Vacancy
          </button>
        </form>
      )}

      <div className="mb-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 lg:grid-cols-6">
        <div className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 lg:col-span-2">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void load()}
            placeholder="Search title, company, or skills..."
            className="w-full text-sm focus:outline-none"
          />
        </div>
        <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm">
          <option value="">All Sources</option>
          <option value="jsearch">JSearch (LinkedIn / Indeed / Glassdoor)</option>
          <option value="jooble">Jooble Portal Aggregator</option>
          <option value="adzuna">Adzuna Jobs API</option>
          <option value="infopark">Infopark Kerala</option>
          <option value="technopark">Technopark Trivandrum</option>
          <option value="cyberpark">UL CyberPark Kozhikode</option>
          <option value="himalayas">Himalayas Remote</option>
          <option value="jobicy">Jobicy Remote</option>
          <option value="remotive">Remotive Remote</option>
          <option value="workingnomads">Working Nomads Remote</option>
          <option value="startup_leads">Startup Launch Leads (Outreach)</option>
          <option value="job_sheet">Hyderabad Job Sheet (PDF)</option>
          <option value="weworkremotely">We Work Remotely</option>
          <option value="remoteok">RemoteOK</option>
          <option value="arbeitnow">Arbeitnow</option>
          <option value="greenhouse">Greenhouse (Startups)</option>
          <option value="lever">Lever (Startups)</option>
          <option value="ashby">Ashby (Startups)</option>
          <option value="workable">Workable (Startups)</option>
          <option value="smartrecruiters">SmartRecruiters</option>
        </select>
        <select value={workMode} onChange={(e) => setWorkMode(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm">
          <option value="">All Work Modes</option>
          <option value="remote">Remote</option>
          <option value="hybrid">Hybrid</option>
          <option value="onsite">On-site</option>
        </select>
        <select value={minScore} onChange={(e) => setMinScore(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm">
          <option value="">Any Match Score</option>
          <option value="85">85+ (Excellent)</option>
          <option value="70">70+ (Good)</option>
          <option value="55">55+ (Possible)</option>
        </select>
        <div className="flex gap-2">
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm">
            <option value="highest_match">Highest Match</option>
            <option value="newest">Newest</option>
            <option value="company">Company</option>
            <option value="salary">Salary</option>
          </select>
          <button type="button" onClick={() => void load()} className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm text-white">
            Filter
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 lg:col-span-6">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800">
              <input
                type="checkbox"
                checked={fresherOnly}
                onChange={(e) => setFresherOnly(e.target.checked)}
                className="rounded border-indigo-300 text-indigo-600"
              />
              Fresher Only (0–1 yrs)
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
              <input
                type="checkbox"
                checked={devOnly}
                onChange={(e) => setDevOnly(e.target.checked)}
                className="rounded border-emerald-300 text-emerald-600"
              />
              Software / Dev Roles Only (No BD/Sales/HR)
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={hideApplied}
                onChange={(e) => setHideApplied(e.target.checked)}
                className="rounded border-slate-400 text-slate-700"
              />
              Hide Already Applied
            </label>
          </div>
          <form onSubmit={handleImportUrl} className="flex flex-1 gap-2">
            <div className="flex flex-1 items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5">
              <Link2 className="h-4 w-4 text-slate-400" />
              <input
                type="url"
                value={importUrl}
                onChange={(e) => setImportUrl(e.target.value)}
                placeholder="Import a company career / job link (https://...)"
                className="w-full text-sm focus:outline-none"
              />
            </div>
            <button type="submit" disabled={busy} className="rounded-lg border border-slate-300 px-4 py-1.5 text-sm font-medium hover:bg-slate-50">
              Import URL
            </button>
          </form>
        </div>
      </div>

      {loading ? (
        <LoadingState label="Loading vacancies..." />
      ) : jobs.length === 0 ? (
        <EmptyState
          title="No jobs match these filters"
          description="Configure a Greenhouse/Lever/Ashby/Adzuna source in Job Sources or add a vacancy directly."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {jobs.map((job) => (
            <div key={job.id} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <Link to={`/jobs/${job.id}`} className="text-base font-semibold text-slate-900 hover:text-indigo-600">
                      {job.title}
                    </Link>
                    <div className="mt-0.5 text-sm font-medium text-slate-600">
                      {job.company_name} • {job.location || 'Location unspecified'}
                    </div>
                  </div>
                  <MatchScoreBadge score={job.match_score} />
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <EligibilityBadge status={job.eligibility_status} />
                  <StatusBadge status={job.work_mode} />
                  <StatusBadge status={job.application_status || job.status} />
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{job.primary_source}</span>
                  {job.contact_email && (
                    <span className="rounded bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                      HR: {job.contact_email}
                    </span>
                  )}
                </div>

                {(job.matched_skills?.length || job.required_skills.length) > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {(job.matched_skills || []).slice(0, 4).map((s) => (
                      <span key={s} className="rounded bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                        {s}
                      </span>
                    ))}
                    {(job.missing_skills || []).slice(0, 3).map((s) => (
                      <span key={s} className="rounded bg-rose-50 px-2 py-0.5 text-xs text-rose-700">
                        Missing: {s}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void jobsApi.triage(job.id, { triage_status: 'saved' }).then(load)}
                    className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Bookmark className="h-3.5 w-3.5" /> Save
                  </button>
                  <button
                    type="button"
                    disabled={busy || job.application_status === 'Applied'}
                    onClick={() => void handleMarkAlreadyApplied(job)}
                    className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />{' '}
                    {job.application_status === 'Applied' ? 'Applied' : 'Already Applied'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void jobsApi.triage(job.id, { triage_status: 'rejected' }).then(load)}
                    className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 font-medium text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <XCircle className="h-3.5 w-3.5" /> Dismiss
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  {job.application_url && (
                    <a
                      href={job.application_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-indigo-600"
                    >
                      Apply Link <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                  <Link to={`/jobs/${job.id}`} className="font-semibold text-indigo-600 hover:underline">
                    Details →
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
