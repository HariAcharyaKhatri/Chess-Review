import { EngineSettings } from '../types/chess';

export type PieceStyleId = 'chessnut' | 'cburnett' | 'merida' | 'fantasy';
export type BoardThemeId = 'green' | 'brown' | 'blue' | 'slate' | 'tournament' | 'minimal';
export type AnimationSpeed = 'fast' | 'normal' | 'none';

export interface AppearancePreferences {
  pieceStyle: PieceStyleId;
  boardTheme: BoardThemeId;
  showCoordinates: boolean;
  animationSpeed: AnimationSpeed;
  showLegalMoveMarkers: boolean;
  showLastMoveHighlight: boolean;
}

export interface PieceSetMetadata {
  id: PieceStyleId;
  name: string;
  author: string;
  license: string;
  sourceUrl: string;
  description: string;
}

export interface BoardThemeDefinition {
  id: BoardThemeId;
  name: string;
  lightHex: string;
  darkHex: string;
  lightBgClass: string;
  darkBgClass: string;
  coordOnLightClass: string;
  coordOnDarkClass: string;
}

export const PIECE_SET_CATALOG: PieceSetMetadata[] = [
  {
    id: 'chessnut',
    name: 'Chessnut',
    author: 'Alexis Luengas',
    license: 'Apache 2.0',
    sourceUrl: 'https://github.com/LexLuengas/chessnut-pieces',
    description: 'Clean, modern Staunton-proportioned vectors designed for high legibility at all board sizes.',
  },
  {
    id: 'cburnett',
    name: 'Cburnett Classic',
    author: 'Colin M.L. Burnett',
    license: 'GPLv2+',
    sourceUrl: 'https://github.com/lichess-org/lila/tree/53953fcd5d9881193286eec0be9c98bd02413464/public/piece/cburnett',
    description: 'Timeless crisp tournament vector silhouettes familiar across international analysis platforms.',
  },
  {
    id: 'merida',
    name: 'Merida Tournament',
    author: 'Armando Hernandez Marroquin',
    license: 'GPLv2+',
    sourceUrl: 'https://github.com/lichess-org/lila/tree/53953fcd5d9881193286eec0be9c98bd02413464/public/piece/merida',
    description: 'Traditional weighted woodblock Staunton proportions with strong dark/light interior detail.',
  },
  {
    id: 'fantasy',
    name: 'Fantasy',
    author: 'Maurizio Monge',
    license: 'MIT',
    sourceUrl: 'https://github.com/maurimo/chess-art',
    description: 'Distinctive sculpted silhouettes with expressive crowns and knights.',
  },
];

export const BOARD_THEMES: Record<BoardThemeId, BoardThemeDefinition> = {
  green: {
    id: 'green',
    name: 'Classic Green',
    lightHex: '#EEEED2',
    darkHex: '#769656',
    lightBgClass: 'bg-[#eeeed2]',
    darkBgClass: 'bg-[#769656]',
    coordOnLightClass: 'text-[#5b7640]',
    coordOnDarkClass: 'text-[#eeeed2]',
  },
  brown: {
    id: 'brown',
    name: 'Walnut Brown',
    lightHex: '#F0D9B5',
    darkHex: '#B58863',
    lightBgClass: 'bg-[#f0d9b5]',
    darkBgClass: 'bg-[#b58863]',
    coordOnLightClass: 'text-[#8c6240]',
    coordOnDarkClass: 'text-[#f0d9b5]',
  },
  blue: {
    id: 'blue',
    name: 'Ocean Blue',
    lightHex: '#EAE9D2',
    darkHex: '#4B7399',
    lightBgClass: 'bg-[#eae9d2]',
    darkBgClass: 'bg-[#4b7399]',
    coordOnLightClass: 'text-[#395b7a]',
    coordOnDarkClass: 'text-[#eae9d2]',
  },
  slate: {
    id: 'slate',
    name: 'Neutral Gray',
    lightHex: '#DEE3E6',
    darkHex: '#6E7B8B',
    lightBgClass: 'bg-[#dee3e6]',
    darkBgClass: 'bg-[#6e7b8b]',
    coordOnLightClass: 'text-[#4e5968]',
    coordOnDarkClass: 'text-[#f1f5f9]',
  },
  tournament: {
    id: 'tournament',
    name: 'FIDE Tournament',
    lightHex: '#E8E8E2',
    darkHex: '#4F7A42',
    lightBgClass: 'bg-[#e8e8e2]',
    darkBgClass: 'bg-[#4f7a42]',
    coordOnLightClass: 'text-[#3a5c30]',
    coordOnDarkClass: 'text-[#e8e8e2]',
  },
  minimal: {
    id: 'minimal',
    name: 'Minimal Grey',
    lightHex: '#F3F4F6',
    darkHex: '#9CA3AF',
    lightBgClass: 'bg-[#f3f4f6]',
    darkBgClass: 'bg-[#9ca3af]',
    coordOnLightClass: 'text-[#4b5563]',
    coordOnDarkClass: 'text-[#f9fafb]',
  },
};

export const DEFAULT_APPEARANCE_PREFS: AppearancePreferences = {
  pieceStyle: 'chessnut',
  boardTheme: 'green',
  showCoordinates: true,
  animationSpeed: 'normal',
  showLegalMoveMarkers: true,
  showLastMoveHighlight: true,
};

const APPEARANCE_STORAGE_KEY = 'chess_review_appearance_v1';
const APPEARANCE_CHANGE_EVENT = 'chess-appearance-change';
const preloadedSets = new Set<string>();

export function isValidPieceStyle(val: unknown): val is PieceStyleId {
  return val === 'chessnut' || val === 'cburnett' || val === 'merida' || val === 'fantasy';
}

export function isValidBoardTheme(val: unknown): val is BoardThemeId {
  return (
    val === 'green' ||
    val === 'brown' ||
    val === 'blue' ||
    val === 'slate' ||
    val === 'tournament' ||
    val === 'minimal'
  );
}

export function loadAppearancePreferences(): AppearancePreferences {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_APPEARANCE_PREFS };
    const raw = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APPEARANCE_PREFS };
    const parsed = JSON.parse(raw);
    return {
      pieceStyle: isValidPieceStyle(parsed?.pieceStyle) ? parsed.pieceStyle : DEFAULT_APPEARANCE_PREFS.pieceStyle,
      boardTheme: isValidBoardTheme(parsed?.boardTheme) ? parsed.boardTheme : DEFAULT_APPEARANCE_PREFS.boardTheme,
      showCoordinates:
        typeof parsed?.showCoordinates === 'boolean' ? parsed.showCoordinates : DEFAULT_APPEARANCE_PREFS.showCoordinates,
      animationSpeed:
        parsed?.animationSpeed === 'fast' || parsed?.animationSpeed === 'none' || parsed?.animationSpeed === 'normal'
          ? parsed.animationSpeed
          : DEFAULT_APPEARANCE_PREFS.animationSpeed,
      showLegalMoveMarkers:
        typeof parsed?.showLegalMoveMarkers === 'boolean'
          ? parsed.showLegalMoveMarkers
          : DEFAULT_APPEARANCE_PREFS.showLegalMoveMarkers,
      showLastMoveHighlight:
        typeof parsed?.showLastMoveHighlight === 'boolean'
          ? parsed.showLastMoveHighlight
          : DEFAULT_APPEARANCE_PREFS.showLastMoveHighlight,
    };
  } catch {
    return { ...DEFAULT_APPEARANCE_PREFS };
  }
}

export function saveAppearancePreferences(partial: Partial<AppearancePreferences>): AppearancePreferences {
  const next: AppearancePreferences = {
    ...loadAppearancePreferences(),
    ...partial,
  };
  if (!isValidPieceStyle(next.pieceStyle)) next.pieceStyle = DEFAULT_APPEARANCE_PREFS.pieceStyle;
  if (!isValidBoardTheme(next.boardTheme)) next.boardTheme = DEFAULT_APPEARANCE_PREFS.boardTheme;

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage quota errors
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(APPEARANCE_CHANGE_EVENT, { detail: next }));
  }

  return next;
}

export function syncAppearanceFromSettings(settings: Partial<EngineSettings>): AppearancePreferences {
  return saveAppearancePreferences({
    boardTheme: isValidBoardTheme(settings.boardTheme) ? settings.boardTheme : undefined,
    pieceStyle: isValidPieceStyle(settings.pieceStyle) ? settings.pieceStyle : undefined,
    showCoordinates: typeof settings.showCoordinates === 'boolean' ? settings.showCoordinates : undefined,
    animationSpeed: settings.animationSpeed,
    showLegalMoveMarkers:
      typeof settings.showLegalMoveMarkers === 'boolean' ? settings.showLegalMoveMarkers : undefined,
    showLastMoveHighlight:
      typeof settings.showLastMoveHighlight === 'boolean' ? settings.showLastMoveHighlight : undefined,
  });
}

export function subscribeAppearanceChange(listener: (prefs: AppearancePreferences) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => listener(loadAppearancePreferences());
  window.addEventListener(APPEARANCE_CHANGE_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(APPEARANCE_CHANGE_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}

/**
 * Resolves a piece SVG asset URL safely across localhost ('/'), relative Vite builds ('./'),
 * and GitHub Pages project subpaths ('/Chess-Review/').
 */
export function getPieceAssetUrl(
  pieceStyle: PieceStyleId,
  color: 'w' | 'b',
  type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k',
  baseUrl?: string
): string {
  const effectiveStyle: PieceStyleId = isValidPieceStyle(pieceStyle) ? pieceStyle : 'chessnut';
  const pieceCode = `${color}${type.toUpperCase()}`;
  const rawBase =
    baseUrl ??
    ((typeof import.meta !== 'undefined' && (import.meta as any).env?.BASE_URL) || './');

  const normalized = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  return `${normalized}pieces/${effectiveStyle}/${pieceCode}.svg`;
}

export function preloadPieceSet(pieceStyle: PieceStyleId): void {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return;
  if (!isValidPieceStyle(pieceStyle) || preloadedSets.has(pieceStyle)) return;
  preloadedSets.add(pieceStyle);
  const colors: ('w' | 'b')[] = ['w', 'b'];
  const types: ('p' | 'n' | 'b' | 'r' | 'q' | 'k')[] = ['k', 'q', 'r', 'b', 'n', 'p'];
  for (const c of colors) {
    for (const t of types) {
      const img = new Image();
      img.src = getPieceAssetUrl(pieceStyle, c, t);
    }
  }
}
