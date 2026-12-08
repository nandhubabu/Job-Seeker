import { useEffect, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { EmptyState, ErrorBanner, LoadingState, PageHeader, StatusBadge } from '../components/Badges';
import { extractErrorMessage, sourcesApi } from '../services/api';
import type { JobSourceDto } from '../types/api';

export function JobSourcesPage() {
  const [sources, setSources] = useState<JobSourceDto[]>([]);
  const [watchlist, setWatchlist] = useState<
    Array<{ id: string; name: string; region: string; state_hub?: string; connector_type: string; careers_url: string }>
  >([]);
  const [name, setName] = useState('');
  const [connectorType, setConnectorType] = useState('remotive');
  const [boardSlug, setBoardSlug] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [schedule, setSchedule] = useState('manual');
  const [watchlistRegion, setWatchlistRegion] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [items, wl] = await Promise.all([sourcesApi.list(), sourcesApi.watchlist()]);
      setSources(items);
      setWatchlist(wl);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const config: Record<string, unknown> = { companyName: companyName || boardSlug };
      if (connectorType === 'greenhouse') config.boardToken = boardSlug;
      if (connectorType === 'lever') config.companySlug = boardSlug;
      if (connectorType === 'ashby') config.boardName = boardSlug;
      if (connectorType === 'workable') config.accountSlug = boardSlug;
      if (connectorType === 'smartrecruiters') config.companyIdentifier = boardSlug;

      await sourcesApi.create({
        name,
        connector_type: connectorType,
        schedule_interval: schedule,
        config,
        is_enabled: true,
      });
      setName('');
      setBoardSlug('');
      setCompanyName('');
      setMessage('Job source connector added.');
      await load();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSync = async (sourceId: string) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await sourcesApi.sync(sourceId);
      setMessage(`Sync complete: ${res.sync.fetched} fetched, ${res.sync.created} new, ${res.sync.duplicates} duplicates skipped.`);
      await load();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSeedDefaults = async () => {
    setBusy(true);
    setError(null);
    try {
      await sourcesApi.seedDefaults();
      setMessage('Loaded recommended public job sources (Remotive, Arbeitnow, Cloudflare Greenhouse, Linear Ashby).');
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
        title="Job Sources & Connectors"
        subtitle="Configure official ATS job board APIs (Remotive, Arbeitnow, Greenhouse, Lever, Ashby, Adzuna) and sync schedules."
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  const res = await sourcesApi.syncWatchlist(true, true);
                  setMessage(
                    `Scanned ${res.companiesChecked} watchlist companies: found ${res.newJobsCreated} new entry-level developer job(s).`
                  );
                  await load();
                } catch (err) {
                  setError(extractErrorMessage(err));
                } finally {
                  setBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} /> Scan Watchlist for Entry Dev Jobs
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSeedDefaults}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-4 w-4" /> Load Public Sources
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

      <form onSubmit={handleCreate} className="mb-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-5">
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Source label (e.g., Stripe GH)"
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
        />
        <select
          value={connectorType}
          onChange={(e) => setConnectorType(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
        >
          <option value="infopark">Infopark Kochi / Kerala (Free)</option>
          <option value="technopark">Technopark Trivandrum (Free)</option>
          <option value="cyberpark">UL CyberPark Kozhikode (Free)</option>
          <option value="smartrecruiters">SmartRecruiters Company API</option>
          <option value="weworkremotely">We Work Remotely RSS (Free)</option>
          <option value="remoteok">RemoteOK Startup &amp; Tech API (Free)</option>
          <option value="himalayas">Himalayas Global Remote API (Free)</option>
          <option value="jobicy">Jobicy Global Remote Dev API (Free)</option>
          <option value="remotive">Remotive Remote Jobs API (Free)</option>
          <option value="arbeitnow">Arbeitnow Public Board API (Free)</option>
          <option value="greenhouse">Greenhouse Board API</option>
          <option value="lever">Lever Postings API</option>
          <option value="ashby">Ashby Board API</option>
          <option value="workable">Workable Board API</option>
          <option value="adzuna">Adzuna Jobs API (Requires Key)</option>
        </select>
        <input
          value={boardSlug}
          onChange={(e) => setBoardSlug(e.target.value)}
          placeholder={
            ['remotive', 'remoteok', 'weworkremotely', 'arbeitnow', 'infopark', 'technopark', 'cyberpark', 'himalayas', 'jobicy'].includes(connectorType)
              ? 'Optional search / category'
              : connectorType === 'adzuna'
                ? 'Country (e.g., in)'
                : 'Board token / slug / company ID'
          }
          required={!['adzuna', 'remotive', 'remoteok', 'weworkremotely', 'arbeitnow', 'infopark', 'technopark', 'cyberpark', 'himalayas', 'jobicy'].includes(connectorType)}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
        />
        <select value={schedule} onChange={(e) => setSchedule(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm">
          <option value="manual">Manual</option>
          <option value="6h">Every 6 hours</option>
          <option value="12h">Every 12 hours</option>
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
        </select>
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" /> Add Source
        </button>
      </form>

      {loading ? (
        <LoadingState label="Loading connectors..." />
      ) : sources.length === 0 ? (
        <EmptyState
          title="No job sources configured"
          description="Add a Greenhouse, Lever, Ashby, or Adzuna source above to start discovering live vacancies."
        />
      ) : (
        <div className="space-y-3">
          {sources.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-base font-semibold text-slate-900">{s.name}</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{s.connector_type}</span>
                  <StatusBadge status={s.last_status} />
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  Schedule: {s.schedule_interval} • Discovered: {s.jobs_discovered_count} • Last synced:{' '}
                  {s.last_synced_at ? new Date(s.last_synced_at).toLocaleString() : 'Never'}
                </div>
                {s.last_error && <div className="mt-1 text-xs text-rose-600">Error: {s.last_error}</div>}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void sourcesApi.update(s.id, { is_enabled: !s.is_enabled }).then(load)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {s.is_enabled ? 'Disable' : 'Enable'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSync(s.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} /> Sync Now
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {watchlist.length > 0 && (
        <div className="mt-8 rounded-xl border border-slate-200 bg-white p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Internal Startup &amp; Company Watchlist ({watchlist.length} Verified Sources)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Scanned periodically by the background scheduler and <code>npm run sync:companies</code> for new entry-level developer openings.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {['', 'India Tech Parks', 'Kerala IT Park', 'Small Startup', 'India Startup', 'Global Remote'].map((reg) => (
                <button
                  key={reg || 'all'}
                  type="button"
                  onClick={() => setWatchlistRegion(reg)}
                  className={`rounded-full px-3 py-1 font-medium ${
                    watchlistRegion === reg
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {reg || `All (${watchlist.length})`}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {watchlist
              .filter((w) => !watchlistRegion || w.region === watchlistRegion)
              .map((w) => (
                <a
                  key={w.id}
                  href={w.careers_url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs hover:border-indigo-300"
                >
                  <div>
                    <div className="font-semibold text-slate-900">{w.name}</div>
                    <div className="text-[11px] text-slate-500">
                      {w.connector_type}{w.state_hub ? ` • ${w.state_hub}` : ''}
                    </div>
                  </div>
                  <span className="shrink-0 rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                    {w.region}
                  </span>
                </a>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
