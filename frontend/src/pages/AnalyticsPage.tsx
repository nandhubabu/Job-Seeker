import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ErrorBanner, LoadingState, PageHeader } from '../components/Badges';
import { analyticsApi, extractErrorMessage } from '../services/api';
import type { AnalyticsOverview, SkillGapRoadmapItem } from '../types/api';

const PIE_COLORS = ['#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#64748b'];

export function AnalyticsPage() {
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [roadmap, setRoadmap] = useState<{ totalMatchedJobs: number; gaps: SkillGapRoadmapItem[] }>({
    totalMatchedJobs: 0,
    gaps: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([analyticsApi.overview(), analyticsApi.skillGapsRoadmap(15).catch(() => ({ totalMatchedJobs: 0, gaps: [] }))])
      .then(([ov, rm]) => {
        setData(ov);
        setRoadmap(rm);
      })
      .catch((err) => setError(extractErrorMessage(err)))
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) return <LoadingState label="Loading analytics..." />;

  return (
    <div>
      <PageHeader
        title="Analytics & Reporting"
        subtitle="Source effectiveness, match score distribution, application conversion rates, and AI token usage."
      />

      <ErrorBanner message={error} />

      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Average Match Score</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{data.kpis.avg_match_score ?? 0}%</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Interview Conversion</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{data.kpis.interview_conversion_rate ?? 0}%</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Offer Rate</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{data.kpis.offer_rate ?? 0}%</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">AI Calls / Cost</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">
            {data.ai_usage.total_calls} <span className="text-sm font-normal text-slate-500">(${data.ai_usage.total_cost_usd})</span>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-4 text-base font-semibold text-slate-900">Source Effectiveness (Jobs & Avg Score)</h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.source_breakdown}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="source" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="total_jobs" name="Jobs" fill="#4f46e5" radius={[6, 6, 0, 0]} />
                <Bar dataKey="avg_score" name="Avg Match %" fill="#10b981" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-4 text-base font-semibold text-slate-900">Application Funnel Breakdown</h2>
          {data.application_status_breakdown.length === 0 ? (
            <p className="text-sm text-slate-500">No application lifecycle data yet.</p>
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.application_status_breakdown}
                    dataKey="count"
                    nameKey="status"
                    cx="50%"
                    cy="50%"
                    outerRadius={95}
                    label
                  >
                    {data.application_status_breakdown.map((_entry, idx) => (
                      <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Top Missing Skills to Learn Next (Skills-Gap Roadmap)</h2>
            <p className="text-xs text-slate-500">
              Ranked by how often each missing skill appears across your top {roadmap.totalMatchedJobs} matched active jobs.
            </p>
          </div>
        </div>

        {roadmap.gaps.length === 0 ? (
          <p className="text-sm text-slate-500">No missing skill gaps detected across matched active jobs yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Skill to Learn</th>
                  <th className="py-2 pr-4">Jobs Asking</th>
                  <th className="py-2 pr-4">Share</th>
                  <th className="py-2 pr-4">Avg Match Score</th>
                  <th className="py-2 pr-4">Sample Roles</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {roadmap.gaps.map((g) => (
                  <tr key={g.skill}>
                    <td className="py-2.5 pr-4 font-semibold text-slate-900">{g.skill}</td>
                    <td className="py-2.5 pr-4">{g.demandCount}</td>
                    <td className="py-2.5 pr-4">{g.demandPercent}%</td>
                    <td className="py-2.5 pr-4">{g.avgJobScore}%</td>
                    <td className="py-2.5 pr-4">
                      <div className="flex flex-wrap gap-1.5">
                        {g.sampleJobs.map((j) => (
                          <Link
                            key={j.jobId}
                            to={`/jobs/${j.jobId}`}
                            className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100"
                          >
                            {j.companyName}: {j.title}
                          </Link>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
