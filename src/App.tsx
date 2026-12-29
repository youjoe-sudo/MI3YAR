import { useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import Layout from './components/Layout';
import { ToastProvider } from './context/ToastContext';
import HomePage from './pages/HomePage';
import CheckPage from './pages/CheckPage';
import ReportPage from './pages/ReportPage';
import SharePage from './pages/SharePage';
import { DemoListPage, DemoReportPage } from './pages/DemoPages';
import { LoginPage, RegisterPage } from './pages/AuthPages';
import DashboardPage from './pages/DashboardPage';
import AdminPage from './pages/AdminPage';
import { KnowledgePage, KnowledgeArticlePage } from './pages/KnowledgePages';
import { AboutPage, HowItWorksPage, LegalPage, NotFoundPage, SourcesPage } from './pages/InfoPages';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <ToastProvider>
      <ScrollToTop />
      <Layout>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/check" element={<CheckPage />} />
          <Route path="/report/:id" element={<ReportPage />} />
          <Route path="/share/:token" element={<SharePage />} />
          <Route path="/demo" element={<DemoListPage />} />
          <Route path="/demo/:id" element={<DemoReportPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/knowledge" element={<KnowledgePage />} />
          <Route path="/knowledge/:slug" element={<KnowledgeArticlePage />} />
          <Route path="/how-it-works" element={<HowItWorksPage />} />
          <Route path="/sources" element={<SourcesPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/privacy" element={<LegalPage kind="privacy" />} />
          <Route path="/terms" element={<LegalPage kind="terms" />} />
          <Route path="/disclaimer" element={<LegalPage kind="disclaimer" />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Layout>
    </ToastProvider>
  );
}
