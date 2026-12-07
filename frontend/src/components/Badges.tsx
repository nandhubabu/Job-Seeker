import type React from 'react';
import { AlertCircle, CheckCircle2, Clock, Loader2 } from 'lucide-react';

export function MatchScoreBadge({ score }: { score: number | null | undefined }) {
  if (score === null || score === undefined) {
    return <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">Unmatched</span>;
  }
  const cls =
    score >= 85
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : score >= 70
        ? 'bg-blue-50 text-blue-700 border-blue-200'
        : score >= 55
          ? 'bg-amber-50 text-amber-700 border-amber-200'
          : 'bg-rose-50 text-rose-700 border-rose-200';
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${cls}`}>
      {score.toFixed(1)}%
    </span>
  );
}

export function EligibilityBadge({ status }: { status: string | null | undefined }) {
  if (!status) return null;
  const cls =
    status === 'Eligible'
      ? 'bg-emerald-50 text-emerald-700'
      : status === 'Needs Review'
        ? 'bg-amber-50 text-amber-700'
        : 'bg-rose-50 text-rose-700';
  const Icon = status === 'Eligible' ? CheckCircle2 : status === 'Needs Review' ? Clock : AlertCircle;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${cls}`}>
      <Icon className="h-3.5 w-3.5" />
      {status}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    Offer: 'bg-emerald-100 text-emerald-800',
    Interview: 'bg-blue-100 text-blue-800',
    Assessment: 'bg-indigo-100 text-indigo-800',
    Applied: 'bg-sky-100 text-sky-800',
    'Ready to Apply': 'bg-violet-100 text-violet-800',
    Saved: 'bg-slate-100 text-slate-700',
    Rejected: 'bg-rose-100 text-rose-800',
    Expired: 'bg-slate-200 text-slate-600',
    active: 'bg-emerald-50 text-emerald-700',
    expired: 'bg-slate-200 text-slate-600',
  };
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${map[status] || 'bg-slate-100 text-slate-700'}`}>
      {status}
    </span>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function LoadingState({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-10 text-sm text-slate-500">
      <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
      <h3 className="text-base font-semibold text-slate-900">{title}</h3>
      <p className="mt-1 text-sm text-slate-500">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="mb-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}
