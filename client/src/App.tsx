import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { ShaderBackground } from '@/components/ui/light-shader';
import { NavBar } from './components/NavBar';
import { SyncWarning } from './components/SyncWarning';
import { TodayPage } from './pages/TodayPage';
import { DashboardPage } from './pages/DashboardPage';
import { CoursePage } from './pages/CoursePage';
import { SettingsPage } from './pages/SettingsPage';
import { AddCoursePage } from './pages/AddCoursePage';
import { SetupPage } from './pages/SetupPage';
import { useAppStore } from './store';
import { request, type SetupStatus } from './lib/api';
import { Button } from './components';

/** Checks setup + loads data from the server; sends unconfigured installs to /setup. */
function SetupGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'checking' | 'ready' | 'unconfigured' | 'error'>('checking');
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const load = useAppStore((s) => s.load);

  useEffect(() => {
    let cancelled = false;
    setState('checking');
    (async () => {
      try {
        const status = await request<SetupStatus>('/setup/status');
        if (cancelled) return;
        if (!status.configured) {
          setState('unconfigured');
          return;
        }
        await load();
        if (!cancelled) setState('ready');
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Could not reach the Waypoint server.');
        setState('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [load, attempt]);

  if (state === 'unconfigured') return <Navigate to="/setup" replace />;

  if (state === 'error') {
    return (
      <main className="pt-40 px-4 text-center">
        <h1 className="text-heading-1 text-text-primary">Could not load Waypoint</h1>
        <p className="mt-3 text-body text-accent-soft-coral" role="alert">{error}</p>
        <div className="mt-6">
          <Button variant="primary" onClick={() => setAttempt((n) => n + 1)}>
            Retry
          </Button>
        </div>
      </main>
    );
  }

  if (state !== 'ready') {
    return (
      <main className="pt-40 px-4 text-center">
        <p className="text-body text-text-secondary">Loading…</p>
      </main>
    );
  }

  return <>{children}</>;
}

export default function App() {
  const location = useLocation();
  const onSetup = location.pathname === '/setup';

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative min-h-svh">
        {/* Full-app background: WebGL mesh-drift shader behind all content */}
        <ShaderBackground className="fixed inset-0 -z-10" />
        {!onSetup && <NavBar />}
        {onSetup ? (
          <SetupPage />
        ) : (
          <SetupGate>
            <Routes>
              <Route path="/" element={<TodayPage />} />
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/course/:id" element={<CoursePage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/add-course" element={<AddCoursePage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </SetupGate>
        )}
        <SyncWarning />
      </div>
    </MotionConfig>
  );
}
