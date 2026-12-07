import { useState } from 'react';
import { Download, FileSpreadsheet, Save } from 'lucide-react';
import { ErrorBanner, PageHeader } from '../components/Badges';
import { exportsApi, extractErrorMessage } from '../services/api';

const WORKSHEETS = [
  ['Dashboard', 'Live Excel formulas (COUNTA, COUNTIF, COUNTIFS, AVERAGE) for KPIs, status, and source breakdown.'],
  ['Job Tracker', '28-column Excel Table with auto-filters, freeze panes, conditional match colors, dropdowns, and apply hyperlinks.'],
  ['Application Log', '17-column application lifecycle log tracking submission, assessment, interview, and follow-up dates.'],
  ['Candidate Profile', 'Verified personal info, skills, projects, education, experience, and target-role preferences.'],
  ['Sources', 'Connector sync counts and status (never exports API keys or secrets).'],
  ['Match Analysis', 'Per-factor score breakdown (40/25/15/10/5/5), missing skills, evidence, and AI explanation.'],
  ['Scoring Guide', 'Explains matching weights, match categories, eligibility rules, and skill classifications.'],
  ['Start Here', 'Workbook usage instructions and column definitions.'],
];

export function ExcelManagerPage() {
  const [minScore, setMinScore] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>, successMsg: string) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await fn();
      setMessage(successMsg);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Excel & CSV Manager"
        subtitle="Generate, download, and snapshot an 8-worksheet Excel tracker backed by your live database."
      />

      <ErrorBanner message={error} />
      {message && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      )}

      <div className="mb-6 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void run(
              () =>
                exportsApi.downloadJobsXlsx({
                  search: search || undefined,
                  min_score: minScore ? Number(minScore) : undefined,
                }),
              'Downloaded full 8-sheet Excel workbook.'
            )
          }
          className="flex flex-col items-start gap-2 rounded-xl border border-slate-200 bg-white p-5 text-left hover:border-indigo-400"
        >
          <FileSpreadsheet className="h-6 w-6 text-emerald-600" />
          <div className="text-sm font-semibold text-slate-900">Full 8-Sheet Tracker (.xlsx)</div>
          <div className="text-xs text-slate-500">All discovered jobs, matches, applications, formulas & formatting</div>
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void run(() => exportsApi.downloadJobsXlsx({ shortlisted: true }), 'Downloaded shortlisted jobs workbook.')
          }
          className="flex flex-col items-start gap-2 rounded-xl border border-slate-200 bg-white p-5 text-left hover:border-indigo-400"
        >
          <Download className="h-6 w-6 text-indigo-600" />
          <div className="text-sm font-semibold text-slate-900">Shortlisted Only (.xlsx)</div>
          <div className="text-xs text-slate-500">Saved, shortlisted, and active pipeline vacancies</div>
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => exportsApi.downloadApplicationsXlsx(), 'Downloaded application log workbook.')}
          className="flex flex-col items-start gap-2 rounded-xl border border-slate-200 bg-white p-5 text-left hover:border-indigo-400"
        >
          <Download className="h-6 w-6 text-blue-600" />
          <div className="text-sm font-semibold text-slate-900">Application History (.xlsx)</div>
          <div className="text-xs text-slate-500">Submitted applications, dates, and interview notes</div>
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => exportsApi.downloadJobsCsv(false), 'Downloaded jobs CSV export.')}
          className="flex flex-col items-start gap-2 rounded-xl border border-slate-200 bg-white p-5 text-left hover:border-indigo-400"
        >
          <Download className="h-6 w-6 text-slate-700" />
          <div className="text-sm font-semibold text-slate-900">CSV Export (.csv)</div>
          <div className="text-xs text-slate-500">Portable UTF-8 CSV of all tracked vacancies</div>
        </button>
      </div>

      <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Filtered Export Options</span>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Keyword / title filter..."
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
        />
        <input
          type="number"
          value={minScore}
          onChange={(e) => setMinScore(e.target.value)}
          placeholder="Min match score (e.g. 70)"
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
        />
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const res = await exportsApi.saveSnapshot();
              setMessage(`Saved server snapshot: exports/${res.filename}`);
            }, 'Saved snapshot to exports/ directory.')
          }
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
        >
          <Save className="h-3.5 w-3.5" /> Save Snapshot on Server
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="mb-4 text-base font-semibold text-slate-900">Workbook Worksheet Architecture (8 Sheets)</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {WORKSHEETS.map(([name, desc], idx) => (
            <div key={name} className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs">
              <div className="font-semibold text-slate-900">
                Sheet {idx + 1}: {name}
              </div>
              <div className="mt-1 text-slate-600">{desc}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
