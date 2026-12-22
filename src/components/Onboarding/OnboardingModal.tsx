import React, { useState } from 'react';
import { Globe, Sparkles, UserCheck, AlertCircle, CheckCircle2 } from 'lucide-react';
import { ChessComImporter } from '../../services/chessComImporter';
import { LichessImporter } from '../../services/lichessImporter';
import {
  PreferredLanguage,
  PrimaryProfile,
  markOnboardingCompleted,
  upsertPrimaryProfile,
} from '../../services/primaryProfileService';

interface OnboardingModalProps {
  onComplete: (profile: PrimaryProfile | null, startAutoAnalysis: boolean) => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({ onComplete }) => {
  const [platform, setPlatform] = useState<'chesscom' | 'lichess' | 'guest'>('chesscom');
  const [username, setUsername] = useState('');
  const [language, setLanguage] = useState<PreferredLanguage>('en');
  const [validating, setValidating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verifiedNote, setVerifiedNote] = useState<string | null>(null);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setVerifiedNote(null);

    if (platform === 'guest') {
      const guest = upsertPrimaryProfile({
        platform: 'guest',
        username: 'Guest',
        language,
        autoSyncOnOpen: false,
        autoAnalyseNewGames: false,
      });
      onComplete(guest, false);
      return;
    }

    const clean = username.trim();
    if (!clean) {
      setError('Please enter your chess username or choose Continue as Guest.');
      return;
    }

    setValidating(true);
    try {
      if (platform === 'chesscom') {
        const prof = await ChessComImporter.getProfile(clean);
        setVerifiedNote(`Found Chess.com account: ${prof.username}`);
        const saved = upsertPrimaryProfile({
          platform: 'chesscom',
          username: prof.username || clean,
          language,
          autoSyncOnOpen: true,
          autoAnalyseNewGames: true,
          defaultSyncLimit: 50,
        });
        onComplete(saved, true);
      } else {
        const user = await LichessImporter.getUser(clean);
        setVerifiedNote(`Found Lichess account: ${user.username}`);
        const saved = upsertPrimaryProfile({
          platform: 'lichess',
          username: user.username || clean,
          language,
          autoSyncOnOpen: true,
          autoAnalyseNewGames: true,
          defaultSyncLimit: 50,
        });
        onComplete(saved, true);
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not verify username. Check spelling or continue as Guest.'
      );
    } finally {
      setValidating(false);
    }
  };

  const handleGuest = () => {
    markOnboardingCompleted();
    const guest = upsertPrimaryProfile({
      platform: 'guest',
      username: 'Guest',
      language,
      autoSyncOnOpen: false,
      autoAnalyseNewGames: false,
    });
    onComplete(guest, false);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      data-testid="onboarding-modal"
    >
      <form
        onSubmit={handleConnect}
        className="w-full max-w-md bg-surface border border-edge rounded-2xl p-6 space-y-5 shadow-2xl"
      >
        <div className="space-y-1.5 text-center">
          <div className="w-11 h-11 rounded-2xl bg-surface-selected border border-accent/30 flex items-center justify-center mx-auto">
            <Sparkles className="w-5 h-5 text-accent" />
          </div>
          <h2 id="onboarding-title" className="text-xl font-bold text-ink tracking-tight">
            Welcome to Chess Review
          </h2>
          <p className="text-sm text-ink-secondary">
            Let&apos;s personalize your chess experience.
          </p>
        </div>

        {/* Platform */}
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Chess Platform
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'chesscom', label: 'Chess.com' },
                { id: 'lichess', label: 'Lichess' },
                { id: 'guest', label: 'No Account' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setPlatform(opt.id);
                  setError(null);
                }}
                className={`py-2.5 px-2 min-h-[44px] rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                  platform === opt.id
                    ? 'bg-surface-selected border-accent text-accent'
                    : 'bg-app border-edge text-ink-secondary hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Username */}
        {platform !== 'guest' && (
          <div className="space-y-1.5">
            <label htmlFor="onboarding-username" className="block text-xs font-semibold uppercase tracking-wider text-ink-muted">
              {platform === 'chesscom' ? 'Chess.com Username' : 'Lichess Username'}
            </label>
            <div className="relative">
              <Globe className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="onboarding-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={platform === 'chesscom' ? 'e.g. HariAcharyaKhatri' : 'e.g. DrNykterstein'}
                className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl bg-app border border-edge text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
              />
            </div>
            <p className="text-[11px] text-ink-muted">
              Public API only — we never ask for your password.
            </p>
          </div>
        )}

        {/* Language */}
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Preferred Language
          </label>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'en', label: 'English' },
                { id: 'hi', label: 'हिन्दी (Hindi)' },
              ] as const
            ).map((lang) => (
              <button
                key={lang.id}
                type="button"
                onClick={() => setLanguage(lang.id)}
                className={`py-2.5 px-3 min-h-[44px] rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                  language === lang.id
                    ? 'bg-surface-selected border-accent text-accent'
                    : 'bg-app border-edge text-ink-secondary hover:text-ink'
                }`}
              >
                {lang.label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-danger/10 border border-danger/30 text-xs text-danger flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {verifiedNote && (
          <div className="p-3 rounded-xl bg-surface-selected border border-accent/40 text-xs text-accent flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{verifiedNote}</span>
          </div>
        )}

        <div className="space-y-2 pt-1">
          <button
            type="submit"
            disabled={validating}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 min-h-[48px] rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-fg text-sm font-bold cursor-pointer"
          >
            <UserCheck className="w-4 h-4" />
            <span>{validating ? 'Verifying account…' : 'Connect & Start Analysis'}</span>
          </button>
          <button
            type="button"
            onClick={handleGuest}
            className="w-full py-2.5 min-h-[44px] rounded-xl bg-surface-subtle border border-edge hover:bg-surface-hover text-xs sm:text-sm font-medium text-ink-secondary cursor-pointer"
          >
            Continue as Guest
          </button>
        </div>
      </form>
    </div>
  );
};
