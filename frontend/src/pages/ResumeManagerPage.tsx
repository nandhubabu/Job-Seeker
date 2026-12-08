import { useEffect, useState } from 'react';
import { CheckCircle2, Download, FileText, RefreshCw, Star, Trash2, Upload } from 'lucide-react';
import { EmptyState, ErrorBanner, LoadingState, PageHeader } from '../components/Badges';
import { extractErrorMessage, resumeApi } from '../services/api';
import type { ParsedResumeData, ResumeDto } from '../types/api';

export function ResumeManagerPage() {
  const [resumes, setResumes] = useState<ResumeDto[]>([]);
  const [selected, setSelected] = useState<ResumeDto | null>(null);
  const [editableJson, setEditableJson] = useState<ParsedResumeData | null>(null);
  const [versionLabel, setVersionLabel] = useState('');
  const [setPrimaryOnUpload, setSetPrimaryOnUpload] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async (selectId?: string) => {
    setLoading(true);
    try {
      const items = await resumeApi.list();
      setResumes(items);
      const target = (selectId ? items.find((r) => r.id === selectId) : items[0]) || null;
      if (target) {
        const full = await resumeApi.get(target.id);
        setSelected(full);
        setEditableJson(full.extracted_json);
      } else {
        setSelected(null);
        setEditableJson(null);
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const uploaded = await resumeApi.upload(file, versionLabel || undefined, setPrimaryOnUpload);
      setVersionLabel('');
      setMessage(`Uploaded and analyzed '${uploaded.original_filename}'. Review extracted data below before approving.`);
      await load(uploaded.id);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleReplaceSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selected) return;
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const updated = await resumeApi.replace(selected.id, file, versionLabel || undefined);
      setVersionLabel('');
      setMessage(
        `Updated resume file to '${updated.original_filename}'. Review the refreshed extraction and click Approve & Sync to Profile.`
      );
      await load(updated.id);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleSetPrimary = async (id: string) => {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const updated = await resumeApi.setPrimary(id);
      setMessage(`'${updated.original_filename}' is now your primary resume for job applications.`);
      await load(updated.id);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = async () => {
    if (!selected || !editableJson) return;
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const updated = await resumeApi.approveProfile(selected.id, editableJson, true, true);
      setSelected(updated);
      setMessage('Resume approved and synced to your verified Candidate Profile!');
      await load(updated.id);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReanalyze = async () => {
    if (!selected) return;
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const updated = await resumeApi.analyze(selected.id);
      setSelected(updated);
      setEditableJson(updated.extracted_json);
      setMessage('Re-analyzed resume with current parser / AI model.');
      await load(updated.id);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    try {
      await resumeApi.delete(id);
      setMessage('Resume deleted.');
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
        title="Resume Manager"
        subtitle="Upload PDF, DOCX, or TXT resumes, inspect evidence & confidence, correct fields, and approve into your profile."
      />

      <ErrorBanner message={error} />
      {message && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      )}

      <div className="mb-6 rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <input
            type="text"
            value={versionLabel}
            onChange={(e) => setVersionLabel(e.target.value)}
            placeholder="Version label (e.g., v2-updated)"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:w-60"
          />
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
            <Upload className="h-4 w-4" />
            <span>{busy ? 'Processing...' : 'Upload New Resume (PDF, DOCX, TXT)'}</span>
            <input type="file" accept=".pdf,.docx,.txt" onChange={handleUpload} className="hidden" disabled={busy} />
          </label>
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 sm:ml-2">
            <input
              type="checkbox"
              checked={setPrimaryOnUpload}
              onChange={(e) => setSetPrimaryOnUpload(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600"
            />
            Set new upload as primary resume
          </label>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Your uploaded PDF, DOCX, or TXT file is attached directly to job applications and HR emails. Upload a new version or replace an existing one whenever your resume changes.
        </p>
      </div>

      {loading ? (
        <LoadingState label="Loading resumes..." />
      ) : resumes.length === 0 ? (
        <EmptyState
          title="No resumes uploaded yet"
          description="Upload your PDF, DOCX, or TXT resume above to extract skills, projects, and education with evidence."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-3">
            {resumes.map((r) => (
              <div
                key={r.id}
                onClick={() => void load(r.id)}
                className={`cursor-pointer rounded-xl border p-4 transition ${
                  selected?.id === r.id ? 'border-indigo-500 bg-indigo-50/40' : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-indigo-600" />
                    <span className="text-sm font-semibold text-slate-900">{r.original_filename}</span>
                  </div>
                  <button
                    type="button"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      void handleDelete(r.id);
                    }}
                    className="text-slate-400 hover:text-rose-600"
                    title="Delete resume"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-2 text-xs">
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">{r.version_label}</span>
                  {r.is_approved && (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 font-medium text-emerald-700">
                      <CheckCircle2 className="h-3 w-3" /> Approved
                    </span>
                  )}
                  {r.is_primary && <span className="rounded bg-indigo-100 px-2 py-0.5 font-medium text-indigo-700">Primary</span>}
                </div>
              </div>
            ))}
          </div>

          {selected && editableJson && (
            <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">{selected.original_filename}</h2>
                  <p className="text-xs text-slate-500">
                    Completeness: {selected.analysis_meta.completeness_score ?? 0}% • Model:{' '}
                    {selected.analysis_meta.model_provider}:{selected.analysis_meta.model_name}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100">
                    <Upload className="h-3.5 w-3.5" />
                    Upload Updated File
                    <input
                      type="file"
                      accept=".pdf,.docx,.txt"
                      onChange={handleReplaceSelected}
                      className="hidden"
                      disabled={busy}
                    />
                  </label>
                  {!selected.is_primary && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSetPrimary(selected.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Star className="h-3.5 w-3.5 text-amber-500" />
                      Set as Primary
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void resumeApi.download(selected.id, selected.original_filename)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleReanalyze}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                    Re-analyze
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleApprove}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Approve & Sync to Profile
                  </button>
                </div>
              </div>

              {(selected.analysis_meta.missing_or_ambiguous?.length ?? 0) > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <div className="font-semibold">Missing or ambiguous information detected:</div>
                  <ul className="mt-1 list-disc pl-4">
                    {selected.analysis_meta.missing_or_ambiguous?.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">Full Name</label>
                  <input
                    value={editableJson.candidate.name}
                    onChange={(e) =>
                      setEditableJson({ ...editableJson, candidate: { ...editableJson.candidate, name: e.target.value } })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">Email</label>
                  <input
                    value={editableJson.candidate.email}
                    onChange={(e) =>
                      setEditableJson({ ...editableJson, candidate: { ...editableJson.candidate, email: e.target.value } })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">Location</label>
                  <input
                    value={editableJson.candidate.location}
                    onChange={(e) =>
                      setEditableJson({ ...editableJson, candidate: { ...editableJson.candidate, location: e.target.value } })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">Total Experience (Years)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={editableJson.total_experience_years}
                    onChange={(e) =>
                      setEditableJson({ ...editableJson, total_experience_years: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <h3 className="mb-2 text-sm font-semibold text-slate-800">Extracted Technical Skills & Evidence</h3>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(editableJson.skills)
                    .filter(([cat]) => cat !== 'nontechnical')
                    .flatMap(([cat, list]) =>
                      list.map((sk) => (
                        <span key={`${cat}-${sk}`} className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                          {sk} <span className="text-indigo-400">({cat})</span>
                        </span>
                      ))
                    )}
                </div>
              </div>

              <div>
                <h3 className="mb-2 text-sm font-semibold text-slate-800">Extracted Projects ({editableJson.projects.length})</h3>
                <div className="space-y-2">
                  {editableJson.projects.map((p, idx) => (
                    <div key={idx} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                      <div className="font-semibold text-slate-900">{p.name}</div>
                      <div className="mt-0.5 text-slate-600">{p.description}</div>
                      {p.technologies.length > 0 && (
                        <div className="mt-1 text-indigo-700">Tech: {p.technologies.join(', ')}</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
