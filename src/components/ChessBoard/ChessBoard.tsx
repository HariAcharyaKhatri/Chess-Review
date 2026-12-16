import React, { useState, useEffect, useRef } from 'react';
import { ChessPiece } from './ChessPieces';
import { PositionService, BoardSquare } from '../../chess/positionService';
import { MoveClassification } from '../../types/chess';
import { Square, Move } from 'chess.js';
import {
  AnimationSpeed,
  BOARD_THEMES,
  BoardThemeId,
  loadAppearancePreferences,
  PieceStyleId,
  subscribeAppearanceChange,
} from '../../utils/appearancePreferences';

export type AnnotationColor = 'green' | 'red' | 'blue' | 'yellow';

export interface ManualArrow {
  from: string;
  to: string;
  color: AnnotationColor;
}

export interface ManualHighlight {
  square: string;
  color: AnnotationColor;
}

export interface ChessBoardProps {
  fen: string;
  orientation?: 'white' | 'black';
  lastMove?: { from: string; to: string };
  bestMove?: string; // UCI format e.g. "e2e4"
  playedErrorMove?: { from: string; to: string } | string; // UCI format or object
  theoryMove?: string; // UCI format for Opening Theory recommendation
  threatMove?: string; // UCI format for threat arrow
  humanMove?: string; // UCI format for Maia-3 Most Human Move prediction
  moveBadge?: { square: string; classification: MoveClassification };
  showBestMoveArrow?: boolean;
  showPlayedErrorArrow?: boolean;
  showTheoryArrow?: boolean;
  showThreatArrow?: boolean;
  showHumanMoveArrow?: boolean;
  manualArrows?: ManualArrow[];
  manualHighlights?: ManualHighlight[];
  annotationMode?: boolean;
  annotationColor?: AnnotationColor;
  onToggleManualArrow?: (arrow: ManualArrow) => void;
  onToggleManualHighlight?: (highlight: ManualHighlight) => void;
  theme?: BoardThemeId;
  pieceSet?: PieceStyleId;
  showCoordinates?: boolean;
  animationSpeed?: AnimationSpeed;
  showLegalMoveMarkers?: boolean;
  showLastMoveHighlight?: boolean;
  interactive?: boolean;
  wrongMove?: { from: string; to: string } | null;
  correctMove?: { from: string; to: string } | null;
  onMove?: (from: Square, to: Square, promotion?: string) => void;
  className?: string;
}

const MANUAL_HEX: Record<AnnotationColor, string> = {
  green: '#22c55e',
  red: '#ef4444',
  blue: '#38bdf8',
  yellow: '#eab308',
};

const MANUAL_BG: Record<AnnotationColor, string> = {
  green: 'bg-emerald-500/45',
  red: 'bg-rose-500/45',
  blue: 'bg-sky-500/45',
  yellow: 'bg-amber-400/45',
};

const BADGE_STYLES: Record<
  MoveClassification,
  { symbol: string; bg: string; label: string }
> = {
  brilliant: { symbol: '!!', bg: 'bg-cyan-500 text-slate-950 border-cyan-200', label: 'Brilliant' },
  great: { symbol: '!', bg: 'bg-indigo-500 text-white border-indigo-200', label: 'Great' },
  best: { symbol: '★', bg: 'bg-emerald-500 text-slate-950 border-emerald-200', label: 'Best' },
  excellent: { symbol: '✓', bg: 'bg-teal-500 text-slate-950 border-teal-200', label: 'Excellent' },
  good: { symbol: '✓', bg: 'bg-blue-500 text-white border-blue-200', label: 'Good' },
  book: { symbol: '📖', bg: 'bg-amber-600 text-white border-amber-200', label: 'Book' },
  forced: { symbol: '→', bg: 'bg-stone-500 text-white border-stone-200', label: 'Forced' },
  inaccuracy: { symbol: '?!', bg: 'bg-yellow-400 text-slate-950 border-yellow-100', label: 'Inaccuracy' },
  mistake: { symbol: '?', bg: 'bg-orange-500 text-white border-orange-200', label: 'Mistake' },
  missed_win: { symbol: '✖', bg: 'bg-rose-500 text-white border-rose-200', label: 'Missed Win' },
  blunder: { symbol: '??', bg: 'bg-red-600 text-white border-red-200', label: 'Blunder' },
  unevaluated: { symbol: '?', bg: 'bg-stone-600 text-stone-200 border-stone-400', label: 'Unevaluated' },
};

export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  orientation = 'white',
  lastMove,
  bestMove,
  playedErrorMove,
  theoryMove,
  threatMove,
  humanMove,
  moveBadge,
  showBestMoveArrow = true,
  showPlayedErrorArrow = true,
  showTheoryArrow = true,
  showThreatArrow = true,
  showHumanMoveArrow = true,
  manualArrows = [],
  manualHighlights = [],
  annotationMode = false,
  annotationColor = 'green',
  onToggleManualArrow,
  onToggleManualHighlight,
  theme,
  pieceSet,
  showCoordinates,
  animationSpeed,
  showLegalMoveMarkers,
  showLastMoveHighlight,
  interactive = false,
  wrongMove = null,
  correctMove = null,
  onMove,
  className = '',
}) => {
  const [globalAppearance, setGlobalAppearance] = useState(() => loadAppearancePreferences());
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [legalMoves, setLegalMoves] = useState<Move[]>([]);
  const [dragSourceSquare, setDragSourceSquare] = useState<Square | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{ from: Square; to: Square; color: 'w' | 'b' } | null>(null);
  const [rightDragStart, setRightDragStart] = useState<Square | null>(null);
  const [annotateSource, setAnnotateSource] = useState<Square | null>(null);
  const [touchDragFrom, setTouchDragFrom] = useState<Square | null>(null);
  const [glidingPiece, setGlidingPiece] = useState<{
    color: 'w' | 'b';
    type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
    from: string;
    to: string;
    active: boolean;
  } | null>(null);
  const prevFenRef = useRef<string>(fen);
  const animTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return subscribeAppearanceChange(setGlobalAppearance);
  }, []);

  const effectiveTheme: BoardThemeId = theme || globalAppearance.boardTheme || 'green';
  const effectivePieceSet: PieceStyleId = pieceSet || globalAppearance.pieceStyle || 'chessnut';
  const effectiveCoords = showCoordinates ?? globalAppearance.showCoordinates;
  const effectiveAnimSpeed = animationSpeed ?? globalAppearance.animationSpeed;
  const effectiveLegalMarkers = showLegalMoveMarkers ?? globalAppearance.showLegalMoveMarkers;
  const effectiveLastMove = showLastMoveHighlight ?? globalAppearance.showLastMoveHighlight;
  const animDurationMs = effectiveAnimSpeed === 'none' ? 0 : effectiveAnimSpeed === 'fast' ? 120 : 200;

  useEffect(() => {
    setSelectedSquare(null);
    setLegalMoves([]);
    setDragSourceSquare(null);
    setPendingPromotion(null);
    setRightDragStart(null);
    setAnnotateSource(null);
    setTouchDragFrom(null);

    const prevFen = prevFenRef.current;
    prevFenRef.current = fen;
    if (prevFen === fen || animDurationMs === 0) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    try {
      const prevBoard = PositionService.getBoard(prevFen);
      const nextBoard = PositionService.getBoard(fen);
      const vacated: BoardSquare[] = [];
      const appeared: BoardSquare[] = [];
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const pb = prevBoard[r]?.[c];
          const nb = nextBoard[r]?.[c];
          if (!pb || !nb) continue;
          const prevKey = pb.piece ? `${pb.color}${pb.piece}` : '';
          const nextKey = nb.piece ? `${nb.color}${nb.piece}` : '';
          if (prevKey !== nextKey) {
            if (pb.piece && !nb.piece) vacated.push(pb);
            if (nb.piece && prevKey !== nextKey) appeared.push(nb);
          }
        }
      }

      if (vacated.length > 0 && appeared.length > 0 && vacated.length <= 2 && appeared.length <= 2) {
        const dest = appeared.find((a) => vacated.some((v) => v.color === a.color && v.piece === a.piece)) || appeared[0];
        const src = vacated.find((v) => v.color === dest.color && v.piece === dest.piece) || vacated[0];
        if (src && dest && src.square !== dest.square && dest.piece && dest.color) {
          if (animTimeoutRef.current) clearTimeout(animTimeoutRef.current);
          setGlidingPiece({
            color: dest.color,
            type: dest.piece,
            from: src.square,
            to: dest.square,
            active: false,
          });
          const raf = requestAnimationFrame(() => {
            setGlidingPiece((g) => (g ? { ...g, active: true } : null));
          });
          animTimeoutRef.current = setTimeout(() => {
            setGlidingPiece(null);
            animTimeoutRef.current = null;
          }, animDurationMs + 10);
          return () => cancelAnimationFrame(raf);
        }
      }
    } catch {
      // Ignore invalid FEN diff
    }
  }, [fen, animDurationMs]);

  useEffect(() => {
    return () => {
      if (animTimeoutRef.current) clearTimeout(animTimeoutRef.current);
    };
  }, []);

  const boardMatrix = PositionService.getBoard(fen);
  const isWhiteOrientation = orientation === 'white';
  const displayedBoard = isWhiteOrientation ? boardMatrix : [...boardMatrix].reverse().map((row) => [...row].reverse());

  const isCheck = PositionService.isCheck(fen);
  const turn = fen.split(' ')[1] as 'w' | 'b';
  const kingSquare = isCheck ? PositionService.getKingSquare(fen, turn) : null;

  const themeColors = BOARD_THEMES[effectiveTheme] || BOARD_THEMES.green;

  const attemptMove = (from: Square, to: Square, candidateMoves: Move[]) => {
    const matching = candidateMoves.filter((m) => m.to === to);
    if (matching.length === 0) return false;

    const hasPromotion = matching.some((m) => Boolean(m.promotion));
    if (hasPromotion) {
      setPendingPromotion({ from, to, color: turn });
      setSelectedSquare(null);
      setLegalMoves([]);
      return true;
    }

    onMove?.(from, to);
    setSelectedSquare(null);
    setLegalMoves([]);
    return true;
  };

  const handleSquareClick = (squareData: BoardSquare) => {
    const sq = squareData.square;

    if (annotationMode) {
      if (!annotateSource) {
        setAnnotateSource(sq);
      } else if (annotateSource === sq) {
        onToggleManualHighlight?.({ square: sq, color: annotationColor });
        setAnnotateSource(null);
      } else {
        onToggleManualArrow?.({ from: annotateSource, to: sq, color: annotationColor });
        setAnnotateSource(null);
      }
      return;
    }

    if (!interactive) return;

    if (selectedSquare) {
      if (attemptMove(selectedSquare, sq, legalMoves)) {
        return;
      }
    }

    if (squareData.color === turn) {
      setSelectedSquare(sq);
      const moves = PositionService.getLegalMovesForSquare(fen, sq);
      setLegalMoves(moves);
    } else {
      setSelectedSquare(null);
      setLegalMoves([]);
    }
  };

  const resolveModifierColor = (e: React.MouseEvent): AnnotationColor => {
    if (e.shiftKey) return 'red';
    if (e.ctrlKey || e.metaKey) return 'blue';
    if (e.altKey) return 'yellow';
    return annotationColor;
  };

  const handleSquareMouseDown = (e: React.MouseEvent, sq: Square) => {
    if (e.button === 2) {
      setRightDragStart(sq);
    }
  };

  const handleSquareMouseUp = (e: React.MouseEvent, sq: Square) => {
    if (e.button === 2 && rightDragStart) {
      const color = resolveModifierColor(e);
      if (rightDragStart === sq) {
        onToggleManualHighlight?.({ square: sq, color });
      } else {
        onToggleManualArrow?.({ from: rightDragStart, to: sq, color });
      }
      setRightDragStart(null);
    }
  };

  const handleDragStart = (e: React.DragEvent, squareData: BoardSquare) => {
    if (!interactive || squareData.color !== turn) {
      e.preventDefault();
      return;
    }
    const sq = squareData.square;
    setDragSourceSquare(sq);
    setSelectedSquare(sq);
    const moves = PositionService.getLegalMovesForSquare(fen, sq);
    setLegalMoves(moves);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', sq);
  };

  const handleDrop = (e: React.DragEvent, targetSquare: Square) => {
    e.preventDefault();
    if (!interactive) return;
    const fromSq = (dragSourceSquare || (e.dataTransfer.getData('text/plain') as Square)) || null;
    setDragSourceSquare(null);
    if (!fromSq || fromSq === targetSquare) return;

    const moves = PositionService.getLegalMovesForSquare(fen, fromSq);
    if (!attemptMove(fromSq, targetSquare, moves)) {
      setSelectedSquare(null);
      setLegalMoves([]);
    }
  };

  const getSquareCenter = (square: string) => {
    if (square.length < 2) return { x: 50, y: 50 };
    const file = square.charCodeAt(0) - 97;
    const rank = parseInt(square[1], 10) - 1;
    const col = isWhiteOrientation ? file : 7 - file;
    const row = isWhiteOrientation ? 7 - rank : rank;
    return {
      x: (col + 0.5) * 12.5,
      y: (row + 0.5) * 12.5,
    };
  };

  const bestArrowCoords =
    bestMove && bestMove.length >= 4
      ? { from: getSquareCenter(bestMove.substring(0, 2)), to: getSquareCenter(bestMove.substring(2, 4)) }
      : null;

  const errorMoveUci =
    typeof playedErrorMove === 'string'
      ? playedErrorMove
      : playedErrorMove
      ? `${playedErrorMove.from}${playedErrorMove.to}`
      : null;

  const errorArrowCoords =
    errorMoveUci && errorMoveUci.length >= 4 && errorMoveUci !== bestMove
      ? { from: getSquareCenter(errorMoveUci.substring(0, 2)), to: getSquareCenter(errorMoveUci.substring(2, 4)) }
      : null;

  const theoryArrowCoords =
    theoryMove && theoryMove.length >= 4
      ? { from: getSquareCenter(theoryMove.substring(0, 2)), to: getSquareCenter(theoryMove.substring(2, 4)) }
      : null;

  const threatArrowCoords =
    threatMove && threatMove.length >= 4
      ? { from: getSquareCenter(threatMove.substring(0, 2)), to: getSquareCenter(threatMove.substring(2, 4)) }
      : null;

  const humanArrowCoords =
    humanMove && humanMove.length >= 4
      ? { from: getSquareCenter(humanMove.substring(0, 2)), to: getSquareCenter(humanMove.substring(2, 4)) }
      : null;

  const hasAnyArrows =
    (showBestMoveArrow && bestArrowCoords) ||
    (showPlayedErrorArrow && errorArrowCoords) ||
    (showTheoryArrow && theoryArrowCoords) ||
    (showThreatArrow && threatArrowCoords) ||
    (showHumanMoveArrow && humanArrowCoords) ||
    manualArrows.length > 0;

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      data-board-theme={effectiveTheme}
      data-piece-set={effectivePieceSet}
      className={`relative aspect-square w-full h-full rounded-xl overflow-hidden border border-edge-strong shadow-md select-none ${className}`}
    >
      {/* 8x8 Grid */}
      <div data-testid="chessboard-grid" className="grid grid-cols-8 grid-rows-8 w-full h-full">
        {displayedBoard.map((row, r) =>
          row.map((sqData, c) => {
            if (!sqData) return null;
            const isLight = (r + c) % 2 === 0;
            const isSelected = selectedSquare === sqData.square || annotateSource === sqData.square;
            const isLastMove =
              effectiveLastMove && lastMove && (lastMove.from === sqData.square || lastMove.to === sqData.square);
            const isWrongMove = wrongMove && (wrongMove.from === sqData.square || wrongMove.to === sqData.square);
            const isCorrectMove = correctMove && (correctMove.from === sqData.square || correctMove.to === sqData.square);
            const isCheckedKing = kingSquare === sqData.square;
            const isLegalDestination = effectiveLegalMarkers && legalMoves.some((m) => m.to === sqData.square);
            const isLegalCapture = isLegalDestination && sqData.piece !== null;
            const manualHighlight = manualHighlights.find((h) => h.square === sqData.square);
            const squareBadge =
              moveBadge && moveBadge.square === sqData.square
                ? BADGE_STYLES[moveBadge.classification]
                : null;

            return (
              <div
                key={sqData.square}
                data-square={sqData.square}
                onClick={() => handleSquareClick(sqData)}
                onMouseDown={(e) => handleSquareMouseDown(e, sqData.square)}
                onMouseUp={(e) => handleSquareMouseUp(e, sqData.square)}
                onTouchStart={() => {
                  if (interactive && !annotationMode && sqData.color === turn) {
                    setTouchDragFrom(sqData.square);
                  }
                }}
                onTouchEnd={(e) => {
                  if (!interactive || annotationMode || !touchDragFrom) return;
                  const touch = e.changedTouches[0];
                  if (!touch) return;
                  const el = document.elementFromPoint(touch.clientX, touch.clientY)?.closest?.('[data-square]');
                  const targetSq = el?.getAttribute?.('data-square') as Square | null;
                  const fromSq = touchDragFrom;
                  setTouchDragFrom(null);
                  if (targetSq && targetSq !== fromSq) {
                    e.preventDefault();
                    const moves = PositionService.getLegalMovesForSquare(fen, fromSq);
                    attemptMove(fromSq, targetSq, moves);
                  }
                }}
                onDragOver={(e) => {
                  if (interactive) e.preventDefault();
                }}
                onDrop={(e) => handleDrop(e, sqData.square)}
                className={`relative flex items-center justify-center touch-manipulation ${
                  interactive || annotationMode ? 'cursor-pointer' : ''
                } transition-colors ${isLight ? themeColors.lightBgClass : themeColors.darkBgClass}`}
              >
                {/* Last Move & State Highlights (composited overlay so square base color never shifts weirdly) */}
                {isLastMove && !isSelected && (
                  <div className="absolute inset-0 bg-amber-300/45 pointer-events-none" />
                )}
                {isSelected && <div className="absolute inset-0 bg-amber-400/60 pointer-events-none" />}
                {isCorrectMove && (
                  <div className="absolute inset-0 bg-emerald-500/45 ring-2 ring-inset ring-emerald-300 pointer-events-none" />
                )}
                {isWrongMove && (
                  <div className="absolute inset-0 bg-rose-500/55 ring-2 ring-inset ring-rose-300 pointer-events-none" />
                )}
                {isCheckedKing && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background: 'radial-gradient(circle, rgba(239,68,68,0.85) 0%, rgba(220,38,38,0.35) 68%, transparent 100%)',
                    }}
                  />
                )}
                {manualHighlight && (
                  <div className={`absolute inset-0 pointer-events-none z-0 ${MANUAL_BG[manualHighlight.color]}`} />
                )}

                {/* Coordinates */}
                {effectiveCoords && c === 0 && (
                  <span
                    className={`absolute top-0.5 left-1 text-[10px] sm:text-[11px] font-bold leading-none pointer-events-none ${
                      isLight ? themeColors.coordOnLightClass : themeColors.coordOnDarkClass
                    }`}
                  >
                    {sqData.rank}
                  </span>
                )}
                {effectiveCoords && r === 7 && (
                  <span
                    className={`absolute bottom-0.5 right-1 text-[10px] sm:text-[11px] font-bold leading-none pointer-events-none ${
                      isLight ? themeColors.coordOnLightClass : themeColors.coordOnDarkClass
                    }`}
                  >
                    {sqData.file}
                  </span>
                )}

                {/* Classification Badge */}
                {squareBadge && (
                  <span
                    title={squareBadge.label}
                    className={`absolute top-0.5 right-0.5 z-30 w-4 h-4 sm:w-5 sm:h-5 rounded-full border shadow flex items-center justify-center text-[9px] sm:text-[10px] font-black leading-none pointer-events-none ${squareBadge.bg}`}
                  >
                    {squareBadge.symbol}
                  </span>
                )}

                {/* Legal move dot */}
                {isLegalDestination && !isLegalCapture && (
                  <div className="absolute w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-black/20 z-10 pointer-events-none" />
                )}

                {/* Legal capture ring */}
                {isLegalCapture && (
                  <div className="absolute inset-1 rounded-full border-4 border-black/20 z-10 pointer-events-none" />
                )}

                {/* Chess Piece */}
                {sqData.piece && sqData.color && !(glidingPiece && glidingPiece.to === sqData.square) && (
                  <div
                    data-piece={`${sqData.color}${sqData.piece.toUpperCase()}`}
                    draggable={interactive && sqData.color === turn}
                    onDragStart={(e) => handleDragStart(e, sqData)}
                    className={`w-[86%] h-[86%] flex items-center justify-center z-0 ${
                      interactive && sqData.color === turn ? 'cursor-grab active:cursor-grabbing' : 'pointer-events-none'
                    }`}
                  >
                    <ChessPiece color={sqData.color} type={sqData.piece} pieceSet={effectivePieceSet} />
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Smooth Piece-Glide Overlay */}
      {glidingPiece && (() => {
        const getTopLeft = (sq: string) => {
          const f = sq.charCodeAt(0) - 97;
          const r = parseInt(sq[1], 10) - 1;
          const col = isWhiteOrientation ? f : 7 - f;
          const row = isWhiteOrientation ? 7 - r : r;
          return { left: `${col * 12.5}%`, top: `${row * 12.5}%` };
        };
        const fromPos = getTopLeft(glidingPiece.from);
        const toPos = getTopLeft(glidingPiece.to);
        const currentPos = glidingPiece.active ? toPos : fromPos;
        return (
          <div
            style={{
              width: '12.5%',
              height: '12.5%',
              left: currentPos.left,
              top: currentPos.top,
              transition: `left ${animDurationMs}ms cubic-bezier(0.22, 1, 0.36, 1), top ${animDurationMs}ms cubic-bezier(0.22, 1, 0.36, 1)`,
            }}
            className="absolute z-20 pointer-events-none flex items-center justify-center p-[6%]"
          >
            <div className="w-[86%] h-[86%] flex items-center justify-center">
              <ChessPiece color={glidingPiece.color} type={glidingPiece.type} pieceSet={effectivePieceSet} />
            </div>
          </div>
        );
      })()}

      {/* Promotion Selection Overlay */}
      {pendingPromotion && (
        <div
          className="absolute inset-0 z-40 flex items-center justify-center p-4"
          style={{ backgroundColor: 'var(--overlay-background)' }}
          onClick={() => setPendingPromotion(null)}
        >
          <div
            className="bg-surface border border-edge-strong rounded-2xl p-3 shadow-2xl space-y-2 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-xs font-bold uppercase tracking-wider text-ink-secondary block">
              Promote Pawn
            </span>
            <div className="flex items-center gap-2">
              {(['q', 'r', 'b', 'n'] as const).map((promo) => (
                <button
                  key={promo}
                  type="button"
                  onClick={() => {
                    onMove?.(pendingPromotion.from, pendingPromotion.to, promo);
                    setPendingPromotion(null);
                  }}
                  className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-surface-raised hover:bg-surface-selected border border-edge hover:border-accent flex items-center justify-center p-1.5 transition-all cursor-pointer"
                  title={`Promote to ${promo.toUpperCase()}`}
                >
                  <ChessPiece color={pendingPromotion.color} type={promo} pieceSet={effectivePieceSet} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SVG Arrow Overlay */}
      {hasAnyArrows && (
        <svg className="absolute inset-0 w-full h-full pointer-events-none z-20">
          <defs>
            <marker id="bestMoveArrowHead" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#81B64C" />
            </marker>
            <marker id="errorMoveArrowHead" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#f43f5e" />
            </marker>
            <marker id="theoryArrowHead" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#06b6d4" />
            </marker>
            <marker id="threatArrowHead" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b" />
            </marker>
            <marker id="humanMoveArrowHead" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#a855f7" />
            </marker>
            {(['green', 'red', 'blue', 'yellow'] as AnnotationColor[]).map((c) => (
              <marker key={c} id={`manualArrowHead_${c}`} viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill={MANUAL_HEX[c]} />
              </marker>
            ))}
          </defs>

          {showPlayedErrorArrow && errorArrowCoords && (
            <line
              x1={`${errorArrowCoords.from.x}%`}
              y1={`${errorArrowCoords.from.y}%`}
              x2={`${errorArrowCoords.to.x}%`}
              y2={`${errorArrowCoords.to.y}%`}
              stroke="#f43f5e"
              strokeWidth="4.5"
              strokeOpacity="0.82"
              strokeDasharray="6 4"
              strokeLinecap="round"
              markerEnd="url(#errorMoveArrowHead)"
            />
          )}

          {showThreatArrow && threatArrowCoords && (
            <line
              x1={`${threatArrowCoords.from.x}%`}
              y1={`${threatArrowCoords.from.y}%`}
              x2={`${threatArrowCoords.to.x}%`}
              y2={`${threatArrowCoords.to.y}%`}
              stroke="#f59e0b"
              strokeWidth="4"
              strokeOpacity="0.82"
              strokeDasharray="4 4"
              strokeLinecap="round"
              markerEnd="url(#threatArrowHead)"
            />
          )}

          {showTheoryArrow && theoryArrowCoords && (
            <line
              x1={`${theoryArrowCoords.from.x}%`}
              y1={`${theoryArrowCoords.from.y}%`}
              x2={`${theoryArrowCoords.to.x}%`}
              y2={`${theoryArrowCoords.to.y}%`}
              stroke="#06b6d4"
              strokeWidth="4.5"
              strokeOpacity="0.85"
              strokeLinecap="round"
              markerEnd="url(#theoryArrowHead)"
            />
          )}

          {showBestMoveArrow && bestArrowCoords && (
            <line
              x1={`${bestArrowCoords.from.x}%`}
              y1={`${bestArrowCoords.from.y}%`}
              x2={`${bestArrowCoords.to.x}%`}
              y2={`${bestArrowCoords.to.y}%`}
              stroke="#81B64C"
              strokeWidth="5"
              strokeOpacity="0.92"
              strokeLinecap="round"
              markerEnd="url(#bestMoveArrowHead)"
            />
          )}

          {showHumanMoveArrow && humanArrowCoords && (
            <line
              x1={`${humanArrowCoords.from.x}%`}
              y1={`${humanArrowCoords.from.y}%`}
              x2={`${humanArrowCoords.to.x}%`}
              y2={`${humanArrowCoords.to.y}%`}
              stroke="#a855f7"
              strokeWidth="3.8"
              strokeOpacity="0.88"
              strokeDasharray={bestArrowCoords && humanMove === bestMove ? '6 4' : undefined}
              strokeLinecap="round"
              markerEnd="url(#humanMoveArrowHead)"
            />
          )}

          {manualArrows.map((arr, idx) => {
            const from = getSquareCenter(arr.from);
            const to = getSquareCenter(arr.to);
            return (
              <line
                key={`${arr.from}-${arr.to}-${arr.color}-${idx}`}
                x1={`${from.x}%`}
                y1={`${from.y}%`}
                x2={`${to.x}%`}
                y2={`${to.y}%`}
                stroke={MANUAL_HEX[arr.color]}
                strokeWidth="4.5"
                strokeOpacity="0.85"
                strokeLinecap="round"
                markerEnd={`url(#manualArrowHead_${arr.color})`}
              />
            );
          })}
        </svg>
      )}
    </div>
  );
};
