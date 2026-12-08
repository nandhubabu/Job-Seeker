import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { LoadingState } from './components/Badges';
import { Layout } from './components/Layout';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { AIConfigurationPage } from './pages/AIConfigurationPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { ApplicationAssistantPage } from './pages/ApplicationAssistantPage';
import { ApplicationTrackerPage } from './pages/ApplicationTrackerPage';
import { AuthPage } from './pages/AuthPage';
import { CandidateProfilePage } from './pages/CandidateProfilePage';
import { DashboardPage } from './pages/DashboardPage';
import { ExcelManagerPage } from './pages/ExcelManagerPage';
import { JobDetailsPage } from './pages/JobDetailsPage';
import { JobDiscoveryPage } from './pages/JobDiscoveryPage';
import { JobSourcesPage } from './pages/JobSourcesPage';
import { RecommendedJobsPage } from './pages/RecommendedJobsPage';
import { ResumeManagerPage } from './pages/ResumeManagerPage';
import { ResumeStudioPage } from './pages/ResumeStudioPage';
import { SettingsPage } from './pages/SettingsPage';

function AppRoutes() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <LoadingState label="Initializing session..." />
      </div>
    );
  }
  if (!user) return <AuthPage />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/resumes" element={<ResumeManagerPage />} />
        <Route path="/resume-studio" element={<ResumeStudioPage />} />
        <Route path="/profile" element={<CandidateProfilePage />} />
        <Route path="/jobs" element={<JobDiscoveryPage />} />
        <Route path="/jobs/:id" element={<JobDetailsPage />} />
        <Route path="/recommended" element={<RecommendedJobsPage />} />
        <Route path="/assistant" element={<ApplicationAssistantPage />} />
        <Route path="/tracker" element={<ApplicationTrackerPage />} />
        <Route path="/excel" element={<ExcelManagerPage />} />
        <Route path="/ai-config" element={<AIConfigurationPage />} />
        <Route path="/sources" element={<JobSourcesPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  );
}
