import { useEffect, useState } from 'react';
import { BookOpen, Check, CheckCircle2, Copy, ExternalLink, Mail, Send, ShieldCheck, Sparkles, Upload } from 'lucide-react';
import { EmptyState, ErrorBanner, LoadingState, MatchScoreBadge, PageHeader, StatusBadge } from '../components/Badges';
import { applicationsApi, extractErrorMessage, resumeApi } from '../services/api';
import type {
  ApplicationDto,
  ApplicationEmailDraft,
  FollowUpEmailDraft,
  HrEmailQueueItem,
  ResumeDto,
} from '../types/api';

const STATUS_OPTIONS = [
  'New',
  'Review',
  'Saved',
  'Ready to Apply',
  'Applied',
  'Assessment',
  'Interview',
  'Offer',
  'Rejected',
  'Withdrawn',
  'Expired',
];

export function ApplicationTrackerPage() {
  const [apps, setApps] = useState<ApplicationDto[]>([]);
  const [selected, setSelected] = useState<ApplicationDto | null>(null);
  const [resumes, setResumes] = useState<ResumeDto[]>([]);
  const [selectedResumeId, setSelectedResumeId] = useState<string>('');
  const [emailDraft, setEmailDraft] = useState<ApplicationEmailDraft | null>(null);
  const [followUpDraft, setFollowUpDraft] = useState<FollowUpEmailDraft | null>(null);
  const [hrQueue, setHrQueue] = useState<HrEmailQueueItem[]>([]);
  const [showHrQueue, setShowHrQueue] = useState(false);
  const [selectedQueueJobIds, setSelectedQueueJobIds] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showEasyApply, setShowEasyApply] = useState(false);
  const [easyApplyQuestionsText, setEasyApplyQuestionsText] = useState(
    'Why do you want to join this engineering team?\nHow many years of experience do you have with our core stack?\nWhat is your current notice period and joining availability?'
  );
  const [copiedAnswerIdx, setCopiedAnswerIdx] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async (keepId?: string) => {
    setLoading(true);
    try {
      const [list, resumeList, queueList] = await Promise.all([
        applicationsApi.list(statusFilter || undefined),
        resumeApi.list(),
        applicationsApi.hrEmailQueue(0, 30).catch(() => [] as HrEmailQueueItem[]),
      ]);
      setApps(list);
      setResumes(resumeList);
      setHrQueue(queueList);
      const targetId = keepId || selected?.id || list[0]?.id;
      if (targetId && list.some((a) => a.id === targetId)) {
        const fullApp = await applicationsApi.get(targetId);
        setSelected(fullApp);
        const preferredResume =
          (fullApp.resume_version_id && resumeList.some((r) => r.id === fullApp.resume_version_id)
            ? fullApp.resume_version_id
            : resumeList.find((r) => r.is_primary)?.id) ||
          resumeList[0]?.id ||
          '';
        setSelectedResumeId(preferredResume);
      } else {
        setSelected(null);
        setSelectedResumeId(resumeList.find((r) => r.is_primary)?.id || resumeList[0]?.id || '');
      }
      setEmailDraft(null);
      setFollowUpDraft(null);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [statusFilter]);

  const handleApprove = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await applicationsApi.approve(selected.id, true);
      setSelected(updated);
      setMessage('Application reviewed and approved for submission.');
      await load(updated.id);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleControlledSubmit = async () => {
    if (!selected) return;
    const confirmed = window.confirm(
      `Confirm submission for:\n\nCompany: ${selected.company_name}\nRole: ${selected.job_title}\nDestination: ${selected.application_url || 'Official portal'}\n\nHave you verified all attached files and submitted on the official application page?`
    );
    if (!confirmed) return;

    setBusy(true);
    setError(null);
    try {
      const updated = await applicationsApi.submit(selected.id, {
        submission_mode: 'user_confirmed_external',
        user_confirmed: true,
        follow_up_days: 7,
      });
      setSelected(updated);
      setMessage('Application submission recorded with a 7-day follow-up reminder.');
      await load(updated.id);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleBuildEmailDraft = async (overrideResumeId?: string) => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const resumeIdToUse = overrideResumeId ?? (selectedResumeId || undefined);
      const draft = await applicationsApi.buildEmailDraft(selected.id, {
        attachment_type: 'uploaded_resume',
        resume_id: resumeIdToUse,
      });
      setEmailDraft(draft);
      if (draft.attachmentResumeId) {
        setSelectedResumeId(draft.attachmentResumeId);
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUploadUpdatedResume = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selected) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const uploaded = await resumeApi.upload(file, undefined, true);
      const [resumeList, updatedApp] = await Promise.all([
        resumeApi.list(),
        applicationsApi.update(selected.id, { resume_version_id: uploaded.id }),
      ]);
      setResumes(resumeList);
      setSelected(updatedApp);
      setSelectedResumeId(uploaded.id);
      const draft = await applicationsApi.buildEmailDraft(selected.id, {
        attachment_type: 'uploaded_resume',
        resume_id: uploaded.id,
      });
      setEmailDraft(draft);
      setMessage(`Uploaded updated resume '${uploaded.original_filename}' and attached it to the email draft.`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleSendEmailDirectly = async () => {
    if (!selected || !emailDraft) return;
    if (!emailDraft.to.trim()) {
      setError('Please enter a valid HR recipient email address before sending.');
      return;
    }
    const confirmed = window.confirm(
      `Confirm sending application email directly?\n\nTo: ${emailDraft.to}\nSubject: ${emailDraft.subject}\nAttachment: ${emailDraft.attachmentFilename}\n\nClick OK to send via your configured SMTP account.`
    );
    if (!confirmed) return;

    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await applicationsApi.sendEmail(selected.id, {
        to: emailDraft.to,
        subject: emailDraft.subject,
        body: emailDraft.body,
        attachment_type: 'uploaded_resume',
        resume_id: selectedResumeId || emailDraft.attachmentResumeId || undefined,
        user_confirmed: true,
        follow_up_days: 7,
      });
      setMessage(`Email sent to ${res.sentTo} with attachment '${res.attachmentFilename}'. Application marked Applied.`);
      setEmailDraft(null);
      await load(res.application.id);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNotes = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await applicationsApi.update(selected.id, {
        status: selected.status,
        follow_up_date: selected.follow_up_date,
        interview_date: selected.interview_date,
        interview_notes: selected.interview_notes,
        notes: selected.notes,
      });
      setSelected(updated);
      setMessage('Application details updated.');
      await load(updated.id);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleBuildFollowUp = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const draft = await applicationsApi.buildFollowUpDraft(selected.id);
      setFollowUpDraft(draft);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSendFollowUp = async () => {
    if (!selected || !followUpDraft) return;
    if (!followUpDraft.to.trim()) {
      setError('Enter a valid HR email recipient for the follow-up.');
      return;
    }
    if (!window.confirm(`Send follow-up email to ${followUpDraft.to}?`)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await applicationsApi.sendFollowUpEmail(selected.id, {
        to: followUpDraft.to,
        subject: followUpDraft.subject,
        body: followUpDraft.body,
        user_confirmed: true,
      });
      setFollowUpDraft(null);
      setMessage(`Follow-up sent to ${res.sentTo}. Next reminder scheduled +7 days.`);
      await load(res.application.id);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateInterviewPrep = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const res = await applicationsApi.generateInterviewPrep(selected.id);
      setSelected(res.application);
      setMessage(`Generated ${res.items.length} tailored interview prep questions (${res.modelUsed}).`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateEasyApplyAnswers = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const customQuestions = easyApplyQuestionsText
        .split(/\r?\n/)
        .map((q) => q.trim())
        .filter(Boolean);
      const res = await applicationsApi.prepare(
        selected.id,
        customQuestions.length ? customQuestions : ['Summarize your technical fit for this role.'],
        selectedResumeId || undefined
      );
      setSelected(res.application);
      setShowEasyApply(true);
      setMessage(
        `Generated ${res.answers.length} Easy Apply screening answers${res.modelUsed ? ` (${res.modelUsed})` : ''}. Review, copy into LinkedIn/portal, and confirm before submitting.`
      );
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSavePreparedAnswers = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await applicationsApi.update(selected.id, {
        prepared_answers: selected.prepared_answers,
      });
      setSelected(updated);
      setMessage('Saved edited Easy Apply screening answers.');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleBatchPrepareHrQueue = async () => {
    const ids = selectedQueueJobIds.length ? selectedQueueJobIds : hrQueue.slice(0, 5).map((q) => q.jobId);
    if (!ids.length) return;
    setBusy(true);
    setError(null);
    try {
      const res = await applicationsApi.batchPrepareEmails(ids);
      setSelectedQueueJobIds([]);
      setMessage(
        `Prepared ${res.preparedCount} HR email application(s) with cover letter & your uploaded resume. Review & approve each below before sending.`
      );
      await load(res.items[0]?.applicationId);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const dynamicMailto = emailDraft
    ? `mailto:${encodeURIComponent(emailDraft.to)}?subject=${encodeURIComponent(emailDraft.subject)}&body=${encodeURIComponent(emailDraft.body)}`
    : '#';
  const dynamicGmail = emailDraft
    ? `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(emailDraft.to)}&su=${encodeURIComponent(emailDraft.subject)}&body=${encodeURIComponent(emailDraft.body)}`
    : '#';

  return (
    <div>
      <PageHeader
        title="Application Tracker"
        subtitle="Human-approved submission gate, HR email queue & follow-ups, interview prep, and auditable timelines."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {hrQueue.length > 0 && (
              <button
                type="button"
                onClick={() => setShowHrQueue((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
              >
                <Mail className="h-3.5 w-3.5" />
                {showHrQueue ? 'Hide' : 'Show'} HR Email Queue ({hrQueue.length})
              </button>
            )}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">All Statuses</option>
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        }
      />

      {showHrQueue && hrQueue.length > 0 && (
        <div className="mb-6 rounded-xl border border-indigo-200 bg-indigo-50/40 p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                HR Direct Email Queue ({hrQueue.length} Dev Roles with HR Email)
              </h2>
              <p className="text-xs text-slate-600">
                Select up to 15 vacancies to batch-prepare cover letters &amp; attach your uploaded resume. Nothing is sent until you review and confirm.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleBatchPrepareHrQueue()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {selectedQueueJobIds.length
                ? `Prepare ${selectedQueueJobIds.length} Selected`
                : `Prepare Top ${Math.min(5, hrQueue.length)}`}
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {hrQueue.slice(0, 12).map((q) => {
              const checked = selectedQueueJobIds.includes(q.jobId);
              return (
                <label
                  key={q.jobId}
                  className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-white p-3 text-xs"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      setSelectedQueueJobIds((prev) =>
                        e.target.checked ? [...prev, q.jobId] : prev.filter((id) => id !== q.jobId)
                      );
                    }}
                    className="mt-0.5"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-slate-900">{q.jobTitle}</div>
                    <div className="truncate text-slate-600">{q.companyName}</div>
                    <div className="mt-1 truncate text-[11px] font-medium text-emerald-700">{q.contactEmail}</div>
                  </div>
                  <MatchScoreBadge score={q.matchScore} />
                </label>
              );
            })}
          </div>
        </div>
      )}

      <ErrorBanner message={error} />
      {message && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      )}

      {loading ? (
        <LoadingState label="Loading applications..." />
      ) : apps.length === 0 ? (
        <EmptyState
          title="No tracked applications yet"
          description="Open any job in Job Discovery and click 'Prepare Application' to begin tracking."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-3">
            {apps.map((a) => (
              <div
                key={a.id}
                onClick={() => void load(a.id)}
                className={`cursor-pointer rounded-xl border p-4 ${
                  selected?.id === a.id ? 'border-indigo-500 bg-indigo-50/40' : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{a.job_title}</div>
                    <div className="text-xs text-slate-500">{a.company_name}</div>
                  </div>
                  <MatchScoreBadge score={a.match_score} />
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <StatusBadge status={a.status} />
                  {a.review_approved && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                      <ShieldCheck className="h-3.5 w-3.5" /> Approved
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {selected && (
            <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-2">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">
                    {selected.job_title} — {selected.company_name}
                  </h2>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <StatusBadge status={selected.status} />
                    {selected.application_url && (
                      <a href={selected.application_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-indigo-600 hover:underline">
                        Open Official Portal <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {!selected.review_approved && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleApprove}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
                    >
                      <CheckCircle2 className="h-4 w-4" /> Review & Approve
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleBuildEmailDraft()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-600 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                  >
                    <Mail className="h-4 w-4" /> Draft HR Email
                  </button>
                  {selected.status === 'Applied' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleBuildFollowUp()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-600 px-3.5 py-2 text-xs font-semibold text-amber-700 hover:bg-amber-50"
                    >
                      <Mail className="h-4 w-4" /> Draft Follow-Up
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleGenerateInterviewPrep()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <BookOpen className="h-4 w-4" /> Interview Prep
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setShowEasyApply((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-violet-600 px-3.5 py-2 text-xs font-semibold text-violet-700 hover:bg-violet-50"
                  >
                    <Sparkles className="h-4 w-4" /> Easy Apply Copilot
                  </button>
                  {selected.status !== 'Applied' && (
                    <button
                      type="button"
                      disabled={busy || !selected.review_approved}
                      onClick={handleControlledSubmit}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <Send className="h-4 w-4" /> Confirm & Record Submission
                    </button>
                  )}
                </div>
              </div>

              {(showEasyApply || (selected.prepared_answers?.length ?? 0) > 0) && (
                <div className="space-y-3 rounded-xl border border-violet-200 bg-violet-50/40 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                        <Sparkles className="h-4 w-4 text-violet-600" /> LinkedIn Easy Apply &amp; Screening Answer Copilot
                      </h3>
                      <p className="text-xs text-slate-600">
                        Paste Easy Apply screening questions (one per line) to generate verified answers you can copy and submit safely without risking account blocks.
                      </p>
                    </div>
                    {selected.application_url && (
                      <a
                        href={selected.application_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-violet-300 bg-white px-3 py-1.5 text-xs font-semibold text-violet-700 hover:bg-violet-50"
                      >
                        Open Portal to Paste <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Screening Questions from Easy Apply / Career Form (one per line)
                    </label>
                    <textarea
                      rows={3}
                      value={easyApplyQuestionsText}
                      onChange={(e) => setEasyApplyQuestionsText(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleGenerateEasyApplyAnswers()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5" /> Generate Easy Apply Answers
                    </button>
                    {(selected.prepared_answers?.length ?? 0) > 0 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSavePreparedAnswers()}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Save Edits
                      </button>
                    )}
                  </div>

                  {(selected.prepared_answers?.length ?? 0) > 0 && (
                    <div className="space-y-2.5 pt-1">
                      {selected.prepared_answers.map((item, idx) => (
                        <div key={idx} className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">{item.question}</span>
                            <div className="flex items-center gap-2">
                              {item.needsUserConfirmation && (
                                <span
                                  title={item.confirmationReason || 'Confirm personal details before submitting'}
                                  className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800"
                                >
                                  Confirm Before Submit
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(item.answer);
                                  setCopiedAnswerIdx(idx);
                                  setTimeout(() => setCopiedAnswerIdx(null), 1500);
                                }}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                              >
                                {copiedAnswerIdx === idx ? (
                                  <>
                                    <Check className="h-3 w-3 text-emerald-600" /> Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" /> Copy
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                          <textarea
                            rows={2}
                            value={item.answer}
                            onChange={(e) => {
                              const nextAnswers = selected.prepared_answers.map((ans, i) =>
                                i === idx ? { ...ans, answer: e.target.value } : ans
                              );
                              setSelected({ ...selected, prepared_answers: nextAnswers });
                            }}
                            className="mt-2 w-full rounded border border-slate-200 bg-slate-50 p-2 text-xs text-slate-800"
                          />
                          {item.confirmationReason && (
                            <p className="mt-1 text-[11px] text-amber-700">{item.confirmationReason}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {emailDraft && (
                <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                      <Mail className="h-4 w-4 text-indigo-600" /> HR Application Email Preview
                    </h3>
                    <span className="text-xs font-medium text-slate-600">
                      Attachment: <strong className="text-slate-900">{emailDraft.attachmentFilename}</strong>
                    </span>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">To (HR Email)</label>
                      <input
                        type="email"
                        value={emailDraft.to}
                        onChange={(e) => setEmailDraft({ ...emailDraft, to: e.target.value })}
                        placeholder="hr@company.com"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">Uploaded Resume Attachment</label>
                      <div className="flex flex-col gap-1.5">
                        {resumes.length > 0 ? (
                          <select
                            value={selectedResumeId}
                            disabled={busy}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              setSelectedResumeId(nextId);
                              void handleBuildEmailDraft(nextId);
                            }}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                          >
                            {resumes.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.original_filename} ({r.version_label}){r.is_primary ? ' [Primary]' : ''}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
                            No uploaded resume found.
                          </div>
                        )}
                        <label className="inline-flex cursor-pointer items-center gap-1.5 self-start rounded-md border border-indigo-300 bg-white px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50">
                          <Upload className="h-3 w-3" />
                          Upload Updated Resume
                          <input
                            type="file"
                            accept=".pdf,.docx,.txt"
                            onChange={handleUploadUpdatedResume}
                            className="hidden"
                            disabled={busy}
                          />
                        </label>
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">Subject</label>
                      <input
                        value={emailDraft.subject}
                        onChange={(e) => setEmailDraft({ ...emailDraft, subject: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600">Cover Letter / Email Body</label>
                    <textarea
                      rows={8}
                      value={emailDraft.body}
                      onChange={(e) => setEmailDraft({ ...emailDraft, body: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 bg-white p-3 text-xs leading-relaxed"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={dynamicGmail}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Open in Gmail <ExternalLink className="h-3 w-3" />
                    </a>
                    <a
                      href={dynamicMailto}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Open in Mail App (mailto:)
                    </a>
                    {selected.status !== 'Applied' && (
                      <button
                        type="button"
                        disabled={busy || !selected.review_approved}
                        onClick={handleSendEmailDirectly}
                        className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {selected.review_approved ? 'Send Email Directly via SMTP' : 'Approve Above First to Send via SMTP'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">Status</label>
                  <select
                    value={selected.status}
                    onChange={(e) => setSelected({ ...selected, status: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">Interview Date</label>
                  <input
                    type="date"
                    value={selected.interview_date ? selected.interview_date.slice(0, 10) : ''}
                    onChange={(e) => setSelected({ ...selected, interview_date: e.target.value || null })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">Follow-up Date</label>
                  <input
                    type="date"
                    value={selected.follow_up_date ? selected.follow_up_date.slice(0, 10) : ''}
                    onChange={(e) => setSelected({ ...selected, follow_up_date: e.target.value || null })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Interview Notes & Recruiter Updates</label>
                <textarea
                  rows={3}
                  value={selected.interview_notes}
                  onChange={(e) => setSelected({ ...selected, interview_notes: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleSaveNotes}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Save Tracker Updates
              </button>

              {followUpDraft && (
                <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/40 p-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900">
                      7-Day Follow-Up Email Draft (Applied: {followUpDraft.appliedDate})
                    </h3>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">To (HR Email)</label>
                      <input
                        type="email"
                        value={followUpDraft.to}
                        onChange={(e) => setFollowUpDraft({ ...followUpDraft, to: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">Subject</label>
                      <input
                        value={followUpDraft.subject}
                        onChange={(e) => setFollowUpDraft({ ...followUpDraft, subject: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      />
                    </div>
                  </div>
                  <textarea
                    rows={6}
                    value={followUpDraft.body}
                    onChange={(e) => setFollowUpDraft({ ...followUpDraft, body: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white p-3 text-xs leading-relaxed"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(followUpDraft.to)}&su=${encodeURIComponent(followUpDraft.subject)}&body=${encodeURIComponent(followUpDraft.body)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Open in Gmail <ExternalLink className="h-3 w-3" />
                    </a>
                    <a
                      href={`mailto:${encodeURIComponent(followUpDraft.to)}?subject=${encodeURIComponent(followUpDraft.subject)}&body=${encodeURIComponent(followUpDraft.body)}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Open in Mail App
                    </a>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSendFollowUp()}
                      className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                    >
                      <Send className="h-3.5 w-3.5" /> Send Follow-Up via SMTP
                    </button>
                  </div>
                </div>
              )}

              {(selected.interview_prep?.length ?? 0) > 0 && (
                <div className="border-t border-slate-100 pt-4">
                  <h3 className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                    <BookOpen className="h-4 w-4 text-indigo-600" /> Interview Prep Pack ({selected.interview_prep!.length} Prompts)
                  </h3>
                  <div className="space-y-2.5">
                    {selected.interview_prep!.map((item, idx) => (
                      <div key={idx} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-800">
                            {item.category}
                          </span>
                          <span className="text-[11px] font-medium text-slate-500">{item.focusArea}</span>
                        </div>
                        <div className="mt-1.5 font-semibold text-slate-900">{item.question}</div>
                        <p className="mt-1 text-slate-600">Tip: {item.preparationTip}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(selected.events?.length ?? 0) > 0 && (
                <div className="border-t border-slate-100 pt-4">
                  <h3 className="mb-2 text-sm font-semibold text-slate-900">Audit Timeline</h3>
                  <ul className="space-y-2 text-xs text-slate-600">
                    {selected.events!.map((ev) => (
                      <li key={ev.id} className="flex items-center justify-between rounded bg-slate-50 px-3 py-2">
                        <span>
                          <strong className="text-slate-900">{ev.event_type}</strong>
                          {ev.to_status ? ` → ${ev.to_status}` : ''}
                        </span>
                        <span>{new Date(ev.created_at).toLocaleString()}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
