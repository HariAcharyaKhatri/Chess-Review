import React, { Component, ErrorInfo, ReactNode } from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Navbar } from './components/Navbar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { HomePage } from './pages/HomePage';
import { ImportPage } from './pages/ImportPage';
import { AnalysisPage } from './pages/AnalysisPage';
import { SessionAnalysisPage } from './pages/SessionAnalysisPage';
import { ReviewPage } from './pages/ReviewPage';
import { GameReportPage } from './pages/GameReportPage';
import { DrillsPage } from './pages/DrillsPage';
import { OpeningsPage } from './pages/OpeningsPage';
import { LiveChessPage } from './pages/LiveChessPage';
import { PlayerPage } from './pages/PlayerPage';
import { ComparePage } from './pages/ComparePage';
import { SettingsPage } from './pages/SettingsPage';
import { AboutPage } from './pages/AboutPage';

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

export const App: React.FC = () => {
  return (
    <HashRouter>
      <div className="min-h-screen flex flex-col md:flex-row bg-app text-ink">
        <Navbar />
        <div className="flex-1 flex flex-col min-w-0">
          <main className="flex-1 pb-20 md:pb-0">
            <AppErrorBoundary>
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/import" element={<ImportPage />} />
                <Route path="/analysis" element={<AnalysisPage />} />
                <Route path="/analysis/session/:sessionId" element={<SessionAnalysisPage />} />
                <Route path="/review" element={<ReviewPage />} />
                <Route path="/report" element={<GameReportPage />} />
                <Route path="/report/:gameId" element={<GameReportPage />} />
                <Route path="/drills" element={<DrillsPage />} />
                <Route path="/openings" element={<OpeningsPage />} />
                <Route path="/live" element={<LiveChessPage />} />
                <Route path="/player" element={<PlayerPage />} />
                <Route path="/players" element={<PlayerPage />} />
                <Route path="/player/:playerId" element={<PlayerPage />} />
                <Route path="/players/:playerId" element={<PlayerPage />} />
                <Route path="/compare" element={<ComparePage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/about" element={<AboutPage />} />
                <Route path="/guide" element={<AboutPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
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
