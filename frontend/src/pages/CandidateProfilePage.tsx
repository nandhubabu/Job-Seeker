import { useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { ErrorBanner, LoadingState, PageHeader } from '../components/Badges';
import { candidateApi, extractErrorMessage } from '../services/api';
import type { CandidatePreferences, CandidateProfile, TargetRoleProfile } from '../types/api';

export function CandidateProfilePage() {
  const [profile, setProfile] = useState<CandidateProfile | null>(null);
  const [prefs, setPrefs] = useState<CandidatePreferences | null>(null);
  const [roles, setRoles] = useState<TargetRoleProfile[]>([]);
  const [newSkill, setNewSkill] = useState('');
  const [newRoleName, setNewRoleName] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [p, pr, tr] = await Promise.all([
        candidateApi.getProfile(),
        candidateApi.getPreferences(),
        candidateApi.listTargetRoles(),
      ]);
      setProfile(p);
      setPrefs(pr);
      setRoles(tr);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const saveAll = async () => {
    if (!profile || !prefs) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const [upP, upPr] = await Promise.all([
        candidateApi.updateProfile({
          full_name: profile.full_name,
          email: profile.email,
          phone: profile.phone,
          location: profile.location,
          headline: profile.headline,
          summary: profile.summary,
          github_url: profile.github_url,
          linkedin_url: profile.linkedin_url,
          portfolio_url: profile.portfolio_url,
          total_experience_years: profile.total_experience_years,
          is_verified: true,
          skills: profile.skills,
        }),
        candidateApi.updatePreferences(prefs),
      ]);
      setProfile(upP);
      setPrefs(upPr);
      setMessage('Candidate profile and job preferences saved.');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading || !profile || !prefs) return <LoadingState label="Loading candidate profile..." />;

  return (
    <div>
      <PageHeader
        title="Candidate Profile & Preferences"
        subtitle="Manage your verified facts independently of resume files and configure multiple target-role profiles."
        actions={
          <button
            type="button"
            disabled={saving}
            onClick={saveAll}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        }
      />

      <ErrorBanner message={error} />
      {message && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900">Personal & Professional Details</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Full Name</label>
              <input
                value={profile.full_name}
                onChange={(e) => setProfile({ ...profile, full_name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Location</label>
              <input
                value={profile.location}
                onChange={(e) => setProfile({ ...profile, location: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Headline</label>
              <input
                value={profile.headline}
                onChange={(e) => setProfile({ ...profile, headline: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Experience (Years)</label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={profile.total_experience_years}
                onChange={(e) => setProfile({ ...profile, total_experience_years: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Professional Summary</label>
            <textarea
              rows={3}
              value={profile.summary}
              onChange={(e) => setProfile({ ...profile, summary: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Verified Technical Skills</label>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {profile.skills.map((s, idx) => (
                <span
                  key={`${s.name}-${idx}`}
                  className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700"
                >
                  {s.name}
                  <button
                    type="button"
                    onClick={() =>
                      setProfile({ ...profile, skills: profile.skills.filter((_, i) => i !== idx) })
                    }
                    className="text-indigo-400 hover:text-rose-600"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                value={newSkill}
                onChange={(e) => setNewSkill(e.target.value)}
                placeholder="Add verified skill (e.g., TypeScript)"
                className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newSkill.trim()) return;
                  setProfile({
                    ...profile,
                    skills: [
                      ...profile.skills,
                      { name: newSkill.trim(), category: 'general', proficiency: 'intermediate', evidence_text: 'Manually verified' },
                    ],
                  });
                  setNewSkill('');
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50"
              >
                <Plus className="h-4 w-4" /> Add
              </button>
            </div>
          </div>
        </div>

        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900">Job Search Preferences</h2>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Preferred Job Titles (comma-separated)</label>
            <input
              value={prefs.preferred_titles.join(', ')}
              onChange={(e) =>
                setPrefs({ ...prefs, preferred_titles: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })
              }
              placeholder="Full Stack Engineer, Backend Developer"
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Preferred Locations (comma-separated)</label>
            <input
              value={prefs.preferred_locations.join(', ')}
              onChange={(e) =>
                setPrefs({ ...prefs, preferred_locations: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })
              }
              placeholder="Bengaluru, Remote"
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Work Modes (comma-separated)</label>
              <input
                value={prefs.work_modes.join(', ')}
                onChange={(e) =>
                  setPrefs({ ...prefs, work_modes: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Minimum Salary ({prefs.salary_currency})</label>
              <input
                type="number"
                value={prefs.min_salary ?? ''}
                onChange={(e) => setPrefs({ ...prefs, min_salary: e.target.value ? Number(e.target.value) : null })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Excluded Companies (comma-separated)</label>
            <input
              value={prefs.excluded_companies.join(', ')}
              onChange={(e) =>
                setPrefs({ ...prefs, excluded_companies: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div className="border-t border-slate-100 pt-4">
            <h3 className="mb-2 text-sm font-semibold text-slate-900">Target-Role Profiles</h3>
            <div className="mb-3 space-y-2">
              {roles.map((r) => (
                <div key={r.id} className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">{r.role_name}</div>
                    <div className="text-slate-500">Priority skills: {r.priority_skills.join(', ') || 'Inherits global profile'}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void candidateApi.deleteTargetRole(r.id).then(load)}
                    className="text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                value={newRoleName}
                onChange={(e) => setNewRoleName(e.target.value)}
                placeholder="New target role (e.g., AI/ML Engineer)"
                className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newRoleName.trim()) return;
                  void candidateApi.createTargetRole({ role_name: newRoleName.trim() }).then(() => {
                    setNewRoleName('');
                    return load();
                  });
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50"
              >
                Add Role
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
