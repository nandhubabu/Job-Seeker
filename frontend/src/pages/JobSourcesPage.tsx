import { useEffect, useState } from 'react';
import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import { EmptyState, ErrorBanner, LoadingState, PageHeader, StatusBadge } from '../components/Badges';
import { extractErrorMessage, sourcesApi } from '../services/api';
import type { JobSourceDto } from '../types/api';

function buildConnectorConfig(
  connectorType: string,
  slug: string,
  companyName: string,
  portalKey = '',
  portalCountry = 'in'
): Record<string, unknown> {
  const config: Record<string, unknown> = { companyName: companyName || slug };
  if (connectorType === 'greenhouse') config.boardToken = slug;
  if (connectorType === 'lever') config.companySlug = slug;
  if (connectorType === 'ashby') config.boardName = slug;
  if (connectorType === 'workable') config.accountSlug = slug;
  if (connectorType === 'smartrecruiters') config.companyIdentifier = slug;
  if (connectorType === 'jsearch') {
    config.query = slug || 'fresher software developer';
    config.country = portalCountry || 'in';
    if (portalKey.trim()) config.apiKey = portalKey.trim();
  }
  if (connectorType === 'jooble') {
    config.query = slug || 'fresher software developer';
    config.location = portalCountry || 'India';
    if (portalKey.trim()) config.apiKey = portalKey.trim();
  }
  if (connectorType === 'adzuna') {
    config.country = portalCountry || 'in';
    if (slug.trim()) config.appId = slug.trim();
    if (portalKey.trim()) config.appKey = portalKey.trim();
  }
  return config;
}

interface WatchlistEntry {
  id: string;
  watchlist_key?: string;
  name: string;
  region: string;
  state_hub?: string;
  connector_type: string;
  careers_url: string;
  is_enabled: boolean;
  is_custom: boolean;
}

export function JobSourcesPage() {
  const [sources, setSources] = useState<JobSourceDto[]>([]);
  const [watchlist, setWatchlist] = useState<WatchlistEntry[]>([]);
  const [name, setName] = useState('');
  const [connectorType, setConnectorType] = useState('remotive');
  const [boardSlug, setBoardSlug] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [portalApiKey, setPortalApiKey] = useState('');
  const [portalCountry, setPortalCountry] = useState('in');
  const [schedule, setSchedule] = useState('manual');
  const [watchlistRegion, setWatchlistRegion] = useState('');
  const [wlName, setWlName] = useState('');
  const [wlRegion, setWlRegion] = useState('Small Startup');
  const [wlStateHub, setWlStateHub] = useState('');
  const [wlConnector, setWlConnector] = useState('greenhouse');
  const [wlSlug, setWlSlug] = useState('');
  const [wlCareersUrl, setWlCareersUrl] = useState('');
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
      const config = buildConnectorConfig(connectorType, boardSlug, companyName, portalApiKey, portalCountry);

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
      setPortalApiKey('');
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

  const handleScanWatchlist = async (maxYears: 1 | 2) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await sourcesApi.syncWatchlist(true, true, maxYears);
      setMessage(
        `Scanned ${res.companiesChecked} watchlist sources (0-${maxYears} yr): found ${res.newJobsCreated} new developer job(s) from ${res.totalFetched} listings.`
      );
      await load();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAddWatchlistCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const config = buildConnectorConfig(wlConnector, wlSlug, wlName);
      await sourcesApi.addWatchlist({
        name: wlName,
        region: wlRegion,
        state_hub: wlStateHub || undefined,
        connector_type: wlConnector,
        careers_url: wlCareersUrl || undefined,
        config,
      });
      setWlName('');
      setWlStateHub('');
      setWlSlug('');
      setWlCareersUrl('');
      setMessage('Added custom company to your watchlist.');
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
        subtitle="Configure official ATS & multi-portal APIs (JSearch for LinkedIn/Indeed/Glassdoor, Jooble, Adzuna, Remotive, Arbeitnow, Greenhouse, Lever, Ashby, Workable, SmartRecruiters)."
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleScanWatchlist(1)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} /> Scan Watchlist (Fresher 0–1 yr)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleScanWatchlist(2)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-white px-3.5 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} /> Scan Entry (0–2 yrs)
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
          placeholder="Source label (e.g., LinkedIn/Indeed IN)"
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
        />
        <select
          value={connectorType}
          onChange={(e) => setConnectorType(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
        >
          <option value="jsearch">JSearch (LinkedIn / Indeed / Glassdoor API)</option>
          <option value="jooble">Jooble Portal Aggregator API</option>
          <option value="adzuna">Adzuna Jobs API (Requires Key)</option>
          <option value="infopark">Infopark Kochi / Kerala (Free)</option>
          <option value="technopark">Technopark Trivandrum (Free)</option>
          <option value="cyberpark">UL CyberPark Kozhikode (Free)</option>
          <option value="smartrecruiters">SmartRecruiters Company API</option>
          <option value="workingnomads">Working Nomads Remote Dev (Free)</option>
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
        </select>
        <input
          value={boardSlug}
          onChange={(e) => setBoardSlug(e.target.value)}
          placeholder={
            ['jsearch', 'jooble'].includes(connectorType)
              ? 'Search query (e.g., fresher developer)'
              : ['remotive', 'remoteok', 'weworkremotely', 'workingnomads', 'arbeitnow', 'infopark', 'technopark', 'cyberpark', 'himalayas', 'jobicy'].includes(connectorType)
                ? 'Optional search / category'
                : connectorType === 'adzuna'
                  ? 'Adzuna App ID (optional if in .env)'
                  : 'Board token / slug / company ID'
          }
          required={!['jsearch', 'jooble', 'adzuna', 'remotive', 'remoteok', 'weworkremotely', 'workingnomads', 'arbeitnow', 'infopark', 'technopark', 'cyberpark', 'himalayas', 'jobicy'].includes(connectorType)}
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

        {['jsearch', 'jooble', 'adzuna'].includes(connectorType) && (
          <div className="grid gap-3 border-t border-slate-100 pt-3 sm:col-span-5 sm:grid-cols-2">
            <input
              type="password"
              autoComplete="new-password"
              value={portalApiKey}
              onChange={(e) => setPortalApiKey(e.target.value)}
              placeholder={
                connectorType === 'jsearch'
                  ? 'RapidAPI Key for JSearch (stored encrypted; optional if JSEARCH_API_KEY in .env)'
                  : connectorType === 'jooble'
                    ? 'Jooble API Key (stored encrypted; optional if JOOBLE_API_KEY in .env)'
                    : 'Adzuna App Key (stored encrypted; optional if ADZUNA_APP_KEY in .env)'
              }
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <input
              value={portalCountry}
              onChange={(e) => setPortalCountry(e.target.value)}
              placeholder={connectorType === 'jooble' ? 'Location (default: India)' : 'Country code (default: in)'}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
        )}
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
                  {Boolean(s.config?.hasApiKey || s.config?.hasAppKey) && (
                    <span className="rounded bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                      Encrypted API Key Saved
                    </span>
                  )}
                  <StatusBadge status={s.last_status} />
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  Schedule: {s.schedule_interval} • In DB: {s.linked_jobs_count ?? s.jobs_discovered_count} • New discovered:{' '}
                  {s.jobs_discovered_count}
                  {typeof s.last_sync_fetched === 'number' && s.last_sync_fetched > 0
                    ? ` • Last fetch: ${s.last_sync_fetched} (${s.last_sync_duplicates ?? 0} already indexed)`
                    : ''}{' '}
                  • Last synced: {s.last_synced_at ? new Date(s.last_synced_at).toLocaleString() : 'Never'}
                </div>
                {s.last_status === 'success' &&
                  (s.linked_jobs_count ?? s.jobs_discovered_count) === 0 &&
                  (s.last_sync_fetched ?? 0) > 0 && (
                    <div className="mt-1 text-xs text-amber-700">
                      {(s.last_sync_duplicates ?? 0) >= (s.last_sync_fetched ?? 0)
                        ? `All ${s.last_sync_fetched} fetched jobs were already indexed under another matching source.`
                        : `Fetched ${s.last_sync_fetched} raw postings, but 0 matched your active Fresher (0–1 yr), Dev-only, or India/Global-Remote filters (try Scan Entry 0–2 yrs).`}
                    </div>
                  )}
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

          <form onSubmit={handleAddWatchlistCompany} className="mb-4 grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-6">
            <input
              required
              value={wlName}
              onChange={(e) => setWlName(e.target.value)}
              placeholder="Company Name"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <select
              value={wlRegion}
              onChange={(e) => setWlRegion(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="Small Startup">Small Startup</option>
              <option value="India Startup">India Startup</option>
              <option value="India Tech Parks">India Tech Parks</option>
              <option value="Kerala IT Park">Kerala IT Park</option>
              <option value="Global Remote">Global Remote</option>
            </select>
            <input
              value={wlStateHub}
              onChange={(e) => setWlStateHub(e.target.value)}
              placeholder="State / Tech Park (optional)"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <select
              value={wlConnector}
              onChange={(e) => setWlConnector(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="greenhouse">greenhouse</option>
              <option value="lever">lever</option>
              <option value="ashby">ashby</option>
              <option value="workable">workable</option>
              <option value="smartrecruiters">smartrecruiters</option>
            </select>
            <input
              required
              value={wlSlug}
              onChange={(e) => setWlSlug(e.target.value)}
              placeholder="Board Token / Slug"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" /> Add to Watchlist
            </button>
          </form>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {watchlist
              .filter((w) => !watchlistRegion || w.region === watchlistRegion)
              .map((w) => (
                <div
                  key={w.id}
                  className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                    w.is_enabled ? 'border-slate-200 bg-slate-50' : 'border-slate-200 bg-slate-100 opacity-60'
                  }`}
                >
                  <div className="min-w-0">
                    {w.careers_url ? (
                      <a
                        href={w.careers_url}
                        target="_blank"
                        rel="noreferrer"
                        className="block truncate font-semibold text-slate-900 hover:text-indigo-600 hover:underline"
                      >
                        {w.name}
                      </a>
                    ) : (
                      <div className="truncate font-semibold text-slate-900">{w.name}</div>
                    )}
                    <div className="text-[11px] text-slate-500">
                      {w.connector_type}{w.state_hub ? ` • ${w.state_hub}` : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700">
                      {w.region}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void sourcesApi.toggleWatchlist(w.id, !w.is_enabled).then(load)}
                      className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                    >
                      {w.is_enabled ? 'On' : 'Off'}
                    </button>
                    {w.is_custom && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void sourcesApi.deleteWatchlist(w.id).then(load)}
                        className="text-slate-400 hover:text-rose-600"
                        title="Remove custom watchlist company"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
