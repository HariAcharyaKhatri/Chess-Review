import React, { useState, useEffect } from 'react';
import { EngineDiagnostics, EngineSettings } from '../types/chess';
import { StorageUsageSummary } from '../types/playerIntelligence';
import { storageService, DEFAULT_SETTINGS, localStorageRepository } from '../storage/indexedDb';
import { soundService } from '../services/soundService';
import { engineClient } from '../engine/engineClient';
import { maiaHumanService, MAIA_RATING_SCALE_NOTE } from '../human/maiaService';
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
} from 'lucide-react';

export const SettingsPage: React.FC = () => {
  const [settings, setSettings] = useState<EngineSettings>(DEFAULT_SETTINGS);
  const [gamesCount, setGamesCount] = useState(0);
  const [resultsCount, setResultsCount] = useState(0);
  const [storageSummary, setStorageSummary] = useState<StorageUsageSummary | null>(null);
  const [migrationMsg, setMigrationMsg] = useState('');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [diagnostics, setDiagnostics] = useState<EngineDiagnostics>(() => engineClient.getDiagnostics());
  const [maiaStatusMsg, setMaiaStatusMsg] = useState<string>(maiaHumanService.getProgress().message);

  useEffect(() => {
    loadSettingsAndStats();
    const unsubMaia = maiaHumanService.onProgress((p) => setMaiaStatusMsg(p.message));
    return () => {
      unsubMaia();
    };
  }, []);

  const loadSettingsAndStats = async () => {
    const s = await storageService.getSettings();
    setSettings(s);
    const games = await storageService.getAllGames();
    setGamesCount(games.length);
    const results = await storageService.getAllAnalysisResults();
    setResultsCount(results.length);
    const usage = await storageService.getStorageUsageSummary();
    setStorageSummary(usage);
  };

  const handleMigrateSummaries = async () => {
    const res = await storageService.migrateExistingResultsToSummaries();
    const usage = await storageService.getStorageUsageSummary();
    setStorageSummary(usage);
    setMigrationMsg(`Migrated ${res.migratedCount} game analysis record(s) into permanent player summaries.`);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await storageService.saveSettings(settings);
    await engineClient.configureVariant(settings.engineVariant || 'auto', {
      targetDepth: settings.depth,
    });
    setDiagnostics(engineClient.getDiagnostics());
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 2500);
  };

  const handleProbeEngine = async () => {
    try {
      await engineClient.configureVariant(settings.engineVariant || 'auto', {
        targetDepth: settings.depth,
      });
      await engineClient.init();
      engineClient.applySettings(settings.threads, settings.hashMb);
      setDiagnostics(engineClient.getDiagnostics());
    } catch (err: any) {
      setDiagnostics(engineClient.getDiagnostics());
      alert('Engine probe warning: ' + (err?.message || err));
    }
  };

  const handleUnloadMaia = async () => {
    await maiaHumanService.clearCacheAndUnload();
    setMaiaStatusMsg('Maia-3 session unloaded from browser memory.');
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

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const text = evt.target?.result as string;
        const replaceExisting =
          gamesCount > 0
            ? window.confirm(
                'Replace all existing games & analyses with this backup?\n\nClick OK to Replace, or Cancel to Merge with existing data.'
              )
            : false;
        const res = await storageService.importData(text, replaceExisting ? 'replace' : 'merge');
        const loaded = await storageService.getSettings();
        soundService.setEnabled(loaded.soundEnabled !== false);
        setSettings(loaded);
        await loadSettingsAndStats();
        alert(
          `Backup restored (${replaceExisting ? 'Replace' : 'Merge'}): ${res.gamesImported} game(s), ${res.resultsImported} analysis result(s)${
            res.settingsRestored ? ', and engine/app settings restored' : ''
          }.`
        );
      } catch (err: any) {
        alert('Failed to import backup: ' + err.message);
      }
    };
    reader.readAsText(file);
  };

  const handleClearAll = async () => {
    await storageService.clearAllData();
    setConfirmClearOpen(false);
    await loadSettingsAndStats();
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Title */}
      <div className="border-b border-slate-800 pb-5">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight flex items-center gap-2.5">
          <SettingsIcon className="h-7 w-7 text-emerald-400" />
          <span>Application &amp; Engine Settings</span>
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Tune the local Stockfish engine budget, personalize board aesthetics, and manage IndexedDB storage.
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {/* Engine Settings Box */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-md space-y-5">
          <h2 className="text-base font-bold text-white border-b border-slate-800 pb-3">
            Engine Analysis Configuration
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            {/* Engine Variant */}
            <div>
              <label className="text-slate-300 font-semibold block mb-1.5">
                Stockfish 19 NNUE Variant
              </label>
              <select
                value={settings.engineVariant || 'auto'}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    engineVariant: e.target.value as any,
                  })
                }
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-200 text-xs focus:outline-none focus:border-emerald-500"
              >
                <option value="auto">Auto (Lite for speed/batch, Full when heavy)</option>
                <option value="lite">Stockfish 19 Lite (~1.85 MB NNUE — Fast)</option>
                <option value="full">Stockfish 19 Full (~94.6 MB Large NNUE — Strongest)</option>
              </select>
              <span className="text-[11px] text-slate-500 mt-1 block">
                Full engine matches native Stockfish 19 (100% parity); Lite loads ~50x faster.
              </span>
            </div>

            {/* Accuracy Mode */}
            <div>
              <label className="text-slate-300 font-semibold block mb-1.5">
                Accuracy Aggregation Formula
              </label>
              <select
                value={settings.accuracyMode || 'standard'}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    accuracyMode: e.target.value as any,
                  })
                }
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-200 text-xs focus:outline-none focus:border-emerald-500"
              >
                <option value="standard">Standard (Win% Decay + Lost Guard)</option>
                <option value="balanced">Balanced (Phase 5 Conversion-Calibrated)</option>
                <option value="lichess">Lichess-Inspired (Volatility-Weighted + Harmonic Mean)</option>
              </select>
              <span className="text-[11px] text-slate-500 mt-1 block">
                Lichess mode weights sharp positions more heavily and penalizes major blunders.
              </span>
            </div>

            {/* Search Depth */}
            <div>
              <label className="text-slate-300 font-semibold block mb-1.5">
                Default Target Depth (plies)
              </label>
              <input
                type="number"
                min={6}
                max={22}
                value={settings.depth}
                onChange={(e) =>
                  setSettings({ ...settings, depth: parseInt(e.target.value, 10) || 12 })
                }
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-100 font-mono text-sm focus:outline-none focus:border-emerald-500"
              />
              <span className="text-[11px] text-slate-500 mt-1 block">
                Recommended: 10 (Fast), 12 (Balanced), 15 (Deep).
              </span>
            </div>

            {/* Move Time Budget */}
            <div>
              <label className="text-slate-300 font-semibold block mb-1.5">
                Move Search Time Cap (ms)
              </label>
              <input
                type="number"
                min={200}
                max={10000}
                step={100}
                value={settings.movetimeMs || 1500}
                onChange={(e) =>
                  setSettings({ ...settings, movetimeMs: parseInt(e.target.value, 10) || 1500 })
                }
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-100 font-mono text-sm focus:outline-none focus:border-emerald-500"
              />
              <span className="text-[11px] text-slate-500 mt-1 block">
                Maximum milliseconds allowed per move search.
              </span>
            </div>

            {/* Session Time Limit */}
            <div>
              <label className="text-slate-300 font-semibold block mb-1.5">
                Session Time Limit
              </label>
              <select
                value={settings.sessionTimeLimitMinutes}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    sessionTimeLimitMinutes: parseInt(e.target.value, 10),
                  })
                }
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-200 text-xs focus:outline-none focus:border-emerald-500"
              >
                <option value={3}>3 Minutes</option>
                <option value={5}>5 Minutes</option>
                <option value={10}>10 Minutes</option>
                <option value={15}>15 Minutes</option>
                <option value={0}>Unlimited</option>
              </select>
            </div>

            {/* Board Theme */}
            <div>
              <label className="text-slate-300 font-semibold block mb-1.5">
                Board Theme
              </label>
              <select
                value={settings.boardTheme}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    boardTheme: e.target.value as any,
                  })
                }
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-200 text-xs focus:outline-none focus:border-emerald-500"
              >
                <option value="green">Classic Forest Green</option>
                <option value="blue">Tournament Blue</option>
                <option value="brown">Walnut Wood</option>
                <option value="slate">Midnight Slate</option>
              </select>
            </div>

            {/* Engine Threads */}
            <div>
              <label className="text-slate-300 font-semibold block mb-1.5">
                Engine CPU Threads
              </label>
              <select
                value={typeof SharedArrayBuffer !== 'undefined' ? (settings.threads || 1) : 1}
                disabled={typeof SharedArrayBuffer === 'undefined'}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    threads: parseInt(e.target.value, 10),
                  })
                }
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-200 text-xs focus:outline-none focus:border-emerald-500 disabled:opacity-60"
              >
                <option value={1}>1 Thread (Single-Threaded WASM)</option>
                {typeof SharedArrayBuffer !== 'undefined' && (
                  <>
                    <option value={2}>2 Threads</option>
                    <option value={4}>4 Threads</option>
                  </>
                )}
              </select>
              {typeof SharedArrayBuffer === 'undefined' && (
                <span className="text-[11px] text-slate-500 mt-1 block">
                  Static hosting runs single-threaded Stockfish WASM (1 thread).
                </span>
              )}
            </div>

            {/* Hash Size */}
            <div>
              <label className="text-slate-300 font-semibold block mb-1.5">
                Hash Table Memory (MB)
              </label>
              <select
                value={Math.min(64, settings.hashMb || 32)}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    hashMb: parseInt(e.target.value, 10),
                  })
                }
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-200 text-xs focus:outline-none focus:border-emerald-500"
              >
                <option value={16}>16 MB (Low Memory)</option>
                <option value={32}>32 MB (Standard WASM)</option>
                <option value={64}>64 MB (Extended)</option>
              </select>
            </div>

            {/* Sound Toggle */}
            <div className="flex items-center justify-between p-3 rounded-lg bg-slate-950 border border-slate-800 sm:col-span-2">
              <div>
                <span className="text-slate-200 font-semibold block">Synthesized Web Audio Effects</span>
                <span className="text-[11px] text-slate-500">Play real-time acoustic feedback for piece moves, captures, and tactical mistakes.</span>
              </div>
              <input
                type="checkbox"
                checked={settings.soundEnabled !== false}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    soundEnabled: e.target.checked,
                  })
                }
                className="h-4 w-4 rounded bg-slate-900 border-slate-700 text-emerald-500 focus:ring-emerald-500 cursor-pointer"
              />
            </div>

            {/* WDL Toggle */}
            <div className="flex items-center justify-between p-3 rounded-lg bg-slate-950 border border-slate-800 sm:col-span-2">
              <div>
                <span className="text-slate-200 font-semibold block">UCI_ShowWDL (Win / Draw / Loss Bar)</span>
                <span className="text-[11px] text-slate-500">Extract authentic three-outcome WDL probabilities from Stockfish 19 NNUE search.</span>
              </div>
              <input
                type="checkbox"
                checked={settings.showWdl !== false}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    showWdl: e.target.checked,
                  })
                }
                className="h-4 w-4 rounded bg-slate-900 border-slate-700 text-emerald-500 focus:ring-emerald-500 cursor-pointer"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs shadow-md transition-colors"
            >
              <Save className="h-4 w-4" />
              <span>Save Settings</span>
            </button>
            {saveSuccess && (
              <span className="text-xs text-emerald-400 font-medium flex items-center gap-1">
                <CheckCircle className="h-4 w-4" />
                Settings saved!
              </span>
            )}
          </div>
        </div>
      </form>

      {/* Human Move Prediction (Maia-3 ONNX) & Engine Diagnostics */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-md space-y-4 text-xs">
          <h2 className="text-base font-bold text-white border-b border-slate-800 pb-3 flex items-center gap-2">
            <Brain className="h-5 w-5 text-purple-400" />
            <span>Human Move Prediction (Maia-3 5M ONNX)</span>
          </h2>

          <div className="flex items-center justify-between p-3 rounded-lg bg-slate-950 border border-slate-800">
            <div>
              <span className="text-slate-200 font-semibold block">Enable Most Human Move Forecast</span>
              <span className="text-[11px] text-slate-500">Lazy-loads 22.6 MB ONNX model locally via onnxruntime-web.</span>
            </div>
            <input
              type="checkbox"
              checked={settings.humanPredictionEnabled !== false}
              onChange={(e) => setSettings({ ...settings, humanPredictionEnabled: e.target.checked })}
              className="h-4 w-4 rounded bg-slate-900 border-slate-700 text-purple-500 cursor-pointer"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-slate-300 font-semibold block mb-1">Default Self Elo</label>
              <input
                type="number"
                min={600}
                max={2600}
                step={50}
                value={settings.humanSelfElo ?? 1500}
                onChange={(e) =>
                  setSettings({ ...settings, humanSelfElo: parseInt(e.target.value, 10) || 1500 })
                }
                className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="text-slate-300 font-semibold block mb-1">Default Opponent Elo</label>
              <input
                type="number"
                min={600}
                max={2600}
                step={50}
                value={settings.humanOppoElo ?? 1500}
                onChange={(e) =>
                  setSettings({ ...settings, humanOppoElo: parseInt(e.target.value, 10) || 1500 })
                }
                className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-100 font-mono"
              />
            </div>
          </div>

          <p className="text-[11px] text-slate-400">{MAIA_RATING_SCALE_NOTE}</p>

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-slate-400 truncate">{maiaStatusMsg}</span>
            <button
              type="button"
              onClick={handleUnloadMaia}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold shrink-0 cursor-pointer"
            >
              Unload Model
            </button>
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-md space-y-4 text-xs">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Cpu className="h-5 w-5 text-emerald-400" />
              <span>Engine Diagnostics</span>
            </h2>
            <button
              type="button"
              onClick={handleProbeEngine}
              className="px-3 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 font-semibold cursor-pointer"
            >
              Probe Active Engine
            </button>
          </div>

          <div className="bg-slate-950 rounded-xl border border-slate-800 p-3.5 space-y-2 font-mono text-[11px]">
            <div className="flex justify-between">
              <span className="text-slate-400">Active Build:</span>
              <span className="text-emerald-400 font-bold">{diagnostics.engineBuild}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Runtime Variant ID:</span>
              <span className="text-slate-200">{diagnostics.engineId || 'Pending init'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">NNUE Network:</span>
              <span className="text-teal-300">{diagnostics.nnueNetwork}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">UCI_ShowWDL:</span>
              <span className={diagnostics.supportsWdl ? 'text-emerald-400' : 'text-amber-300'}>
                {diagnostics.supportsWdl ? 'Active' : 'Verify on init'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">WASM / COOP+COEP:</span>
              <span className="text-slate-200">
                {diagnostics.wasmSupported ? 'WASM OK' : 'ASM Fallback'} •{' '}
                {diagnostics.crossOriginIsolated ? 'Isolated' : 'Single-thread host'}
              </span>
            </div>
            {diagnostics.fallbackReason && (
              <div className="text-amber-300 pt-1">{diagnostics.fallbackReason}</div>
            )}
          </div>
        </div>
      </div>

      {/* Storage and Backups */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-md space-y-5">
        <h2 className="text-base font-bold text-white border-b border-slate-800 pb-3 flex items-center gap-2">
          <HardDrive className="h-5 w-5 text-emerald-400" />
          <span>Local Storage &amp; Data Recovery</span>
        </h2>

        <p className="text-xs text-slate-400 leading-relaxed">
          Repository Mode: <strong className="text-slate-200">{localStorageRepository.kind}</strong> •{' '}
          Cross-Device Cloud Sync: <strong className="text-amber-300">Local Browser Only (Disabled — export JSON backups to transfer across devices)</strong>.
        </p>

        {/* Retention & Fair Play Defaults */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs bg-slate-950/70 p-4 rounded-xl border border-slate-800">
          <div>
            <label className="text-slate-300 font-semibold block mb-1.5">Default Analysis Retention Mode</label>
            <select
              value={settings.retentionMode || 'full'}
              onChange={(e) => {
                const next = { ...settings, retentionMode: e.target.value as any };
                setSettings(next);
                storageService.saveSettings({ retentionMode: next.retentionMode });
              }}
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-200"
            >
              <option value="full">Full Game (Retain PGN + Move Tree + Career Summary)</option>
              <option value="summary_only">Summary Only (Free Raw PGN Storage, Retain Career Stats)</option>
              <option value="temporary">Temporary Session Analysis (Do Not Save Permanently)</option>
            </select>
          </div>
          <div>
            <label className="text-slate-300 font-semibold block mb-1.5">
              Fair Play Participant Guard (Live Center)
            </label>
            <input
              type="text"
              placeholder="Your Chess.com / Lichess username"
              value={settings.fairPlayUsername || ''}
              onChange={(e) => {
                const next = { ...settings, fairPlayUsername: e.target.value };
                setSettings(next);
                storageService.saveSettings({ fairPlayUsername: e.target.value });
              }}
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-200"
            />
            <span className="text-[10px] text-slate-500 mt-1 block">
              Disables actionable live engine move hints if you are playing an ongoing game (*).
            </span>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-medium">
          <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
            <span className="text-slate-400 block mb-1">Stored Games</span>
            <span className="text-xl font-bold font-mono text-white">{gamesCount}</span>
          </div>
          <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
            <span className="text-slate-400 block mb-1">Detailed Analyses</span>
            <span className="text-xl font-bold font-mono text-emerald-400">{resultsCount}</span>
          </div>
          <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
            <span className="text-slate-400 block mb-1">Permanent Summaries</span>
            <span className="text-xl font-bold font-mono text-teal-400">
              {storageSummary?.gameSummariesCount ?? 0}
              {storageSummary && storageSummary.summaryOnlyCount > 0 ? ` (${storageSummary.summaryOnlyCount} summary-only)` : ''}
            </span>
          </div>
          <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
            <span className="text-slate-400 block mb-1">Players / Snapshots</span>
            <span className="text-xl font-bold font-mono text-sky-400">
              {storageSummary?.playerIdentitiesCount ?? 0} / {storageSummary?.profileSnapshotsCount ?? 0}
            </span>
          </div>
        </div>

        {storageSummary?.estimatedUsageBytes !== undefined && (
          <div className="text-[11px] font-mono text-slate-400">
            Browser Storage Used: {(storageSummary.estimatedUsageBytes / (1024 * 1024)).toFixed(2)} MB
            {storageSummary.estimatedQuotaBytes
              ? ` of ${(storageSummary.estimatedQuotaBytes / (1024 * 1024 * 1024)).toFixed(2)} GB quota`
              : ''}
          </div>
        )}

        {migrationMsg && (
          <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3 py-2">
            {migrationMsg}
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={handleMigrateSummaries}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-semibold transition-colors cursor-pointer"
          >
            <span>Backfill Permanent Summaries</span>
          </button>
          <button
            type="button"
            onClick={handleExportBackup}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors"
          >
            <Download className="h-4 w-4 text-emerald-400" />
            <span>Export Database JSON</span>
          </button>

          <label className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors">
            <Upload className="h-4 w-4 text-emerald-400" />
            <span>Restore Backup JSON</span>
            <input
              type="file"
              accept=".json"
              onChange={handleImportBackup}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={() => setConfirmClearOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-xs font-semibold transition-colors"
          >
            <Trash2 className="h-4 w-4" />
            <span>Clear Local Storage</span>
          </button>
        </div>

        {/* Clear Confirmation Modal */}
        {confirmClearOpen && (
          <div className="p-4 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs space-y-3">
            <div className="flex items-center gap-2 text-rose-300 font-bold">
              <AlertTriangle className="h-4 w-4" />
              <span>Are you absolutely sure you want to clear all data?</span>
            </div>
            <p className="text-rose-200/80">
              This will permanently delete all {gamesCount} games and {resultsCount} analysis records stored in IndexedDB.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClearAll}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold"
              >
                Yes, Clear Everything
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
