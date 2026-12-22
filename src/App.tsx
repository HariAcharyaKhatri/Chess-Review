import React, { Component, ErrorInfo, ReactNode, Suspense, lazy } from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Navbar } from './components/Navbar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { HomePage } from './pages/HomePage';

const ImportPage = lazy(() => import('./pages/ImportPage').then((m) => ({ default: m.ImportPage })));
const AnalysisPage = lazy(() => import('./pages/AnalysisPage').then((m) => ({ default: m.AnalysisPage })));
const SessionAnalysisPage = lazy(() =>
  import('./pages/SessionAnalysisPage').then((m) => ({ default: m.SessionAnalysisPage }))
);
const ReviewPage = lazy(() => import('./pages/ReviewPage').then((m) => ({ default: m.ReviewPage })));
const GameReportPage = lazy(() => import('./pages/GameReportPage').then((m) => ({ default: m.GameReportPage })));
const CoachPage = lazy(() => import('./pages/CoachPage').then((m) => ({ default: m.CoachPage })));
const DrillsPage = lazy(() => import('./pages/DrillsPage').then((m) => ({ default: m.DrillsPage })));
const OpeningsPage = lazy(() => import('./pages/OpeningsPage').then((m) => ({ default: m.OpeningsPage })));
const LiveChessPage = lazy(() => import('./pages/LiveChessPage').then((m) => ({ default: m.LiveChessPage })));
const PlayerPage = lazy(() => import('./pages/PlayerPage').then((m) => ({ default: m.PlayerPage })));
const ComparePage = lazy(() => import('./pages/ComparePage').then((m) => ({ default: m.ComparePage })));
const CompareFormatsPage = lazy(() =>
  import('./pages/CompareFormatsPage').then((m) => ({ default: m.CompareFormatsPage }))
);
const PlayPage = lazy(() => import('./pages/PlayPage').then((m) => ({ default: m.PlayPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const AboutPage = lazy(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const ToolsPage = lazy(() => import('./pages/ToolsPage').then((m) => ({ default: m.ToolsPage })));
const LibraryPage = lazy(() => import('./pages/LibraryPage').then((m) => ({ default: m.LibraryPage })));

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, errorMessage: error?.message || 'Unexpected application error' };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-lg mx-auto my-20 p-6 rounded-2xl bg-surface border border-rose-500/40 text-center space-y-4">
          <h2 className="text-lg font-bold text-ink">Something went wrong</h2>
          <p className="text-xs text-rose-400 font-mono">{this.state.errorMessage}</p>
          <button
            onClick={() => {
              this.setState({ hasError: false, errorMessage: '' });
              window.location.hash = '#/';
            }}
            className="px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-accent-fg text-xs font-bold cursor-pointer"
          >
            Return to Home
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const RouteFallback: React.FC = () => (
  <div className="max-w-4xl mx-auto px-4 py-16 text-center space-y-2" role="status" aria-live="polite">
    <div className="inline-block h-6 w-6 rounded-full border-2 border-accent border-t-transparent animate-spin" />
    <p className="text-xs text-ink-secondary">Loading Chess Review workspace…</p>
  </div>
);

export const App: React.FC = () => {
  return (
    <HashRouter>
      <div className="min-h-screen flex flex-col md:flex-row bg-app text-ink">
        <Navbar />
        <div className="flex-1 flex flex-col min-w-0">
          <main className="flex-1 pb-24 md:pb-0">
            <AppErrorBoundary>
              <Suspense fallback={<RouteFallback />}>
                <Routes>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/import" element={<ImportPage />} />
                  <Route path="/library" element={<LibraryPage />} />
                  <Route path="/tools" element={<ToolsPage />} />
                  <Route path="/analysis" element={<AnalysisPage />} />
                  <Route path="/analysis/session/:sessionId" element={<SessionAnalysisPage />} />
                  <Route path="/analysis/session/:sessionId/games" element={<SessionAnalysisPage activeView="games" />} />
                  <Route path="/analysis/session/:sessionId/opponents" element={<SessionAnalysisPage activeView="opponents" />} />
                  <Route path="/analysis/session/:sessionId/abilities" element={<SessionAnalysisPage activeView="abilities" />} />
                  <Route path="/analysis/session/:sessionId/abilities/:dimensionKey" element={<SessionAnalysisPage activeView="ability_detail" />} />
                  <Route path="/analysis/session/:sessionId/moves" element={<SessionAnalysisPage activeView="moves" />} />
                  <Route path="/analysis/session/:sessionId/diagnostics" element={<SessionAnalysisPage activeView="diagnostics" />} />
                  <Route path="/review" element={<ReviewPage />} />
                  <Route path="/report" element={<GameReportPage />} />
                  <Route path="/report/:gameId" element={<GameReportPage />} />
                  <Route path="/coach" element={<CoachPage />} />
                  <Route path="/play" element={<PlayPage />} />
                  <Route path="/drills" element={<DrillsPage />} />
                  <Route path="/openings" element={<OpeningsPage />} />
                  <Route path="/live" element={<LiveChessPage />} />
                  <Route path="/player" element={<PlayerPage />} />
                  <Route path="/players" element={<PlayerPage />} />
                  <Route path="/player/:playerId" element={<PlayerPage />} />
                  <Route path="/players/:playerId" element={<PlayerPage />} />
                  <Route path="/compare" element={<ComparePage />} />
                  <Route path="/compare-formats" element={<CompareFormatsPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="/about" element={<AboutPage />} />
                  <Route path="/guide" element={<AboutPage />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </AppErrorBoundary>
          </main>
          <MobileBottomNav />
          <footer className="border-t border-edge bg-app py-4 text-center text-xs text-ink-muted hidden md:block">
            <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-2">
              <span>Chess Review &amp; Player Analytics</span>
              <span>Stockfish 19 NNUE + Maia-3 WASM • GPLv3 Compliant • 100% Client-Side</span>
            </div>
          </footer>
        </div>
      </div>
    </HashRouter>
  );
};

export default App;
