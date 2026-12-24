import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { EngineDiagnostics, EngineSettings } from '../types/chess';
import { StorageUsageSummary } from '../types/playerIntelligence';
import {
  storageService,
  DEFAULT_SETTINGS,
  localStorageRepository,
  BackupImportMode,
  BackupPreviewSummary,
} from '../storage/indexedDb';
import { soundService } from '../services/soundService';
import { engineClient } from '../engine/engineClient';
import { HUMAN_SKILL_PRESETS, maiaHumanService, MAIA_RATING_SCALE_NOTE } from '../human/maiaService';
import {
  applyThemeMode,
  getStoredThemeMode,
  subscribeThemeChange,
  ThemeMode,
} from '../utils/themeManager';
import {
  AnimationSpeed,
  BOARD_THEMES,
  BoardThemeId,
  PIECE_SET_CATALOG,
  PieceStyleId,
  preloadPieceSet,
  saveAppearancePreferences,
} from '../utils/appearancePreferences';
import { ChessPiece, PieceType } from '../components/ChessBoard/ChessPieces';
import {
  Settings as SettingsIcon,
  HardDrive,
  Download,
  Upload,
  Trash2,
  Save,
  CheckCircle,
  AlertTriangle,
  Cpu,
  Brain,
  Palette,
  Volume2,
  Sliders,
  Sun,
  Moon,
  Monitor,
  ExternalLink,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  PrimaryProfile,
  PreferredLanguage,
  getPrimaryProfile,
  loadSavedProfiles,
  switchPrimaryProfile,
  disconnectPrimaryProfile,
  removeProfile,
  updatePrimaryProfileMeta,
  upsertPrimaryProfile,
  subscribePrimaryProfile,
} from '../services/primaryProfileService';

type SettingsSectionId = 'profiles' | 'appearance' | 'engine' | 'human' | 'training' | 'storage' | 'advanced';

const PREVIEW_TYPES: PieceType[] = ['k', 'q', 'r', 'b', 'n', 'p'];

export const SettingsPage: React.FC = () => {
  const [settings, setSettings] = useState<EngineSettings>(DEFAULT_SETTINGS);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredThemeMode());
  const [activeSection, setActiveSection] = useState<'all' | SettingsSectionId>('all');
  const [gamesCount, setGamesCount] = useState(0);
  const [resultsCount, setResultsCount] = useState(0);
  const [storageSummary, setStorageSummary] = useState<StorageUsageSummary | null>(null);
  const [migrationMsg, setMigrationMsg] = useState('');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [diagnostics, setDiagnostics] = useState<EngineDiagnostics>(() => engineClient.getDiagnostics());
  const [maiaStatusMsg, setMaiaStatusMsg] = useState<string>(maiaHumanService.getProgress().message);
  const [actionBanner, setActionBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const userDirtyRef = useRef(false);
  const [pendingBackupRestore, setPendingBackupRestore] = useState<{
    filename: string;
    rawJson: string;
    preview: BackupPreviewSummary;
    confirmReplaceStep: boolean;
    isRestoring: boolean;
  } | null>(null);
  const pendingBackupRestoreRef = useRef(pendingBackupRestore);
  pendingBackupRestoreRef.current = pendingBackupRestore;

  const [primaryProfile, setPrimaryProfile] = useState<PrimaryProfile | null>(() => getPrimaryProfile());
  const [savedProfiles, setSavedProfiles] = useState<PrimaryProfile[]>(() => loadSavedProfiles());
  const [newProfilePlatform, setNewProfilePlatform] = useState<'chesscom' | 'lichess'>('chesscom');
  const [newProfileUsername, setNewProfileUsername] = useState('');

  useEffect(() => {
    void loadSettingsAndStats();
    const unsubMaia = maiaHumanService.onProgress((p) => setMaiaStatusMsg(p.message));
    const unsubTheme = subscribeThemeChange(({ mode }) => setThemeMode(mode));
    const unsubProfile = subscribePrimaryProfile((p) => {
      setPrimaryProfile(p);
      setSavedProfiles(loadSavedProfiles());
    });
    return () => {
      unsubMaia();
      unsubTheme();
      unsubProfile();
    };
  }, []);

  const loadSettingsAndStats = async (forceOverwrite = false) => {
    const s = await storageService.getSettings();
    if (forceOverwrite || !userDirtyRef.current) {
      setSettings(s);
      if (s.themeMode) setThemeMode(s.themeMode);
    }
    setSettingsLoaded(true);
    const [games, results, usage] = await Promise.all([
      storageService.getAllGames(),
      storageService.getAllAnalysisResults(),
      storageService.getStorageUsageSummary(),
    ]);
    setGamesCount(games.length);
    setResultsCount(results.length);
    setStorageSummary(usage);
  };

  const applyThemeImmediate = (mode: ThemeMode) => {
    setThemeMode(mode);
    applyThemeMode(mode, true);
    const next = { ...settings, themeMode: mode };
    setSettings(next);
    void storageService.saveSettings({ themeMode: mode });
  };

  const updateAppearanceField = <K extends keyof EngineSettings>(key: K, value: EngineSettings[K]) => {
    const next = { ...settings, [key]: value };
    setSettings(next);
    if (key === 'pieceStyle' && typeof value === 'string') {
      preloadPieceSet(value as PieceStyleId);
      saveAppearancePreferences({ pieceStyle: value as PieceStyleId });
    } else if (key === 'boardTheme' && typeof value === 'string') {
      saveAppearancePreferences({ boardTheme: value as BoardThemeId });
    } else if (key === 'showCoordinates') {
      saveAppearancePreferences({ showCoordinates: Boolean(value) });
    } else if (key === 'animationSpeed') {
      saveAppearancePreferences({ animationSpeed: value as AnimationSpeed });
    } else if (key === 'showLegalMoveMarkers') {
      saveAppearancePreferences({ showLegalMoveMarkers: Boolean(value) });
    } else if (key === 'showLastMoveHighlight') {
      saveAppearancePreferences({ showLastMoveHighlight: Boolean(value) });
    }
    void storageService.saveSettings({ [key]: value });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    userDirtyRef.current = false;
    const toSave: EngineSettings = {
      ...settings,
      themeMode,
    };
    await storageService.saveSettings(toSave);
    soundService.setEnabled(toSave.soundEnabled !== false);
    await engineClient.configureVariant(toSave.engineVariant || 'auto', {
      targetDepth: toSave.depth,
    });
    setDiagnostics(engineClient.getDiagnostics());
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 2500);
  };

  const handleProbeEngine = async () => {
    try {
      setActionBanner(null);
      await engineClient.configureVariant(settings.engineVariant || 'auto', {
        targetDepth: settings.depth,
      });
      await engineClient.init();
      engineClient.applySettings(settings.threads, settings.hashMb);
      setDiagnostics(engineClient.getDiagnostics());
      setActionBanner({ type: 'success', text: 'Stockfish engine initialized and ready.' });
    } catch (err: any) {
      setDiagnostics(engineClient.getDiagnostics());
      setActionBanner({ type: 'error', text: `Engine probe warning: ${err?.message || err}` });
    }
  };

  const handleUnloadMaia = async () => {
    await maiaHumanService.clearCacheAndUnload();
    setMaiaStatusMsg('Maia-3 session unloaded from browser memory.');
  };

  const handleMigrateSummaries = async () => {
    const res = await storageService.migrateExistingResultsToSummaries();
    const usage = await storageService.getStorageUsageSummary();
    setStorageSummary(usage);
    setMigrationMsg(`Migrated ${res.migratedCount} game analysis record(s) into permanent player summaries.`);
  };

  const handleExportBackup = async () => {
    const jsonStr = await storageService.exportAllData();
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chess_analytics_backup_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCancelBackupRestore = () => {
    setPendingBackupRestore(null);
    setBackupNotice('Backup restore cancelled. No local data or settings were modified.');
  };

  useEffect(() => {
    const onKeyDown = (evt: KeyboardEvent) => {
      const current = pendingBackupRestoreRef.current;
      if (evt.key === 'Escape' && current && !current.isRestoring) {
        evt.preventDefault();
        setPendingBackupRestore(null);
        setBackupNotice('Backup restore cancelled. No local data or settings were modified.');
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBackupNotice(null);
    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const text = String(evt.target?.result ?? '');
        const preview = await storageService.previewBackupData(text);
        if (!preview.valid) {
          setActionBanner({ type: 'error', text: preview.error || 'Invalid backup JSON file.' });
          return;
        }
        setPendingBackupRestore({
          filename: file.name,
          rawJson: text,
          preview,
          confirmReplaceStep: false,
          isRestoring: false,
        });
      } catch (err: any) {
        setActionBanner({ type: 'error', text: `Failed to inspect backup: ${err?.message || err}` });
      }
    };
    reader.readAsText(file);
  };

  const handleExecuteBackupRestore = async (mode: BackupImportMode) => {
    if (!pendingBackupRestore || pendingBackupRestore.isRestoring) return;
    setPendingBackupRestore((prev) => (prev ? { ...prev, isRestoring: true } : null));
    try {
      const res = await storageService.importData(pendingBackupRestore.rawJson, mode);
      const loaded = await storageService.getSettings();
      soundService.setEnabled(loaded.soundEnabled !== false);
      userDirtyRef.current = false;
      setSettings(loaded);
      if (loaded.themeMode) {
        setThemeMode(loaded.themeMode);
        applyThemeMode(loaded.themeMode, true);
      }
      await loadSettingsAndStats(true);
      setPendingBackupRestore(null);
      setBackupNotice(null);
      setActionBanner({
        type: 'success',
        text: `Backup restored (${mode === 'replace' ? 'Replace' : 'Merge'}): ${res.gamesImported} game(s), ${res.resultsImported} analysis result(s)${
          res.settingsRestored ? ', and settings restored' : ''
        }.`,
      });
    } catch (err: any) {
      setPendingBackupRestore((prev) => (prev ? { ...prev, isRestoring: false } : null));
      setActionBanner({ type: 'error', text: `Failed to import backup: ${err?.message || err}` });
    }
  };

  const handleClearAll = async () => {
    await storageService.clearAllData();
    userDirtyRef.current = false;
    setConfirmClearOpen(false);
    await loadSettingsAndStats(true);
  };

  const showSection = (id: SettingsSectionId) => activeSection === 'all' || activeSection === id;

  const activePieceStyle: PieceStyleId = settings.pieceStyle || 'chessnut';
  const activeBoardTheme: BoardThemeId = settings.boardTheme || 'green';

  return (
    <div
      data-settings-loaded={settingsLoaded ? 'true' : 'false'}
      className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6"
    >
      {/* Header */}
      <div className="border-b border-edge pb-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight flex items-center gap-2.5">
              <SettingsIcon className="h-7 w-7 text-accent shrink-0" />
              <span>Settings</span>
            </h1>
            <p className="text-sm text-ink-secondary mt-1">
              Customize themes, board &amp; piece artwork, engine depth, Maia-3 forecasts, and local storage.
            </p>
          </div>
          {saveSuccess && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface-selected border border-accent text-accent text-xs font-bold">
              <CheckCircle className="h-4 w-4" />
              Settings saved
            </span>
          )}
        </div>

        {actionBanner && (
          <div
            role={actionBanner.type === 'error' ? 'alert' : 'status'}
            className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
              actionBanner.type === 'error'
                ? 'bg-danger/10 border-danger/40 text-danger'
                : 'bg-surface-selected border-accent/40 text-accent'
            }`}
          >
            <span>{actionBanner.text}</span>
            <button
              type="button"
              onClick={() => setActionBanner(null)}
              className="text-xs opacity-70 hover:opacity-100 px-1.5 cursor-pointer"
              aria-label="Dismiss message"
            >
              ×
            </button>
          </div>
        )}

        {/* Category Filter Strip */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {(
            [
              ['all', 'All Categories'],
              ['profiles', 'Profiles'],
              ['appearance', 'Appearance'],
              ['engine', 'Analysis Engine'],
              ['human', 'Human Analysis'],
              ['training', 'Training & Sound'],
              ['storage', 'Data & Storage'],
              ['advanced', 'Advanced'],
            ] as Array<['all' | SettingsSectionId, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveSection(id)}
              className={`px-3 py-1.5 rounded-xl border font-semibold transition-colors cursor-pointer ${
                activeSection === id
                  ? 'bg-accent border-accent text-accent-fg'
                  : 'bg-surface border-edge text-ink-secondary hover:bg-surface-hover hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {/* 0. PLAYER PROFILES SECTION */}
        {showSection('profiles') && (
          <section
            aria-labelledby="settings-profiles-heading"
            data-testid="settings-profiles-section"
            className="bg-surface border border-edge rounded-2xl p-5 sm:p-6 space-y-5"
          >
            <div className="flex items-center justify-between gap-2 border-b border-edge pb-3">
              <div className="flex items-center gap-2.5">
                <UserCheck className="h-5 w-5 text-accent" />
                <div>
                  <h2 id="settings-profiles-heading" className="text-lg font-bold text-ink">
                    Primary Profile &amp; Accounts
                  </h2>
                  <p className="text-xs text-ink-secondary">
                    Switch between locally saved profiles, change coach language, or disconnect.
                  </p>
                </div>
              </div>
              {primaryProfile && (
                <button
                  type="button"
                  onClick={() => {
                    disconnectPrimaryProfile();
                    setActionBanner({ type: 'success', text: 'Disconnected primary profile.' });
                  }}
                  className="px-3 py-1.5 rounded-lg border border-edge bg-surface-subtle hover:bg-surface-hover text-xs font-semibold text-ink-secondary cursor-pointer"
                >
                  Disconnect
                </button>
              )}
            </div>

            {primaryProfile ? (
              <div className="p-3.5 rounded-xl bg-surface-selected border border-accent/30 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-ink">
                    {primaryProfile.username}{' '}
                    <span className="ml-1.5 px-2 py-0.5 rounded bg-surface text-xs font-medium text-ink-secondary uppercase">
                      {primaryProfile.platform}
                    </span>
                  </div>
                  <div className="text-xs text-ink-muted mt-0.5">
                    Active primary profile · Language: {primaryProfile.language === 'hi' ? 'हिन्दी' : 'English'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {(['en', 'hi'] as PreferredLanguage[]).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => updatePrimaryProfileMeta({ language: lang })}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                        primaryProfile.language === lang
                          ? 'bg-accent border-accent text-accent-fg'
                          : 'bg-surface border-edge text-ink-secondary hover:text-ink'
                      }`}
                    >
                      {lang === 'en' ? 'English' : 'हिन्दी'}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-ink-muted">
                No active primary profile. Connect an account below or switch to a saved profile.
              </p>
            )}

            {savedProfiles.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-ink-secondary uppercase tracking-wider">
                  Saved Profiles ({savedProfiles.length})
                </div>
                <div className="divide-y divide-edge rounded-xl border border-edge bg-surface-subtle overflow-hidden">
                  {savedProfiles.map((prof) => (
                    <div key={prof.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-ink truncate">
                          {prof.username}
                          <span className="ml-2 text-xs font-normal text-ink-muted uppercase">{prof.platform}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {!prof.isPrimary && (
                          <button
                            type="button"
                            onClick={() => {
                              switchPrimaryProfile(prof.id);
                              setActionBanner({ type: 'success', text: `Switched primary profile to ${prof.username}.` });
                            }}
                            className="px-2.5 py-1 rounded-lg bg-accent text-accent-fg text-xs font-semibold cursor-pointer"
                          >
                            Switch
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeProfile(prof.id)}
                          aria-label={`Remove ${prof.username}`}
                          className="p-1.5 rounded-lg text-ink-muted hover:text-rose-400 hover:bg-surface-hover cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <select
                aria-label="New profile platform"
                value={newProfilePlatform}
                onChange={(e) => setNewProfilePlatform(e.target.value as 'chesscom' | 'lichess')}
                className="px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-sm text-ink"
              >
                <option value="chesscom">Chess.com</option>
                <option value="lichess">Lichess</option>
              </select>
              <input
                type="text"
                value={newProfileUsername}
                onChange={(e) => setNewProfileUsername(e.target.value)}
                placeholder="Username..."
                aria-label="New profile username"
                className="flex-1 min-w-[160px] px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-sm text-ink"
              />
              <button
                type="button"
                onClick={() => {
                  const clean = newProfileUsername.trim();
                  if (!clean) return;
                  upsertPrimaryProfile({
                    platform: newProfilePlatform,
                    username: clean,
                    language: primaryProfile?.language || 'en',
                  });
                  setNewProfileUsername('');
                  setActionBanner({ type: 'success', text: `Connected ${clean} (${newProfilePlatform}).` });
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-accent text-accent-fg text-xs font-semibold cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Add &amp; Set Primary</span>
              </button>
            </div>
          </section>
        )}

        {/* 1. APPEARANCE SECTION */}
        {showSection('appearance') && (
          <section
            aria-labelledby="settings-appearance-heading"
            className="bg-surface border border-edge rounded-2xl p-5 sm:p-6 space-y-6"
          >
            <div className="flex items-center gap-2.5 border-b border-edge pb-3">
              <Palette className="h-5 w-5 text-accent" />
              <div>
                <h2 id="settings-appearance-heading" className="text-lg font-bold text-ink">
                  Appearance &amp; Chessboard
                </h2>
                <p className="text-xs text-ink-secondary">
                  Theme mode applies immediately without affecting board square contrast or saved data.
                </p>
              </div>
            </div>

            {/* Application Theme: Dark / Light / System */}
            <div className="space-y-2">
              <label className="text-sm font-bold text-ink block">Application Theme</label>
              <div className="grid grid-cols-3 gap-2.5">
                {(
                  [
                    { id: 'dark', label: 'Dark Charcoal', desc: 'Restful #262522 charcoal canvas', icon: Moon },
                    { id: 'light', label: 'Light Day', desc: 'Clean #F1F0EC high-contrast surface', icon: Sun },
                    { id: 'system', label: 'System Auto', desc: 'Matches OS appearance preference', icon: Monitor },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = themeMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => applyThemeImmediate(item.id)}
                      className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-surface-selected border-accent text-ink'
                          : 'bg-surface-subtle border-edge text-ink-secondary hover:bg-surface-hover hover:text-ink'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-bold text-sm">
                        <Icon className={`h-4 w-4 ${active ? 'text-accent' : ''}`} />
                        <span>{item.label}</span>
                      </div>
                      <span className="text-xs text-ink-muted block mt-1">{item.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Board Theme Swatches */}
            <div className="space-y-2">
              <label className="text-sm font-bold text-ink block">Board Style</label>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {Object.values(BOARD_THEMES).map((b) => {
                  const active = activeBoardTheme === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => updateAppearanceField('boardTheme', b.id)}
                      className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-surface-selected border-accent ring-1 ring-accent'
                          : 'bg-surface-subtle border-edge hover:bg-surface-hover'
                      }`}
                    >
                      <div className="grid grid-cols-2 w-full h-10 rounded-lg overflow-hidden border border-edge mb-2">
                        <span style={{ backgroundColor: b.lightHex }} />
                        <span style={{ backgroundColor: b.darkHex }} />
                        <span style={{ backgroundColor: b.darkHex }} />
                        <span style={{ backgroundColor: b.lightHex }} />
                      </div>
                      <span className="text-xs font-bold text-ink block">{b.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Chess Piece Style Selector with Visual Previews */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-sm font-bold text-ink">Chess Piece Style (All 12 Pieces)</label>
                <span className="text-xs text-ink-secondary">
                  Bundled open-source SVG sets • Default: Chessnut
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {PIECE_SET_CATALOG.map((set) => {
                  const active = activePieceStyle === set.id;
                  const activeColors = BOARD_THEMES[activeBoardTheme];
                  return (
                    <button
                      key={set.id}
                      type="button"
                      data-piece-option={set.id}
                      onClick={() => updateAppearanceField('pieceStyle', set.id)}
                      className={`p-3.5 rounded-2xl border text-left transition-colors cursor-pointer space-y-2.5 ${
                        active
                          ? 'bg-surface-selected border-accent ring-1 ring-accent'
                          : 'bg-surface-subtle border-edge hover:bg-surface-hover'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="text-sm font-bold text-ink">{set.name}</span>
                          <span className="text-xs text-ink-muted block">
                            {set.author} • {set.license}
                          </span>
                        </div>
                        {active && (
                          <span className="px-2 py-0.5 rounded-md bg-accent text-accent-fg text-xs font-bold">
                            Active
                          </span>
                        )}
                      </div>

                      {/* 2-Row Preview Strip: White (light/dark alternating squares) + Black */}
                      <div className="rounded-xl overflow-hidden border border-edge">
                        <div className="grid grid-cols-6">
                          {PREVIEW_TYPES.map((t, idx) => (
                            <div
                              key={`w-${t}`}
                              style={{ backgroundColor: idx % 2 === 0 ? activeColors.lightHex : activeColors.darkHex }}
                              className="h-9 flex items-center justify-center p-1"
                            >
                              <ChessPiece color="w" type={t} pieceSet={set.id} size={26} />
                            </div>
                          ))}
                        </div>
                        <div className="grid grid-cols-6">
                          {PREVIEW_TYPES.map((t, idx) => (
                            <div
                              key={`b-${t}`}
                              style={{ backgroundColor: idx % 2 === 1 ? activeColors.lightHex : activeColors.darkHex }}
                              className="h-9 flex items-center justify-center p-1"
                            >
                              <ChessPiece color="b" type={t} pieceSet={set.id} size={26} />
                            </div>
                          ))}
                        </div>
                      </div>

                      <p className="text-xs text-ink-secondary">{set.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Board Toggles & Animation Speed */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs pt-1">
              <label className="flex items-center justify-between p-3 rounded-xl bg-surface-subtle border border-edge cursor-pointer">
                <span className="font-semibold text-ink">Show Coordinates (a–h, 1–8)</span>
                <input
                  type="checkbox"
                  checked={settings.showCoordinates !== false}
                  onChange={(e) => updateAppearanceField('showCoordinates', e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)] cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-xl bg-surface-subtle border border-edge cursor-pointer">
                <span className="font-semibold text-ink">Legal Move Markers</span>
                <input
                  type="checkbox"
                  checked={settings.showLegalMoveMarkers !== false}
                  onChange={(e) => updateAppearanceField('showLegalMoveMarkers', e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)] cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-xl bg-surface-subtle border border-edge cursor-pointer">
                <span className="font-semibold text-ink">Last Move Highlight</span>
                <input
                  type="checkbox"
                  checked={settings.showLastMoveHighlight !== false}
                  onChange={(e) => updateAppearanceField('showLastMoveHighlight', e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)] cursor-pointer"
                />
              </label>

              <div className="p-2.5 rounded-xl bg-surface-subtle border border-edge flex items-center justify-between gap-2">
                <span className="font-semibold text-ink">Animation</span>
                <select
                  value={settings.animationSpeed || 'normal'}
                  onChange={(e) => updateAppearanceField('animationSpeed', e.target.value as AnimationSpeed)}
                  aria-label="Piece animation speed"
                  className="px-2 py-1 rounded-lg bg-surface border border-edge text-ink"
                >
                  <option value="normal">Smooth (200ms)</option>
                  <option value="fast">Fast (120ms)</option>
                  <option value="none">Instant (Off)</option>
                </select>
              </div>
            </div>
          </section>
        )}

        {/* 2. ANALYSIS ENGINE SECTION */}
        {showSection('engine') && (
          <section
            aria-labelledby="settings-engine-heading"
            className="bg-surface border border-edge rounded-2xl p-5 sm:p-6 space-y-5"
          >
            <div className="flex items-center gap-2.5 border-b border-edge pb-3">
              <Cpu className="h-5 w-5 text-accent" />
              <div>
                <h2 id="settings-engine-heading" className="text-lg font-bold text-ink">
                  Analysis Engine (Stockfish 19 NNUE)
                </h2>
                <p className="text-xs text-ink-secondary">
                  Balance evaluation precision against per-move computation speed.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <label className="text-ink font-semibold block mb-1.5 text-xs">Engine Build Variant</label>
                <select
                  value={settings.engineVariant || 'auto'}
                  onChange={(e) => setSettings({ ...settings, engineVariant: e.target.value as any })}
                  className="w-full px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink text-xs"
                >
                  <option value="auto">Auto (Lite for batches, Full for deep inspection)</option>
                  <option value="lite">Stockfish 19 Lite (~1.85 MB NNUE — Fast)</option>
                  <option value="full">Stockfish 19 Full (~94.6 MB NNUE — Maximum strength)</option>
                </select>
                <span className="text-xs text-ink-muted mt-1 block">
                  Lite initializes ~50x faster on mobile &amp; student laptops; Full matches native Stockfish 19.
                </span>
              </div>

              <div>
                <label className="text-ink font-semibold block mb-1.5 text-xs">Accuracy Formula</label>
                <select
                  value={settings.accuracyMode || 'standard'}
                  onChange={(e) => setSettings({ ...settings, accuracyMode: e.target.value as any })}
                  className="w-full px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink text-xs"
                >
                  <option value="standard">Standard (Win% Decay + Lost-Position Guard)</option>
                  <option value="balanced">Balanced (Experimental Conversion-Weighted)</option>
                  <option value="lichess">Lichess-Inspired (Volatility + Harmonic Mean)</option>
                </select>
                <span className="text-xs text-ink-muted mt-1 block">
                  Lichess-Inspired penalizes major blunders more sharply in sharp middlegames.
                </span>
              </div>

              <div>
                <label className="text-ink font-semibold block mb-1.5 text-xs">Target Depth (plies)</label>
                <input
                  type="number"
                  min={6}
                  max={22}
                  value={settings.depth}
                  onChange={(e) => {
                    userDirtyRef.current = true;
                    setSettings({ ...settings, depth: parseInt(e.target.value, 10) || 12 });
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink font-mono text-sm"
                />
                <span className="text-xs text-ink-muted mt-1 block">
                  Recommended: 10 (Quick), 12 (Balanced), 15+ (Deep).
                </span>
              </div>

              <div>
                <label className="text-ink font-semibold block mb-1.5 text-xs">Search Time Cap per Move (ms)</label>
                <input
                  type="number"
                  min={200}
                  max={10000}
                  step={100}
                  value={settings.movetimeMs || 1500}
                  onChange={(e) => setSettings({ ...settings, movetimeMs: parseInt(e.target.value, 10) || 1500 })}
                  className="w-full px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink font-mono text-sm"
                />
              </div>

              <div>
                <label className="text-ink font-semibold block mb-1.5 text-xs">Multi-PV Candidate Lines</label>
                <select
                  value={settings.multipv || 1}
                  onChange={(e) => setSettings({ ...settings, multipv: parseInt(e.target.value, 10) || 1 })}
                  className="w-full px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink text-xs"
                >
                  <option value={1}>1 Line (Fastest)</option>
                  <option value={2}>2 Candidate Lines</option>
                  <option value={3}>3 Candidate Lines (Live Explorer)</option>
                </select>
              </div>

              <div>
                <label className="text-ink font-semibold block mb-1.5 text-xs">Batch Session Time Limit</label>
                <select
                  value={settings.sessionTimeLimitMinutes}
                  onChange={(e) => setSettings({ ...settings, sessionTimeLimitMinutes: parseInt(e.target.value, 10) })}
                  className="w-full px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink text-xs"
                >
                  <option value={3}>3 Minutes</option>
                  <option value={5}>5 Minutes</option>
                  <option value={10}>10 Minutes</option>
                  <option value={15}>15 Minutes</option>
                  <option value={0}>Unlimited</option>
                </select>
              </div>

              <div>
                <label className="text-ink font-semibold block mb-1.5 text-xs">Hash Table Memory</label>
                <select
                  value={Math.min(64, settings.hashMb || 32)}
                  onChange={(e) => setSettings({ ...settings, hashMb: parseInt(e.target.value, 10) })}
                  className="w-full px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink text-xs"
                >
                  <option value={16}>16 MB (Low Memory Devices)</option>
                  <option value={32}>32 MB (Standard WASM)</option>
                  <option value={64}>64 MB (Extended Cache)</option>
                </select>
              </div>

              <div>
                <label className="text-ink font-semibold block mb-1.5 text-xs">Worker CPU Threads</label>
                <select
                  value={typeof SharedArrayBuffer !== 'undefined' ? settings.threads || 1 : 1}
                  disabled={typeof SharedArrayBuffer === 'undefined'}
                  onChange={(e) => setSettings({ ...settings, threads: parseInt(e.target.value, 10) })}
                  className="w-full px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink text-xs disabled:opacity-60"
                >
                  <option value={1}>1 Thread (Single-Threaded WASM)</option>
                  {typeof SharedArrayBuffer !== 'undefined' && (
                    <>
                      <option value={2}>2 Threads</option>
                      <option value={4}>4 Threads</option>
                    </>
                  )}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-edge">
              <button
                type="submit"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-accent-fg font-bold text-sm cursor-pointer transition-colors"
              >
                <Save className="h-4 w-4" />
                <span>Save Settings</span>
              </button>
            </div>
          </section>
        )}

        {/* 3. HUMAN ANALYSIS SECTION */}
        {showSection('human') && (
          <section
            aria-labelledby="settings-human-heading"
            className="bg-surface border border-edge rounded-2xl p-5 sm:p-6 space-y-4 text-xs"
          >
            <div className="flex items-center gap-2.5 border-b border-edge pb-3">
              <Brain className="h-5 w-5 text-purple-400" />
              <div>
                <h2 id="settings-human-heading" className="text-lg font-bold text-ink">
                  Human Move Prediction &amp; WDL
                </h2>
                <p className="text-xs text-ink-secondary">
                  Configure rating-conditioned Maia-3 intuition models and Stockfish WDL probability overlays.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-center justify-between p-3 rounded-xl bg-surface-subtle border border-edge cursor-pointer">
                <div>
                  <span className="font-bold text-ink block">Enable Maia-3 Most Human Move</span>
                  <span className="text-ink-muted">Lazy-loads local 22.6 MB ONNX model</span>
                </div>
                <input
                  type="checkbox"
                  checked={settings.humanPredictionEnabled !== false}
                  onChange={(e) => setSettings({ ...settings, humanPredictionEnabled: e.target.checked })}
                  className="h-4 w-4 accent-[var(--accent)] cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-xl bg-surface-subtle border border-edge cursor-pointer">
                <div>
                  <span className="font-bold text-ink block">UCI_ShowWDL Bar</span>
                  <span className="text-ink-muted">Show Stockfish Win / Draw / Loss bars</span>
                </div>
                <input
                  type="checkbox"
                  checked={settings.showWdl !== false}
                  onChange={(e) => setSettings({ ...settings, showWdl: e.target.checked })}
                  className="h-4 w-4 accent-[var(--accent)] cursor-pointer"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-ink font-semibold block mb-1">Skill Preset</label>
                <select
                  onChange={(e) => {
                    const preset = HUMAN_SKILL_PRESETS[e.target.value as keyof typeof HUMAN_SKILL_PRESETS];
                    if (preset) {
                      setSettings({ ...settings, humanSelfElo: preset.elo, humanOppoElo: preset.elo });
                    }
                  }}
                  defaultValue=""
                  aria-label="Human rating preset"
                  className="w-full px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink"
                >
                  <option value="">Choose rating preset...</option>
                  {Object.entries(HUMAN_SKILL_PRESETS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-ink font-semibold block mb-1">Self Rating (Lichess Elo)</label>
                <input
                  type="number"
                  min={600}
                  max={2600}
                  step={50}
                  value={settings.humanSelfElo ?? 1500}
                  onChange={(e) => setSettings({ ...settings, humanSelfElo: parseInt(e.target.value, 10) || 1500 })}
                  className="w-full px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink font-mono"
                />
              </div>
              <div>
                <label className="text-ink font-semibold block mb-1">Opponent Rating (Lichess Elo)</label>
                <input
                  type="number"
                  min={600}
                  max={2600}
                  step={50}
                  value={settings.humanOppoElo ?? 1500}
                  onChange={(e) => setSettings({ ...settings, humanOppoElo: parseInt(e.target.value, 10) || 1500 })}
                  className="w-full px-3 py-2 rounded-xl bg-surface-subtle border border-edge text-ink font-mono"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
              <span>{MAIA_RATING_SCALE_NOTE}</span>
              <button
                type="button"
                onClick={handleUnloadMaia}
                className="px-3 py-1.5 rounded-lg bg-surface-raised hover:bg-surface-hover border border-edge text-ink font-semibold cursor-pointer"
              >
                Unload Model ({maiaStatusMsg.slice(0, 28)})
              </button>
            </div>
          </section>
        )}

        {/* 4. TRAINING & SOUND SECTION */}
        {showSection('training') && (
          <section
            aria-labelledby="settings-training-heading"
            className="bg-surface border border-edge rounded-2xl p-5 sm:p-6 space-y-4 text-xs"
          >
            <div className="flex items-center gap-2.5 border-b border-edge pb-3">
              <Volume2 className="h-5 w-5 text-accent" />
              <div>
                <h2 id="settings-training-heading" className="text-lg font-bold text-ink">
                  Training &amp; Audio Feedback
                </h2>
                <p className="text-xs text-ink-secondary">
                  Control audio feedback and jump directly to drills or opening spaced repetition.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-surface-subtle border border-edge">
              <div>
                <span className="font-bold text-ink text-sm block">Synthesized Web Audio Effects</span>
                <span className="text-xs text-ink-secondary">
                  Play crisp audio feedback for piece moves, captures, checks, and puzzle answers.
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.soundEnabled !== false}
                onChange={(e) => updateAppearanceField('soundEnabled', e.target.checked)}
                aria-label="Enable Web Audio Effects"
                className="h-4 w-4 accent-[var(--accent)] cursor-pointer"
              />
            </div>

            <div className="flex flex-wrap gap-2.5">
              <Link
                to="/drills"
                className="px-3.5 py-2 rounded-xl bg-surface-subtle hover:bg-surface-hover border border-edge text-ink font-semibold inline-flex items-center gap-1.5"
              >
                <span>Open Personal Puzzle Drills</span>
                <ExternalLink className="h-3.5 w-3.5 text-accent" />
              </Link>
              <Link
                to="/openings"
                className="px-3.5 py-2 rounded-xl bg-surface-subtle hover:bg-surface-hover border border-edge text-ink font-semibold inline-flex items-center gap-1.5"
              >
                <span>Open Opening Spaced Repetition</span>
                <ExternalLink className="h-3.5 w-3.5 text-accent" />
              </Link>
            </div>
          </section>
        )}
      </form>

      {/* 5. DATA & STORAGE SECTION */}
      {showSection('storage') && (
        <section
          aria-labelledby="settings-storage-heading"
          className="bg-surface border border-edge rounded-2xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-center gap-2.5 border-b border-edge pb-3">
            <HardDrive className="h-5 w-5 text-accent" />
            <div>
              <h2 id="settings-storage-heading" className="text-lg font-bold text-ink">
                Data &amp; Local Storage
              </h2>
              <p className="text-xs text-ink-secondary">
                All data remains stored locally inside IndexedDB ({localStorageRepository.kind}). Export JSON backups
                to transfer between devices.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs bg-surface-subtle p-4 rounded-xl border border-edge">
            <div>
              <label htmlFor="settings-retention-mode" className="text-ink font-semibold block mb-1.5">Default Retention Mode</label>
              <select
                id="settings-retention-mode"
                value={settings.retentionMode || 'full'}
                onChange={(e) => {
                  const next = { ...settings, retentionMode: e.target.value as any };
                  setSettings(next);
                  void storageService.saveSettings({ retentionMode: next.retentionMode });
                }}
                className="w-full px-3 py-2 rounded-lg bg-surface border border-edge text-ink"
              >
                <option value="full">Full Game (PGNs + Move Tree + Career Summaries)</option>
                <option value="summary_only">Summary Only (Compact Career Stats Only)</option>
                <option value="temporary">Temporary Session Only</option>
              </select>
            </div>
            <div>
              <label htmlFor="settings-fair-play-user" className="text-ink font-semibold block mb-1.5">Fair Play Participant Guard (Live Chess)</label>
              <input
                id="settings-fair-play-user"
                type="text"
                aria-label="Fair Play Participant Guard Username"
                placeholder="Your Chess.com / Lichess username"
                value={settings.fairPlayUsername || ''}
                onChange={(e) => {
                  const next = { ...settings, fairPlayUsername: e.target.value };
                  setSettings(next);
                  void storageService.saveSettings({ fairPlayUsername: e.target.value });
                }}
                className="w-full px-3 py-2 rounded-lg bg-surface border border-edge text-ink"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="bg-surface-subtle p-3 rounded-xl border border-edge">
              <span className="text-ink-muted block mb-1">Stored Games</span>
              <span className="text-xl font-bold font-mono text-ink">{gamesCount}</span>
            </div>
            <div className="bg-surface-subtle p-3 rounded-xl border border-edge">
              <span className="text-ink-muted block mb-1">Detailed Analyses</span>
              <span className="text-xl font-bold font-mono text-accent">{resultsCount}</span>
            </div>
            <div className="bg-surface-subtle p-3 rounded-xl border border-edge">
              <span className="text-ink-muted block mb-1">Permanent Summaries</span>
              <span className="text-xl font-bold font-mono text-ink">
                {storageSummary?.gameSummariesCount ?? 0}
              </span>
            </div>
            <div className="bg-surface-subtle p-3 rounded-xl border border-edge">
              <span className="text-ink-muted block mb-1">Players / Snapshots</span>
              <span className="text-xl font-bold font-mono text-ink">
                {storageSummary?.playerIdentitiesCount ?? 0} / {storageSummary?.profileSnapshotsCount ?? 0}
              </span>
            </div>
          </div>

          {storageSummary?.estimatedUsageBytes !== undefined && (
            <div className="text-xs font-mono text-ink-muted">
              Browser Storage Used: {(storageSummary.estimatedUsageBytes / (1024 * 1024)).toFixed(2)} MB
              {storageSummary.estimatedQuotaBytes
                ? ` of ${(storageSummary.estimatedQuotaBytes / (1024 * 1024 * 1024)).toFixed(2)} GB quota`
                : ''}
            </div>
          )}

          {migrationMsg && (
            <div className="text-xs text-ink bg-surface-selected border border-accent/40 rounded-xl px-3 py-2">
              {migrationMsg}
            </div>
          )}

          {backupNotice && (
            <div
              role="status"
              className="text-xs text-ink bg-surface-subtle border border-edge rounded-xl px-3 py-2 flex items-center justify-between gap-2"
            >
              <span>{backupNotice}</span>
              <button
                type="button"
                onClick={() => setBackupNotice(null)}
                className="text-ink-muted hover:text-ink font-semibold cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <button
              type="button"
              onClick={handleMigrateSummaries}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-selected border border-accent/40 text-ink font-semibold cursor-pointer hover:bg-surface-hover"
            >
              <span>Backfill Permanent Summaries</span>
            </button>

            <button
              type="button"
              onClick={handleExportBackup}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-raised hover:bg-surface-hover border border-edge text-ink font-semibold cursor-pointer"
            >
              <Download className="h-4 w-4 text-accent" />
              <span>Export Database JSON</span>
            </button>

            <label className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-raised hover:bg-surface-hover border border-edge text-ink font-semibold">
              <Upload className="h-4 w-4 text-accent" />
              <span>Restore Backup JSON</span>
              <input type="file" accept=".json" onChange={handleImportBackup} className="hidden" />
            </label>

            <button
              type="button"
              onClick={() => setConfirmClearOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 font-semibold cursor-pointer"
            >
              <Trash2 className="h-4 w-4" />
              <span>Clear Local Storage</span>
            </button>
          </div>

          {confirmClearOpen && (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/40 text-xs space-y-3">
              <div className="flex items-center gap-2 text-rose-400 font-bold">
                <AlertTriangle className="h-4 w-4" />
                <span>Permanently clear all local games and analyses?</span>
              </div>
              <p className="text-ink-secondary">
                Removes {gamesCount} game(s) and {resultsCount} analysis record(s) from IndexedDB. Export a backup
                first if needed.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="px-3.5 py-1.5 rounded-lg bg-rose-600 text-white font-bold cursor-pointer"
                >
                  Yes, Clear Everything
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-surface-raised border border-edge text-ink font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* 6. ADVANCED & DIAGNOSTICS */}
      {showSection('advanced') && (
        <section
          aria-labelledby="settings-advanced-heading"
          className="bg-surface border border-edge rounded-2xl p-5 sm:p-6 space-y-4 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge pb-3">
            <div className="flex items-center gap-2">
              <Sliders className="h-5 w-5 text-accent" />
              <h2 id="settings-advanced-heading" className="text-lg font-bold text-ink">
                Advanced Engine Diagnostics &amp; Methodology
              </h2>
            </div>
            <button
              type="button"
              onClick={handleProbeEngine}
              className="px-3.5 py-1.5 rounded-xl bg-accent hover:bg-accent-hover text-accent-fg font-bold cursor-pointer"
            >
              Probe Active Engine
            </button>
          </div>

          <div className="bg-surface-subtle rounded-xl border border-edge p-3.5 space-y-2 font-mono text-xs">
            <div className="flex justify-between">
              <span className="text-ink-secondary">Active Engine Build:</span>
              <span className="text-accent font-bold">{diagnostics.engineBuild}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-secondary">Runtime Variant ID:</span>
              <span className="text-ink">{diagnostics.engineId || 'Pending init'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-secondary">NNUE Network:</span>
              <span className="text-ink">{diagnostics.nnueNetwork}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-secondary">UCI_ShowWDL:</span>
              <span className="text-ink">{diagnostics.supportsWdl ? 'Active' : 'Verify on init'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-secondary">WASM / Cross-Origin Isolation:</span>
              <span className="text-ink">
                {diagnostics.wasmSupported ? 'WASM OK' : 'ASM Fallback'} •{' '}
                {diagnostics.crossOriginIsolated ? 'Isolated' : 'Single-thread host'}
              </span>
            </div>
            {diagnostics.fallbackReason && <div className="text-amber-400">{diagnostics.fallbackReason}</div>}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-ink-secondary">
            <span>All chess piece sets include full open-source licensing and upstream attribution.</span>
            <Link to="/about" className="text-accent font-semibold hover:underline">
              View Accuracy Methodology &amp; Licenses →
            </Link>
          </div>
        </section>
      )}

      {/* Explicit Three-Action Backup Restore Dialog (CR-952) */}
      {pendingBackupRestore && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!pendingBackupRestore.isRestoring) handleCancelBackupRestore();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !pendingBackupRestore.isRestoring) {
              e.preventDefault();
              handleCancelBackupRestore();
            }
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="backup-restore-modal-title"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-surface border border-edge rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-start justify-between gap-3 border-b border-edge pb-3">
              <div>
                <h3 id="backup-restore-modal-title" className="text-base font-bold text-ink">
                  Review Backup Before Restoring
                </h3>
                <p className="text-ink-muted mt-0.5 font-mono">
                  {pendingBackupRestore.filename} • Schema v{pendingBackupRestore.preview.schemaVersion}
                  {pendingBackupRestore.preview.exportedAt
                    ? ` • Exported ${new Date(pendingBackupRestore.preview.exportedAt).toLocaleString()}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                autoFocus
                onClick={handleCancelBackupRestore}
                disabled={pendingBackupRestore.isRestoring}
                className="px-2.5 py-1 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-edge text-ink-secondary hover:text-ink font-semibold cursor-pointer disabled:opacity-50"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="bg-surface-subtle border border-edge rounded-xl p-2.5">
                <span className="text-ink-muted block">Games</span>
                <span className="text-base font-bold font-mono text-ink">
                  {pendingBackupRestore.preview.gamesCount}
                </span>
              </div>
              <div className="bg-surface-subtle border border-edge rounded-xl p-2.5">
                <span className="text-ink-muted block">Analysis Results</span>
                <span className="text-base font-bold font-mono text-accent">
                  {pendingBackupRestore.preview.analysisResultsCount}
                </span>
              </div>
              <div className="bg-surface-subtle border border-edge rounded-xl p-2.5">
                <span className="text-ink-muted block">Player Profiles</span>
                <span className="text-base font-bold font-mono text-ink">
                  {pendingBackupRestore.preview.playerIdentitiesCount}
                </span>
              </div>
              <div className="bg-surface-subtle border border-edge rounded-xl p-2.5">
                <span className="text-ink-muted block">Summaries</span>
                <span className="text-base font-bold font-mono text-ink">
                  {pendingBackupRestore.preview.gameSummariesCount}
                </span>
              </div>
            </div>

            <div className="bg-surface-subtle border border-edge rounded-xl p-3 space-y-1.5 text-ink-secondary">
              <div>
                <span className="font-semibold text-ink">Included Settings: </span>
                <span>
                  {pendingBackupRestore.preview.includesSettings
                    ? `${Object.keys(pendingBackupRestore.preview.sanitizedSettings).length} validated setting(s)`
                    : 'None'}
                </span>
              </div>
              <div>
                <span className="font-semibold text-ink">Included Training Data: </span>
                <span>
                  {pendingBackupRestore.preview.includesTrainingData
                    ? `${pendingBackupRestore.preview.puzzleProgressCount} puzzle progress, ${pendingBackupRestore.preview.repertoiresCount} repertoire(s), ${pendingBackupRestore.preview.openingMasteryCount} opening mastery record(s)`
                    : 'None'}
                </span>
              </div>
              <div>
                <span className="font-semibold text-ink">Existing Conflicts / Overwrites: </span>
                <span>
                  {pendingBackupRestore.preview.duplicateGamesCount} matching game(s),{' '}
                  {pendingBackupRestore.preview.conflictingResultsCount} analysis record(s),{' '}
                  {pendingBackupRestore.preview.conflictingIdentitiesCount} profile(s)
                </span>
              </div>
            </div>

            {pendingBackupRestore.preview.settingsConflicts.length > 0 && (
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 space-y-1.5">
                <div className="font-bold text-amber-300">Settings Differences Detected</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono text-[11px] text-ink-secondary">
                  {pendingBackupRestore.preview.settingsConflicts.map((c) => (
                    <div key={c.key} className="bg-surface border border-edge rounded px-2 py-1">
                      <span className="text-ink font-semibold">{c.label}:</span> {String(c.current)} →{' '}
                      <span className="text-accent font-bold">{String(c.incoming)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {pendingBackupRestore.preview.warnings.length > 0 && (
              <div className="text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2 space-y-0.5">
                {pendingBackupRestore.preview.warnings.map((w, idx) => (
                  <div key={idx}>{w}</div>
                ))}
              </div>
            )}

            {!pendingBackupRestore.confirmReplaceStep ? (
              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-edge">
                <button
                  type="button"
                  onClick={handleCancelBackupRestore}
                  disabled={pendingBackupRestore.isRestoring}
                  className="px-4 py-2 rounded-xl bg-surface-subtle hover:bg-surface-hover border border-edge text-ink font-semibold cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleExecuteBackupRestore('merge')}
                  disabled={pendingBackupRestore.isRestoring}
                  className="px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-accent-fg font-bold cursor-pointer disabled:opacity-50"
                >
                  Merge Backup
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPendingBackupRestore((prev) => (prev ? { ...prev, confirmReplaceStep: true } : null))
                  }
                  disabled={pendingBackupRestore.isRestoring}
                  className="px-4 py-2 rounded-xl bg-rose-600/90 hover:bg-rose-600 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  Replace Existing Data
                </button>
              </div>
            ) : (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/40 space-y-3">
                <div className="flex items-center gap-2 text-rose-400 font-bold">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>Confirm Complete Database Replacement?</span>
                </div>
                <p className="text-ink-secondary">
                  Replacing clears all {gamesCount} existing game(s), {resultsCount} analysis record(s), and
                  training data before restoring from <span className="font-mono text-ink">{pendingBackupRestore.filename}</span>.
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleExportBackup}
                    disabled={pendingBackupRestore.isRestoring}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-raised border border-edge text-ink font-semibold cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 text-accent" />
                    <span>Download Current Backup First</span>
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setPendingBackupRestore((prev) => (prev ? { ...prev, confirmReplaceStep: false } : null))
                      }
                      disabled={pendingBackupRestore.isRestoring}
                      className="px-3 py-1.5 rounded-lg bg-surface-subtle border border-edge text-ink font-semibold cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      onClick={handleCancelBackupRestore}
                      disabled={pendingBackupRestore.isRestoring}
                      className="px-3 py-1.5 rounded-lg bg-surface-subtle border border-edge text-ink font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExecuteBackupRestore('replace')}
                      disabled={pendingBackupRestore.isRestoring}
                      className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer disabled:opacity-50"
                    >
                      {pendingBackupRestore.isRestoring ? 'Restoring...' : 'Confirm Replace All Data'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
