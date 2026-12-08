import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Download, FileCheck, FileText, Sparkles, Upload } from 'lucide-react';
import { EmptyState, ErrorBanner, LoadingState, PageHeader } from '../components/Badges';
import { applicationsApi, documentsApi, extractErrorMessage, jobsApi, resumeApi } from '../services/api';
import type { ApplicationDto, GeneratedDocumentDto, JobDto, ResumeDto } from '../types/api';

export function ApplicationAssistantPage() {
  const [searchParams] = useSearchParams();
  const [jobs, setJobs] = useState<JobDto[]>([]);
  const [resumes, setResumes] = useState<ResumeDto[]>([]);
  const [selectedResumeId, setSelectedResumeId] = useState('');
  const [selectedJobId, setSelectedJobId] = useState(searchParams.get('jobId') || '');
  const [application, setApplication] = useState<ApplicationDto | null>(null);
  const [docs, setDocs] = useState<GeneratedDocumentDto[]>([]);
  const [activeDoc, setActiveDoc] = useState<GeneratedDocumentDto | null>(null);
  const [customQuestions, setCustomQuestions] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pickDefaultResumeId = (resumeList: ResumeDto[], app: ApplicationDto | null): string => {
    if (app?.resume_version_id && resumeList.some((r) => r.id === app.resume_version_id)) {
      return app.resume_version_id;
    }
    return resumeList.find((r) => r.is_primary)?.id || resumeList[0]?.id || '';
  };

  const loadJobsAndDocs = async (jobIdToLoad: string) => {
    setLoading(true);
    try {
      const [jobsRes, appsList, resumeList] = await Promise.all([
        jobsApi.list({ limit: 100 }),
        applicationsApi.list(),
        resumeApi.list(),
      ]);
      setJobs(jobsRes.items);
      setResumes(resumeList);
      const targetJob = jobIdToLoad || jobsRes.items[0]?.id || '';
      setSelectedJobId(targetJob);

      if (targetJob) {
        const jobDocs = await documentsApi.list(targetJob);
        setDocs(jobDocs);
        setActiveDoc(jobDocs[0] || null);
        const existingApp = appsList.find((a) => a.job_id === targetJob) || null;
        setApplication(existingApp);
        setSelectedResumeId(pickDefaultResumeId(resumeList, existingApp));
      } else {
        setSelectedResumeId(pickDefaultResumeId(resumeList, null));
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
    const [jobDocs, appsList, resumeList] = await Promise.all([
      documentsApi.list(jobId),
      applicationsApi.list(),
      resumeApi.list(),
    ]);
    setResumes(resumeList);
    setDocs(jobDocs);
    setActiveDoc(jobDocs[0] || null);
    const existingApp = appsList.find((a) => a.job_id === jobId) || null;
    setApplication(existingApp);
    setSelectedResumeId(pickDefaultResumeId(resumeList, existingApp));
  };

  const handleSelectResume = async (resumeId: string) => {
    setSelectedResumeId(resumeId);
    if (!application) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await applicationsApi.update(application.id, { resume_version_id: resumeId || null });
      setApplication(updated);
      setMessage('Updated uploaded resume selected for this application.');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUploadUpdatedResume = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const uploaded = await resumeApi.upload(file, undefined, true);
      const updatedResumes = await resumeApi.list();
      setResumes(updatedResumes);
      setSelectedResumeId(uploaded.id);
      if (application) {
        const updatedApp = await applicationsApi.update(application.id, { resume_version_id: uploaded.id });
        setApplication(updatedApp);
      }
      setMessage(
        `Uploaded updated resume '${uploaded.original_filename}' and set as primary. You can also review extracted fields in Resume Manager.`
      );
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
      e.target.value = '';
    }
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
      const res = await applicationsApi.prepare(app.id, qList, selectedResumeId || undefined);
      setApplication(res.application);
      setMessage(
        res.uploadedResume
          ? `Prepared cover letter and screening answers using your uploaded resume '${res.uploadedResume.original_filename}'.`
          : 'Prepared cover letter and screening answers from your verified profile.'
      );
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

  const selectedResumeObj = resumes.find((r) => r.id === selectedResumeId) || null;

  if (loading) return <LoadingState label="Loading Application Assistant..." />;

  if (jobs.length === 0) {
    return (
      <div>
        <PageHeader
          title="Application Assistant"
          subtitle="Attach your uploaded resume, draft cover letters, and prepare screening answers."
        />
        <EmptyState
          title="No jobs discovered yet"
          description="Add or discover jobs first to prepare application cover letters and screening answers."
        />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Application Assistant"
        subtitle="Use your uploaded resume, draft grounded cover letters, and prepare screening Q&A."
      />

      <ErrorBanner message={error} />
      {message && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      )}

      <div className="mb-6 space-y-4 rounded-xl border border-slate-200 bg-white p-5">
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
              {busy ? 'Preparing...' : 'Generate Cover Letter & Screening Answers'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <FileText className="h-4 w-4 text-indigo-600" />
              Uploaded Resume to Attach:
            </div>
            {resumes.length > 0 ? (
              <select
                value={selectedResumeId}
                disabled={busy}
                onChange={(e) => void handleSelectResume(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
              >
                {resumes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.original_filename} ({r.version_label}){r.is_primary ? ' [Primary]' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xs font-medium text-amber-700">
                No resume uploaded yet. Upload your PDF, DOCX, or TXT resume to attach.
              </span>
            )}
            {selectedResumeObj && (
              <button
                type="button"
                onClick={() => void resumeApi.download(selectedResumeObj.id, selectedResumeObj.original_filename)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> View/Download
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100">
              <Upload className="h-3.5 w-3.5" />
              Upload Updated Resume
              <input
                type="file"
                accept=".pdf,.docx,.txt"
                onChange={handleUploadUpdatedResume}
                className="hidden"
                disabled={busy}
              />
            </label>
            <Link to="/resumes" className="text-xs font-medium text-slate-600 hover:text-indigo-600 hover:underline">
              Manage Resumes
            </Link>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-3 text-sm font-semibold text-slate-900">Cover Letter Versions ({docs.length})</h3>
            {docs.length === 0 ? (
              <p className="text-xs text-slate-500">No cover letters drafted for this vacancy yet.</p>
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
                      <span>Cover Letter • v{d.version}</span>
                      {d.is_approved && <span className="font-medium text-emerald-600">Approved</span>}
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
                    onClick={() => void documentsApi.downloadDocx(activeDoc.id, `cover_letter_v${activeDoc.version}.docx`)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" /> Download Cover Letter
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSaveDoc}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <FileCheck className="h-3.5 w-3.5" /> Save & Approve Cover Letter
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
                Applications use your original uploaded resume file directly; no separate DOCX resume is generated.
              </div>
            </div>
          ) : (
            <EmptyState
              title="No cover letter selected"
              description="Click 'Generate Cover Letter & Screening Answers' to draft a cover letter grounded in your verified profile."
            />
          )}
        </div>
      </div>
    </div>
  );
}
