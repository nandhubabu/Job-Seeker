import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Bell, Briefcase, CheckCircle2, FileSpreadsheet, Sparkles, TrendingUp } from 'lucide-react';
import { ErrorBanner, LoadingState, PageHeader } from '../components/Badges';
import { analyticsApi, exportsApi, extractErrorMessage } from '../services/api';
import type { AnalyticsOverview } from '../types/api';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export function DashboardPage() {
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [ov, notifs] = await Promise.all([analyticsApi.overview(), analyticsApi.notifications()]);
      setOverview(ov);
      setNotifications(notifs);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading) return <LoadingState label="Loading dashboard metrics..." />;

  const k = overview?.kpis ?? {};
  const cards = [
    { label: 'Total Discovered', value: k.total_jobs ?? 0, sub: `${k.new_jobs ?? 0} new`, icon: Briefcase },
    { label: 'Excellent Matches (85+)', value: k.excellent_matches ?? 0, sub: `${k.good_matches ?? 0} good`, icon: Sparkles },
    { label: 'Saved & Reviewing', value: (k.saved_jobs ?? 0) + (k.review_jobs ?? 0), sub: `${k.needs_review_eligibility ?? 0} eligibility review`, icon: TrendingUp },
    { label: 'Applications Submitted', value: k.applications_submitted ?? 0, sub: `${k.interviews ?? 0} interviews • ${k.offers ?? 0} offers`, icon: CheckCircle2 },
  ];

  return (
    <div>
      <PageHeader
        title="Job Search Overview"
        subtitle="Track discovered vacancies, AI match quality, and application progress in one place."
        actions={
          <>
            <button
              type="button"
              onClick={() => void exportsApi.downloadJobsXlsx()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              Export Excel Tracker
            </button>
            <Link
              to="/jobs"
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              Browse Jobs
            </Link>
          </>
        }
      />

      <ErrorBanner message={error} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map(({ label, value, sub, icon: Icon }) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</span>
              <Icon className="h-4 w-4 text-indigo-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">{value}</div>
            <div className="mt-1 text-xs text-slate-500">{sub}</div>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2">
          <h2 className="mb-4 text-base font-semibold text-slate-900">Match Score Distribution</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={overview?.match_distribution || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="band" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="count" fill="#4f46e5" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Notifications</h2>
            <Bell className="h-4 w-4 text-slate-400" />
          </div>
          {notifications.length === 0 ? (
            <p className="text-sm text-slate-500">No notifications yet. Upload a resume or sync a job source to get started.</p>
          ) : (
            <ul className="space-y-3">
              {notifications.slice(0, 6).map((n) => (
                <li
                  key={n.id}
                  className={`rounded-lg border p-3 text-xs ${n.is_read ? 'border-slate-100 bg-slate-50' : 'border-indigo-100 bg-indigo-50/40'}`}
                >
                  <div className="font-semibold text-slate-900">{n.title}</div>
                  <div className="mt-0.5 text-slate-600">{n.message}</div>
                  {!n.is_read && (
                    <button
                      type="button"
                      onClick={() => {
                        void analyticsApi.markRead(n.id).then(load);
                      }}
                      className="mt-1.5 font-medium text-indigo-600 hover:underline"
                    >
                      Mark read
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
          <div className="text-slate-500">Assessments</div>
          <div className="mt-1 text-lg font-semibold">{k.assessments ?? 0}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
          <div className="text-slate-500">Rejections</div>
          <div className="mt-1 text-lg font-semibold">{k.rejections ?? 0}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
          <div className="text-slate-500">Expired Vacancies</div>
          <div className="mt-1 text-lg font-semibold">{k.expired_jobs ?? 0}</div>
        </div>
      </div>
    </div>
  );
}
