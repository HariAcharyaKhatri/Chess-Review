import React from 'react';
import {
  GameMetadata,
  HumanPredictionResult,
  HumanSkillPreset,
  PositionEvaluation,
} from '../../types/chess';
import {
  HUMAN_SKILL_PRESETS,
  MAIA_RATING_SCALE_NOTE,
  MaiaProgress,
} from '../../human/maiaService';
import { WdlBar } from '../WdlBar/WdlBar';
import {
  Brain,
  Cpu,
  Info,
  Loader2,
  Play,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react';

interface HumanPredictionPanelProps {
  game: GameMetadata;
  turn: 'w' | 'b';
  enabled: boolean;
  onToggleEnabled: (next: boolean) => void;
  showArrow: boolean;
  onToggleArrow: (next: boolean) => void;
  selfElo: number;
  oppoElo: number;
  onChangeElos: (selfElo: number, oppoElo: number) => void;
  prediction: HumanPredictionResult | null;
  isPredicting: boolean;
  progress: MaiaProgress;
  error: string | null;
  engineEval?: PositionEvaluation | null;
  onPlayMove: (uci: string) => void;
  onRetry: () => void;
  onUnloadModel: () => void;
}

export const HumanPredictionPanel: React.FC<HumanPredictionPanelProps> = ({
  game,
  turn,
  enabled,
  onToggleEnabled,
  showArrow,
  onToggleArrow,
  selfElo,
  oppoElo,
  onChangeElos,
  prediction,
  isPredicting,
  progress,
  error,
  engineEval,
  onPlayMove,
  onRetry,
  onUnloadModel,
}) => {
  const activePreset = ((): HumanSkillPreset => {
    const match = (Object.keys(HUMAN_SKILL_PRESETS) as Array<Exclude<HumanSkillPreset, 'custom'>>).find(
      (k) => HUMAN_SKILL_PRESETS[k].elo === selfElo && HUMAN_SKILL_PRESETS[k].elo === oppoElo
    );
    return match || 'custom';
  })();

  const handleSelectPreset = (preset: Exclude<HumanSkillPreset, 'custom'>) => {
    const elo = HUMAN_SKILL_PRESETS[preset].elo;
    onChangeElos(elo, elo);
  };

  const handleMatchGameElos = () => {
    const w = game.whiteElo || selfElo;
    const b = game.blackElo || oppoElo;
    if (turn === 'w') {
      onChangeElos(w, b);
    } else {
      onChangeElos(b, w);
    }
  };

  const hasGameElos = Boolean(game.whiteElo || game.blackElo);

  return (
    <div className="space-y-3 text-xs" data-testid="human-prediction-panel">
      {/* Header Control Strip */}
      <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Brain className="h-4 w-4 text-purple-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-bold text-white text-xs truncate">
                Most Human Move (Maia-3 5M)
              </h3>
              <p className="text-[10px] text-slate-400 truncate">
                Neural human-likeness ONNX forecast in browser
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onToggleArrow(!showArrow)}
              disabled={!enabled}
              className={`px-2 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer disabled:opacity-40 ${
                showArrow && enabled
                  ? 'bg-purple-500/20 text-purple-300 border-purple-500/40'
                  : 'bg-slate-900 text-slate-400 border-slate-700'
              }`}
              title="Toggle Human Move arrow on board"
            >
              Arrow {showArrow && enabled ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              onClick={() => onToggleEnabled(!enabled)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                enabled
                  ? 'bg-emerald-600/25 text-emerald-300 border-emerald-500/40'
                  : 'bg-slate-800 text-slate-300 border-slate-700'
              }`}
            >
              {enabled ? 'Enabled' : 'Enable'}
            </button>
          </div>
        </div>

        {/* Rating Presets & Numeric Inputs */}
        <div className="space-y-2 pt-1 border-t border-slate-800/80">
          <div className="flex flex-wrap gap-1">
            {(Object.keys(HUMAN_SKILL_PRESETS) as Array<Exclude<HumanSkillPreset, 'custom'>>).map(
              (key) => {
                const p = HUMAN_SKILL_PRESETS[key];
                const isSelected = activePreset === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleSelectPreset(key)}
                    title={p.description}
                    className={`px-2 py-1 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-purple-600/30 border-purple-400/60 text-purple-200 font-bold'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    {p.shortLabel}
                  </button>
                );
              }
            )}
            {hasGameElos && (
              <button
                type="button"
                onClick={handleMatchGameElos}
                className="px-2 py-1 rounded-md text-[10px] font-semibold border bg-slate-900 border-slate-700 text-emerald-300 hover:bg-slate-800 cursor-pointer inline-flex items-center gap-1"
                title={`Autofill PGN ratings (${game.whiteElo ?? '?'} / ${game.blackElo ?? '?'})`}
              >
                <Users className="h-3 w-3" />
                Match PGN Elo
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] text-slate-400 block mb-0.5">
                Player Elo ({turn === 'w' ? 'White' : 'Black'} to move)
              </label>
              <input
                type="number"
                min={600}
                max={2600}
                step={50}
                value={selfElo}
                onChange={(e) => onChangeElos(parseInt(e.target.value, 10) || 1500, oppoElo)}
                className="w-full px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-100 font-mono text-xs"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-0.5">Opponent Elo</label>
              <input
                type="number"
                min={600}
                max={2600}
                step={50}
                value={oppoElo}
                onChange={(e) => onChangeElos(selfElo, parseInt(e.target.value, 10) || 1500)}
                className="w-full px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-100 font-mono text-xs"
              />
            </div>
          </div>

          <p className="text-[10px] text-slate-400 flex items-start gap-1 leading-relaxed">
            <Info className="h-3 w-3 text-slate-500 shrink-0 mt-0.5" />
            <span>{MAIA_RATING_SCALE_NOTE}</span>
          </p>
        </div>
      </div>

      {!enabled ? (
        <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 text-center space-y-2">
          <p className="text-slate-300 font-semibold">Maia-3 Human Prediction is Off</p>
          <p className="text-[11px] text-slate-400">
            Enable to run local Maia-3 5M ONNX neural predictions (~22.6 MB lazy download, cached offline in browser).
          </p>
          <button
            type="button"
            onClick={() => onToggleEnabled(true)}
            className="px-4 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs cursor-pointer"
          >
            Load Maia-3 5M Model
          </button>
        </div>
      ) : error ? (
        <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 space-y-2 text-rose-200">
          <p className="font-bold text-xs">Maia-3 Runtime Unavailable</p>
          <p className="text-[11px] text-rose-300/90">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold text-[11px] cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" />
            Retry Loading
          </button>
        </div>
      ) : (progress.stage === 'downloading' || progress.stage === 'initializing' || isPredicting) &&
        !prediction ? (
        <div className="p-3.5 rounded-xl bg-slate-950/80 border border-purple-500/30 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-2 font-semibold text-purple-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>{progress.message || 'Predicting human moves...'}</span>
            </span>
            {progress.percentage !== null && (
              <span className="font-mono text-purple-300">{progress.percentage}%</span>
            )}
          </div>
          <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden">
            <div
              className="h-full bg-purple-500 transition-all duration-200"
              style={{ width: `${progress.percentage ?? 45}%` }}
            />
          </div>
        </div>
      ) : prediction ? (
        <div className="space-y-3">
          {/* Engine Best vs Most Human Move Side-by-Side Comparison */}
          <div className="grid grid-cols-2 gap-2">
            <div className="p-2.5 rounded-xl bg-slate-950 border border-emerald-500/30 space-y-1">
              <span className="text-[10px] uppercase font-bold text-emerald-400 flex items-center gap-1">
                <Cpu className="h-3 w-3" />
                Engine Best
              </span>
              <div className="font-mono font-extrabold text-sm text-white">
                {prediction.comparison?.engineBestSan ||
                  engineEval?.bestMoveSan ||
                  engineEval?.bestMove ||
                  'Run Engine'}
              </div>
              <span className="text-[10px] text-slate-400 block">
                {engineEval ? `Depth ${engineEval.depth}` : 'Not searched yet'}
              </span>
            </div>

            <div className="p-2.5 rounded-xl bg-slate-950 border border-purple-500/35 space-y-1">
              <span className="text-[10px] uppercase font-bold text-purple-400 flex items-center gap-1">
                <Brain className="h-3 w-3" />
                Most Human ({prediction.clampedSelfElo})
              </span>
              <div className="font-mono font-extrabold text-sm text-white">
                {prediction.topMoves[0]
                  ? `${prediction.topMoves[0].san} (${prediction.topMoves[0].percentage}%)`
                  : 'Terminal'}
              </div>
              <span className="text-[10px] text-slate-400 block">
                {prediction.inferenceTimeMs} ms inference
              </span>
            </div>
          </div>

          {/* Human vs Engine Divergence Badges */}
          {prediction.comparison && (
            <div className="flex flex-wrap gap-1.5 text-[10px]">
              <span
                className={`px-2 py-0.5 rounded-full font-bold border ${
                  prediction.comparison.agreesWithEngine
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                }`}
              >
                {prediction.comparison.agreesWithEngine ? 'Human = Engine' : 'Human Diverges from Engine'}
              </span>
              {prediction.comparison.evalDifferenceCp !== null && (
                <span className="px-2 py-0.5 rounded-full font-mono bg-slate-950 text-slate-300 border border-slate-700">
                  Gap: {prediction.comparison.evalDifferenceCp} cp
                </span>
              )}
              <span className="px-2 py-0.5 rounded-full bg-slate-950 text-slate-300 border border-slate-700">
                Spread: {prediction.comparison.moveDiversityLabel} ({prediction.comparison.entropyBits} bits)
              </span>
              <span className="px-2 py-0.5 rounded-full bg-slate-950 text-slate-300 border border-slate-700">
                Complexity: {prediction.comparison.positionComplexity}
              </span>
            </div>
          )}

          {/* Human Outcome Forecast WDL */}
          <WdlBar humanWdl={prediction.humanWdl} compact={false} />

          {/* Clickable Human Candidate Moves */}
          {prediction.topMoves.length > 0 && (
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-300 px-1">
                <span>Top Human Candidate Moves</span>
                <span className="text-[10px] font-normal text-slate-400">Click to test on board</span>
              </div>

              <div className="space-y-1">
                {prediction.topMoves.map((cand, idx) => {
                  const isEngineMatch =
                    engineEval?.bestMove &&
                    cand.uci.toLowerCase() === engineEval.bestMove.toLowerCase();
                  return (
                    <button
                      key={cand.uci}
                      type="button"
                      onClick={() => onPlayMove(cand.uci)}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-purple-950/40 border border-slate-800 hover:border-purple-500/40 transition-colors cursor-pointer space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-mono text-slate-500 w-3">
                            {idx + 1}.
                          </span>
                          <span className="font-mono font-bold text-white">{cand.san}</span>
                          {isEngineMatch && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                              Engine #1
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-purple-300">
                            {cand.percentage.toFixed(1)}%
                          </span>
                          <Play className="h-3 w-3 text-slate-500" />
                        </div>
                      </div>
                      <div className="w-full h-1 bg-slate-950 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-purple-500 to-fuchsia-400"
                          style={{ width: `${Math.min(100, cand.percentage)}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
                {prediction.otherProbability > 0.005 && (
                  <div className="flex items-center justify-between px-2.5 py-1 text-[10px] text-slate-500 font-mono">
                    <span>Other legal moves</span>
                    <span>{(prediction.otherProbability * 100).toFixed(1)}%</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Honest Scope Note + Session Unload */}
          <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 px-1">
            <span>General Elo-conditioned Maia-3 model (not user-specific training).</span>
            <button
              type="button"
              onClick={onUnloadModel}
              className="inline-flex items-center gap-1 text-slate-400 hover:text-rose-300 cursor-pointer shrink-0"
              title="Unload ONNX model from memory"
            >
              <Trash2 className="h-3 w-3" />
              Unload
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
};
