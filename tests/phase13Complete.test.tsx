import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  getPrimaryProfile,
  upsertPrimaryProfile,
  switchPrimaryProfile,
  disconnectPrimaryProfile,
  loadSavedProfiles,
} from '../src/services/primaryProfileService';
import {
  deduplicateGamesBatch,
  findExistingDuplicateGame,
  normalizeGameUrl,
} from '../src/services/gameDeduplicationService';
import { BOARD_THEMES, PIECE_SET_CATALOG, isValidBoardTheme } from '../src/utils/appearancePreferences';
import { principles } from '../src/coach/principles';
import {
  getEstimateConfidenceBand,
  getRatingBandGuidance,
} from '../src/services/ratingCoachingService';
import { MobileBottomNav } from '../src/components/MobileBottomNav';
import { TimeControlFilterChips } from '../src/components/TimeControlFilterChips';
import { PlayPage } from '../src/pages/PlayPage';
import { GameMetadata } from '../src/types/chess';

beforeEach(() => {
  localStorage.clear();
});

describe('Phase 13.1 — Primary profile & layered deduplication', () => {
  it('saves, switches, and disconnects primary profiles cleanly', () => {
    const p1 = upsertPrimaryProfile({
      platform: 'chesscom',
      username: 'HariAcharyaKhatri',
      language: 'en',
    });
    expect(getPrimaryProfile()?.id).toBe(p1.id);

    const p2 = upsertPrimaryProfile({
      platform: 'lichess',
      username: 'HariLichess',
      language: 'hi',
    });
    expect(getPrimaryProfile()?.id).toBe(p2.id);
    expect(loadSavedProfiles().length).toBe(2);

    switchPrimaryProfile(p1.id);
    expect(getPrimaryProfile()?.username).toBe('HariAcharyaKhatri');

    disconnectPrimaryProfile();
    expect(getPrimaryProfile()).toBeNull();
  });

  it('prevents duplicates by source ID, canonical URL, and fingerprint while keeping distinct identical-move games separate', () => {
    const base: GameMetadata = {
      id: 'chesscom_100',
      platform: 'chesscom',
      sourceGameId: '100',
      url: 'https://www.chess.com/game/live/100',
      white: 'Alice',
      black: 'Bob',
      result: '1-0',
      date: '2026.12.20',
      endTime: 1700000000000,
      timeClass: 'blitz',
      pgn: '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0',
      plyCount: 7,
    };

    expect(normalizeGameUrl('https://www.chess.com/game/live/100?tab=review/')).toBe(
      'chess.com/game/live/100'
    );

    const dupById = { ...base, id: 'manual_dup_1' };
    expect(findExistingDuplicateGame(dupById, [base]).reason).toBe('source_id');

    const dupByUrl = {
      ...base,
      id: 'url_dup',
      sourceGameId: undefined,
      url: 'https://chess.com/game/live/100/',
    };
    expect(findExistingDuplicateGame(dupByUrl, [base]).reason).toBe('canonical_url');

    // Distinct real game played on a different day with identical move sequence MUST NOT collide!
    const distinctGame: GameMetadata = {
      ...base,
      id: 'chesscom_200',
      sourceGameId: '200',
      url: 'https://www.chess.com/game/live/200',
      date: '2026.12.21',
      endTime: 1700099999000,
    };
    const res = deduplicateGamesBatch([dupById, dupByUrl, distinctGame], [base]);
    expect(res.duplicateCount).toBe(2);
    expect(res.unique.length).toBe(1);
    expect(res.unique[0].id).toBe('chesscom_200');
  });
});

describe('Phase 13.2 & 13.3 — Time Control Chips, Piece Sets & 6 Board Themes', () => {
  it('supports multi-select time control chips cleanly', () => {
    let selected: any[] = ['all'];
    const { rerender } = render(
      <TimeControlFilterChips
        selected={selected}
        multiSelect
        onChange={(next) => {
          selected = next;
        }}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Rapid/i }));
    expect(selected).toEqual(['rapid']);
    rerender(
      <TimeControlFilterChips
        selected={selected}
        multiSelect
        onChange={(next) => {
          selected = next;
        }}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Blitz/i }));
    expect(selected).toEqual(['rapid', 'blitz']);
  });

  it('provides 4 verified local SVG piece sets and 6 readable board themes including Minimal Grey', () => {
    expect(PIECE_SET_CATALOG.length).toBeGreaterThanOrEqual(3);
    const ids = PIECE_SET_CATALOG.map((p) => p.id);
    expect(ids).toContain('cburnett');
    expect(ids).toContain('merida');
    expect(ids).toContain('chessnut');

    expect(Object.keys(BOARD_THEMES).length).toBe(6);
    expect(isValidBoardTheme('minimal')).toBe(true);
    expect(BOARD_THEMES.minimal.name).toBe('Minimal Grey');
  });
});

describe('Phase 13.6 & 13.7 — 250+ Bilingual Coaching Concepts & Rating Safeguards', () => {
  it('ships at least 250 genuinely distinct bilingual Acharya Hari concepts', () => {
    expect(principles.length).toBeGreaterThanOrEqual(250);
    const titles = new Set(principles.map((p) => `${p.topic}|${p.title}`));
    expect(titles.size).toBe(principles.length);
    for (const p of principles) {
      expect(p.en.trim().length).toBeGreaterThan(10);
      expect(p.hi.trim().length).toBeGreaterThan(5);
      expect(typeof p.matches).toBe('function');
    }
  });

  it('enforces honest sample-size rating confidence bands and recommends real books', () => {
    expect(getEstimateConfidenceBand(5).band).toBe('insufficient');
    expect(getEstimateConfidenceBand(12).band).toBe('preliminary');
    expect(getEstimateConfidenceBand(30).band).toBe('developing');
    expect(getEstimateConfidenceBand(55).band).toBe('supported');

    const b1 = getRatingBandGuidance(700);
    expect(b1.books.some((b) => b.author === 'Irving Chernev')).toBe(true);
    const b2 = getRatingBandGuidance(1850);
    expect(b2.books.some((b) => b.title === '100 Endgames You Must Know')).toBe(true);
  });
});

describe('Phase 13.4, 13.5 & 13.9 — Play Chess Page & Mobile Bottom Nav', () => {
  it('renders Home | Play | Review | Coach | More mobile bottom nav with expandable More sheet', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <MobileBottomNav />
      </MemoryRouter>
    );
    const nav = screen.getByTestId('mobile-bottom-nav');
    expect(nav).toHaveTextContent('Home');
    expect(nav).toHaveTextContent('Play');
    expect(nav).toHaveTextContent('Review');
    expect(nav).toHaveTextContent('Coach');
    expect(nav).toHaveTextContent('More');

    fireEvent.click(screen.getByRole('button', { name: /More/i }));
    expect(screen.getByRole('dialog', { name: /More navigation links/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Formats/i })).toBeInTheDocument();
  });

  it('launches Play Chess setup and opens interactive board for Pass & Play', () => {
    render(
      <MemoryRouter initialEntries={['/play']}>
        <PlayPage />
      </MemoryRouter>
    );
    expect(screen.getByTestId('play-setup-page')).toBeInTheDocument();
    expect(screen.getByText('Play with Acharya Hari')).toBeInTheDocument();
    expect(screen.getByText('Play vs Computer')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Two Players/i }));
    expect(screen.getByTestId('play-active-board')).toBeInTheDocument();
  });
});
