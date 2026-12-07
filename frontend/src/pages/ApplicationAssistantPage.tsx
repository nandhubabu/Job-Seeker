import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Download, FileCheck, Sparkles } from 'lucide-react';
import { EmptyState, ErrorBanner, LoadingState, PageHeader } from '../components/Badges';
import { applicationsApi, documentsApi, extractErrorMessage, jobsApi } from '../services/api';
import type { ApplicationDto, GeneratedDocumentDto, JobDto } from '../types/api';

export function ApplicationAssistantPage() {
  const [searchParams] = useSearchParams();
  const [jobs, setJobs] = useState<JobDto[]>([]);
  const [selectedJobId, setSelectedJobId] = useState(searchParams.get('jobId') || '');
  const [application, setApplication] = useState<ApplicationDto | null>(null);
  const [docs, setDocs] = useState<GeneratedDocumentDto[]>([]);
  const [activeDoc, setActiveDoc] = useState<GeneratedDocumentDto | null>(null);
  const [customQuestions, setCustomQuestions] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadJobsAndDocs = async (jobIdToLoad: string) => {
    setLoading(true);
    try {
      const [jobsRes, appsList] = await Promise.all([jobsApi.list({ limit: 100 }), applicationsApi.list()]);
      setJobs(jobsRes.items);
      const targetJob = jobIdToLoad || jobsRes.items[0]?.id || '';
      setSelectedJobId(targetJob);

      if (targetJob) {
        const [jobDocs] = await Promise.all([documentsApi.list(targetJob)]);
        setDocs(jobDocs);
        setActiveDoc(jobDocs[0] || null);
        const existingApp = appsList.find((a) => a.job_id === targetJob) || null;
        setApplication(existingApp);
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadJobsAndDocs(selectedJobId);
  }, []);

  const handleSelectJob = async (jobId: string) => {
    setSelectedJobId(jobId);
    const [jobDocs, appsList] = await Promise.all([documentsApi.list(jobId), applicationsApi.list()]);
    setDocs(jobDocs);
    setActiveDoc(jobDocs[0] || null);
    setApplication(appsList.find((a) => a.job_id === jobId) || null);
  };

  const handlePreparePackage = async () => {
    if (!selectedJobId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      let app = application;
      if (!app) {
        app = await applicationsApi.create({ job_id: selectedJobId, status: 'Saved' });
      }
      const qList = customQuestions
        .split('\n')
        .map((q) => q.trim())
        .filter(Boolean);
      const res = await applicationsApi.prepare(app.id, qList);
      setApplication(res.application);
      setMessage('Prepared tailored resume, cover letter, and screening answers strictly from your verified profile.');
      await handleSelectJob(selectedJobId);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDoc = async () => {
    if (!activeDoc) return;
    setBusy(true);
    try {
      const updated = await documentsApi.update(activeDoc.id, { content: activeDoc.content, is_approved: true });
      setActiveDoc(updated);
      setMessage(`Saved and approved '${updated.title}'.`);
      await handleSelectJob(selectedJobId);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState label="Loading Application Assistant..." />;

  if (jobs.length === 0) {
    return (
      <div>
        <PageHeader title="Application Assistant" subtitle="Prepare tailored resumes, cover letters, and answers." />
        <EmptyState title="No jobs discovered yet" description="Add or discover jobs first to generate tailored application packages." />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Application Assistant"
        subtitle="Generate truthful, role-specific resumes, cover letters, and application Q&A versions."
      />

      <ErrorBanner message={error} />
      {message && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      )}

      <div className="mb-6 rounded-xl border border-slate-200 bg-white p-5">
        <div className="grid gap-4 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Target Vacancy</label>
            <select
              value={selectedJobId}
              onChange={(e) => void handleSelectJob(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.company_name} — {j.title} ({j.match_score ?? 'N/A'}%)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Extra Screening Questions (one per line)</label>
            <textarea
              rows={2}
              value={customQuestions}
              onChange={(e) => setCustomQuestions(e.target.value)}
              placeholder="Why do you want to join this team?"
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div className="flex items-end">
            <button
              type="button"
              disabled={busy}
              onClick={handlePreparePackage}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              {busy ? 'Generating...' : 'Generate Complete Application Package'}
            </button>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-3 text-sm font-semibold text-slate-900">Document Versions ({docs.length})</h3>
            {docs.length === 0 ? (
              <p className="text-xs text-slate-500">No tailored documents generated for this vacancy yet.</p>
            ) : (
              <div className="space-y-2">
                {docs.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setActiveDoc(d)}
                    className={`w-full rounded-lg border p-3 text-left text-xs ${
                      activeDoc?.id === d.id ? 'border-indigo-500 bg-indigo-50/50' : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-semibold text-slate-900">{d.title}</div>
                    <div className="mt-1 flex items-center justify-between text-slate-500">
                      <span>{d.doc_type} • v{d.version}</span>
                      {d.is_approved && <span className="text-emerald-600 font-medium">Approved</span>}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {application && application.prepared_answers.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-3 text-sm font-semibold text-slate-900">Application Q&A</h3>
              <div className="space-y-3">
                {application.prepared_answers.map((qa, idx) => (
                  <div key={idx} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                    <div className="font-semibold text-slate-900">{qa.question}</div>
                    <p className="mt-1 text-slate-700">{qa.answer}</p>
                    {qa.needsUserConfirmation && (
                      <div className="mt-1.5 inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                        <AlertTriangle className="h-3 w-3" /> {qa.confirmationReason || 'Needs personal confirmation'}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-2">
          {activeDoc ? (
            <div>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">{activeDoc.title}</h2>
                  <p className="text-xs text-slate-500">Model: {activeDoc.model_used}</p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void documentsApi.downloadDocx(activeDoc.id, `${activeDoc.doc_type}_v${activeDoc.version}.docx`)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" /> Download DOCX
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSaveDoc}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <FileCheck className="h-3.5 w-3.5" /> Save & Approve Version
                  </button>
                </div>
              </div>
              <textarea
                rows={18}
                value={activeDoc.content}
                onChange={(e) => setActiveDoc({ ...activeDoc, content: e.target.value })}
                className="w-full rounded-lg border border-slate-300 p-3 font-mono text-xs leading-relaxed text-slate-800"
              />
              <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Original uploaded resumes remain untouched; all tailored drafts are versioned separately.
              </div>
            </div>
          ) : (
            <EmptyState
              title="No document selected"
              description="Click 'Generate Complete Application Package' to draft a tailored resume and cover letter."
            />
          )}
        </div>
      </div>
    </div>
  );
}
