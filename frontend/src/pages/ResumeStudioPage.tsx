import { useEffect, useState } from 'react';
import { CheckCircle2, Download, LayoutTemplate, Plus, Printer, Save, Trash2, UploadCloud } from 'lucide-react';
import { EmptyState, ErrorBanner, LoadingState, PageHeader } from '../components/Badges';
import { extractErrorMessage, jobsApi, resumeStudioApi } from '../services/api';
import type { JobDto, ResumeStudioDraftDto, ResumeTemplateId, ResumeTemplateMeta } from '../types/api';

export function ResumeStudioPage() {
  const [templates, setTemplates] = useState<ResumeTemplateMeta[]>([]);
  const [drafts, setDrafts] = useState<ResumeStudioDraftDto[]>([]);
  const [jobs, setJobs] = useState<JobDto[]>([]);
  const [active, setActive] = useState<ResumeStudioDraftDto | null>(null);
  const [newTemplateId, setNewTemplateId] = useState<ResumeTemplateId>('fresher-projects');
  const [newTargetJobId, setNewTargetJobId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async (selectId?: string) => {
    setLoading(true);
    try {
      const [tpls, list, jobRes] = await Promise.all([
        resumeStudioApi.templates(),
        resumeStudioApi.listDrafts(),
        jobsApi.list({ limit: 50 }),
      ]);
      setTemplates(tpls);
      setDrafts(list);
      setJobs(jobRes.items);
      const target = (selectId ? list.find((d) => d.id === selectId) : list[0]) || null;
      setActive(target);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCreate = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const created = await resumeStudioApi.createDraft({
        template_id: newTemplateId,
        target_job_id: newTargetJobId || null,
      });
      setMessage(`Created '${created.title}' strictly from your verified Candidate Profile.`);
      await load(created.id);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async () => {
    if (!active) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await resumeStudioApi.updateDraft(active.id, {
        template_id: active.template_id,
        title: active.title,
        target_role: active.target_role,
        resume_data: active.resume_data,
      });
      setActive(updated);
      setDrafts((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      setMessage('Saved template & preview updated.');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAsResume = async () => {
    if (!active) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await resumeStudioApi.updateDraft(active.id, {
        template_id: active.template_id,
        title: active.title,
        resume_data: active.resume_data,
      });
      const res = await resumeStudioApi.saveAsResume(active.id, true);
      setActive(res.draft);
      setMessage(
        `Exported '${res.resume.original_filename}' as PDF, added to Resume Manager, and set as primary for job applications.`
      );
      await load(res.draft.id);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePrintPreview = () => {
    if (!active) return;
    const w = window.open('', '_blank', 'width=900,height=1100');
    if (!w) return;
    w.document.open();
    w.document.write(active.html_preview);
    w.document.close();
    setTimeout(() => w.print(), 250);
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await resumeStudioApi.deleteDraft(id);
      setMessage('Deleted resume draft.');
      await load();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState label="Loading Multi-Template Resume Studio..." />;

  return (
    <div>
      <PageHeader
        title="Multi-Template Resume Studio"
        subtitle="Build clean, multi-template PDF resumes strictly from your verified Candidate Profile and optionally save them as your active application resume."
      />

      <ErrorBanner message={error} />
      {message && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      )}

      <div className="mb-6 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
          <LayoutTemplate className="h-4 w-4 text-indigo-600" /> Choose a Template &amp; Create New Resume Version
        </h2>
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {templates.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setNewTemplateId(t.id)}
              className={`rounded-xl border p-3.5 text-left transition ${
                newTemplateId === t.id
                  ? 'border-indigo-600 bg-indigo-50/60 ring-1 ring-indigo-600'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="text-xs font-semibold text-slate-900">{t.name}</div>
              <div className="mt-1 text-[11px] text-slate-600">{t.description}</div>
              <div className="mt-2 text-[10px] font-medium text-indigo-700">{t.bestFor}</div>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={newTargetJobId}
            onChange={(e) => setNewTargetJobId(e.target.value)}
            className="min-w-[260px] rounded-lg border border-slate-300 px-3 py-2 text-xs"
          >
            <option value="">Default Verified Skill Order (General)</option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                Prioritize Skills for: {j.company_name} — {j.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleCreate()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" /> Create Resume from Verified Profile
          </button>
        </div>
      </div>

      {drafts.length === 0 ? (
        <EmptyState
          title="No Resume Studio drafts yet"
          description="Pick one of the 4 templates above and click 'Create Resume from Verified Profile' to preview and export PDF."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Saved Studio Drafts</h3>
            {drafts.map((d) => (
              <div
                key={d.id}
                onClick={() => setActive(d)}
                className={`cursor-pointer rounded-xl border p-3 text-xs ${
                  active?.id === d.id ? 'border-indigo-500 bg-indigo-50/50' : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold text-slate-900">{d.title}</div>
                  <button
                    type="button"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      void handleDelete(d.id);
                    }}
                    className="text-slate-400 hover:text-rose-600"
                    title="Delete draft"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                  <span>{d.template_id}</span>
                  {d.linked_resume_id && (
                    <span className="inline-flex items-center gap-0.5 font-medium text-emerald-700">
                      <CheckCircle2 className="h-3 w-3" /> In Manager
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {active && (
            <div className="space-y-4 lg:col-span-9">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={active.title}
                    onChange={(e) => setActive({ ...active, title: e.target.value })}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold"
                  />
                  <select
                    value={active.template_id}
                    onChange={(e) => setActive({ ...active, template_id: e.target.value as ResumeTemplateId })}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  >
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSave()}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <Save className="h-3.5 w-3.5" /> Save &amp; Refresh
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintPreview}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Printer className="h-3.5 w-3.5" /> Print HTML/PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => void resumeStudioApi.downloadPdf(active.id, `${active.title}.pdf`)}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    <Download className="h-3.5 w-3.5" /> Download PDF
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSaveAsResume()}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <UploadCloud className="h-3.5 w-3.5" /> Save PDF as Active Resume
                  </button>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-xs">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block font-medium text-slate-600">Full Name</label>
                      <input
                        value={active.resume_data.fullName}
                        onChange={(e) =>
                          setActive({ ...active, resume_data: { ...active.resume_data, fullName: e.target.value } })
                        }
                        className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-medium text-slate-600">Headline</label>
                      <input
                        value={active.resume_data.headline}
                        onChange={(e) =>
                          setActive({ ...active, resume_data: { ...active.resume_data, headline: e.target.value } })
                        }
                        className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                      />
                    </div>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block font-medium text-slate-600">Email</label>
                      <input
                        value={active.resume_data.email}
                        onChange={(e) =>
                          setActive({ ...active, resume_data: { ...active.resume_data, email: e.target.value } })
                        }
                        className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-medium text-slate-600">Phone</label>
                      <input
                        value={active.resume_data.phone}
                        onChange={(e) =>
                          setActive({ ...active, resume_data: { ...active.resume_data, phone: e.target.value } })
                        }
                        className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">Summary</label>
                    <textarea
                      rows={3}
                      value={active.resume_data.summary}
                      onChange={(e) =>
                        setActive({ ...active, resume_data: { ...active.resume_data, summary: e.target.value } })
                      }
                      className="w-full rounded border border-slate-300 p-2"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">Skills (comma separated)</label>
                    <textarea
                      rows={3}
                      value={active.resume_data.skills.join(', ')}
                      onChange={(e) =>
                        setActive({
                          ...active,
                          resume_data: {
                            ...active.resume_data,
                            skills: e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          },
                        })
                      }
                      className="w-full rounded border border-slate-300 p-2"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Click <strong>Save &amp; Refresh</strong> to update the live template preview, then export PDF or save it directly to Resume Manager.
                  </p>
                </div>

                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <div className="border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600">
                    Live Template Preview ({active.template_id})
                  </div>
                  <iframe
                    title="Resume Template Preview"
                    srcDoc={active.html_preview}
                    className="h-[520px] w-full bg-white"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
