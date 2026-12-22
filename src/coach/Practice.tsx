import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { ChessBoard } from '../components/ChessBoard/ChessBoard';
import { PuzzleGenerationService } from '../services/puzzleGenerationService';
import { soundService } from '../services/soundService';
import { engineLine, type Language } from './advice';
import type { MoveAnalysis } from '../types/chess';

export const chip =
  'inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-edge hover:bg-surface-hover text-ink disabled:opacity-40 cursor-pointer';
export const primary =
  'inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white cursor-pointer';

export function Practice({
  move,
  mode,
  id,
  lang,
  onReset,
  onSolved,
}: {
  move: MoveAnalysis;
  mode: 'try' | 'show';
  id: string;
  lang: Language;
  onSolved?: () => void;
  onReset?: () => void;
}) {
  const line = useMemo(() => engineLine(move), [move]);
  const [revealed, setRevealed] = useState(mode === 'show');
  const [status, setStatus] = useState<'ready' | 'retry' | 'correct'>('ready');
  const [step, setStep] = useState(0);
  if (!line.length) return null;
  const hi = lang === 'hi';
  const prev = line[step - 1],
    next = line[step];
  const fen = prev?.fenAfter || move.fenBefore;
  const white = fen.split(' ')[1] === 'w';
  const side = white ? (hi ? 'सफ़ेद' : 'White') : hi ? 'काले' : 'Black';
  const reveal = () => {
    setRevealed(true);
    setStep(0);
  };
  return (
    <div className="space-y-3 w-full min-w-0" data-testid="coach-practice">
      <div aria-live="polite" className="flex gap-2 items-center justify-between text-sm font-bold text-ink">
        {status === 'correct' ? (
          <span className="text-success">{hi ? 'बिल्कुल सही!' : 'Correct!'}</span>
        ) : revealed ? (
          hi ? (
            'इंजन की लाइन'
          ) : (
            'Engine line'
          )
        ) : status === 'retry' ? (
          hi ? (
            'इंजन की पहली पसंद खोजो। फिर कोशिश करो।'
          ) : (
            'Try again. Find the engine’s first choice.'
          )
        ) : (
          side + (hi ? ' की सबसे अच्छी चाल खोजो' : ' to move · Find the best move')
        )}
        {revealed && (
          <span className="text-xs text-ink-muted">
            {step} / {line.length}
          </span>
        )}
      </div>
      <div className="w-full max-w-[420px] aspect-square mx-auto">
        <ChessBoard
          fen={fen}
          orientation={move.turn === 'w' ? 'white' : 'black'}
          interactive={!revealed}
          bestMove={revealed ? next?.uci : undefined}
          showBestMoveArrow={revealed}
          lastMove={prev ? { from: prev.uci.slice(0, 2), to: prev.uci.slice(2, 4) } : undefined}
          onMove={(from, to, promotion) => {
            if (revealed) return;
            const correct = from + to + (promotion || '') === line[0].uci;
            PuzzleGenerationService.recordAttempt(id, correct);
            if (correct) {
              soundService.playSuccess();
              setStatus('correct');
              setRevealed(true);
              setStep(1);
              onSolved?.();
            } else {
              soundService.playMistake();
              setStatus('retry');
            }
          }}
        />
      </div>
      {revealed ? (
        <>
          <div className="flex flex-wrap items-center gap-1">
            {line.map((s, i) => (
              <button
                key={i}
                onClick={() => setStep(i + 1)}
                className={
                  'p-1.5 rounded-md font-mono text-xs ' +
                  (step === i + 1 ? 'bg-emerald-700 text-white' : 'text-ink hover:bg-surface-hover')
                }
              >
                {s.fenBefore.split(' ')[5]}
                {s.turn === 'b' ? '...' : '.'}
                {s.san}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-1">
            <button className={chip} disabled={!step} onClick={() => setStep(step - 1)}>
              <ArrowLeft size={15} />
              {hi ? 'पीछे' : 'Back'}
            </button>
            <button
              className={chip}
              onClick={() => {
                onReset?.();
                setRevealed(false);
                setStatus('ready');
                setStep(0);
              }}
            >
              {hi ? 'फिर खेलो' : 'Retry'}
            </button>
            <button className={chip} disabled={!next} onClick={() => setStep(step + 1)}>
              {hi ? 'आगे' : 'Step'}
              <ArrowRight size={15} />
            </button>
          </div>
        </>
      ) : (
        <button onClick={reveal} className={chip}>
          {hi ? 'हल दिखाओ' : 'Reveal solution'}
        </button>
      )}
    </div>
  );
}
