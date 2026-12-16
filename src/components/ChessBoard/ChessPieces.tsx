import React, { useEffect, useState } from 'react';
import {
  getPieceAssetUrl,
  loadAppearancePreferences,
  PieceStyleId,
  subscribeAppearanceChange,
} from '../../utils/appearancePreferences';

export type PieceColor = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

const PIECE_NAMES: Record<PieceType, string> = {
  k: 'King',
  q: 'Queen',
  r: 'Rook',
  b: 'Bishop',
  n: 'Knight',
  p: 'Pawn',
};

interface PieceProps {
  color: PieceColor;
  type: PieceType;
  pieceSet?: PieceStyleId;
  className?: string;
  size?: number | string;
}

const FallbackPieceSvg: React.FC<{ color: PieceColor; type: PieceType; size?: number | string; className?: string }> = ({
  color,
  type,
  size = '100%',
  className = '',
}) => {
  const isWhite = color === 'w';
  const fill = isWhite ? '#ffffff' : '#1e1e1e';
  const stroke = isWhite ? '#222222' : '#f5f5f4';
  switch (type) {
    case 'k':
      return (
        <svg viewBox="0 0 45 45" width={size} height={size} className={className} aria-hidden="true">
          <g fill={fill} stroke={stroke} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22.5 11.63V6M20 8h5" />
            <path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" />
            <path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V23c-2.5-7.5-12-10.5-16-4-3 6 5.5 10.5 5.5 10.5v7.5" />
          </g>
        </svg>
      );
    case 'q':
      return (
        <svg viewBox="0 0 45 45" width={size} height={size} className={className} aria-hidden="true">
          <g fill={fill} stroke={stroke} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11-6-19-6 19-7-11 2 12z" />
            <path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 2-1 .5-2.5 0 0 0-1.5-1.5-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z" />
          </g>
        </svg>
      );
    case 'r':
      return (
        <svg viewBox="0 0 45 45" width={size} height={size} className={className} aria-hidden="true">
          <path
            d="M9 39h27v-3H9v3zm3-3v-4.5h21V36H12zm1.5-4.5c-.5-4 1-14 1-14h16s1.5 10 1 14h-18zm-2.5-14.5l1.5-3h23l1.5 3h-26zm0-3h26v-5H33v2.5h-4V9h-3v2.5h-7V9h-3v2.5H11V9H9v5z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'b':
      return (
        <svg viewBox="0 0 45 45" width={size} height={size} className={className} aria-hidden="true">
          <g fill={fill} stroke={stroke} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z" />
            <circle cx="22.5" cy="8" r="2.5" />
          </g>
        </svg>
      );
    case 'n':
      return (
        <svg viewBox="0 0 45 45" width={size} height={size} className={className} aria-hidden="true">
          <path
            d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0-.64 1.42-2 1-1-.31-1.25-1.78-1-3 1.5-2 3-2.5 4-6 1-2.5 6-9 12-7z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'p':
    default:
      return (
        <svg viewBox="0 0 45 45" width={size} height={size} className={className} aria-hidden="true">
          <path
            d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
  }
};

export const ChessPiece: React.FC<PieceProps> = ({
  color,
  type,
  pieceSet,
  className = '',
  size = '100%',
}) => {
  const [globalStyle, setGlobalStyle] = useState<PieceStyleId>(
    () => loadAppearancePreferences().pieceStyle
  );
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  useEffect(() => {
    if (pieceSet) return;
    return subscribeAppearanceChange((prefs) => setGlobalStyle(prefs.pieceStyle));
  }, [pieceSet]);

  const effectiveStyle = pieceSet || globalStyle;
  const src = getPieceAssetUrl(effectiveStyle, color, type);
  const label = `${color === 'w' ? 'White' : 'Black'} ${PIECE_NAMES[type]}`;

  if (failedSrc === src) {
    return (
      <span
        data-piece-fallback={`${effectiveStyle}:${color}${type.toUpperCase()}`}
        aria-label={label}
        style={{ width: size, height: size }}
        className={`inline-flex items-center justify-center ${className}`}
      >
        <FallbackPieceSvg color={color} type={type} size={size} />
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={label}
      draggable={false}
      width={typeof size === 'number' ? size : undefined}
      height={typeof size === 'number' ? size : undefined}
      style={typeof size === 'string' ? { width: size, height: size } : undefined}
      onError={() => setFailedSrc(src)}
      className={`object-contain select-none ${className}`}
    />
  );
};
