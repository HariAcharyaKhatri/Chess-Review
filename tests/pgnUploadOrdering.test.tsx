import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ImportPage } from '../src/pages/ImportPage';
import { storageService } from '../src/storage/indexedDb';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each(['valid replacement', 'invalid replacement', 'late read error'])(
  'keeps the latest PGN selection when reads finish out of order (%s)',
  async (scenario) => {
    vi.spyOn(storageService, 'getAllGames').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue([]);
    const save = vi.spyOn(storageService, 'saveGamesIdempotent');
    const reads: ControlledReader[] = [];
    class ControlledReader {
      onload?: (event: { target: { result: string } }) => void;
      onerror?: () => void;
      readAsText() { reads.push(this); }
    }
    vi.stubGlobal('FileReader', ControlledReader);
    const { container } = render(<MemoryRouter><ImportPage /></MemoryRouter>);
    const input = container.querySelector('input[accept=".pgn"]')!;
    const pgn = (moves: string, player: string) =>
      '[Event "Upload ordering"]\n[White "' + player + '"]\n[Black "QA"]\n[Result "*"]\n\n' + moves;

    fireEvent.change(input, { target: { files: [new File([], 'older.pgn')] } });
    fireEvent.change(input, { target: { files: [new File([], 'newer.pgn')] } });
    expect(reads).toHaveLength(2);

    const invalid = scenario === 'invalid replacement';
    const newer = pgn(invalid ? '1. e5 *' : '1. d4 d5 *', 'Newer QA');
    await act(async () => reads[1].onload?.({ target: { result: newer } }));
    if (invalid) expect(screen.getAllByText(/Failed to parse PGN/).length).toBeGreaterThan(0);
    else expect(screen.getByText(/from "newer\.pgn"/)).toBeInTheDocument();

    await act(async () => {
      if (scenario === 'late read error') reads[0].onerror?.();
      else reads[0].onload?.({ target: { result: pgn('1. e4 e5 *', 'Older QA') } });
    });

    expect(container.querySelector('textarea')).toHaveValue(newer);
    expect(screen.queryByText(/from "older\.pgn"|Could not read the selected PGN file/)).not.toBeInTheDocument();
    if (invalid) {
      expect(screen.getAllByText(/Failed to parse PGN/).length).toBeGreaterThan(0);
      expect(screen.queryByRole('button', { name: /^Import Selected/ })).not.toBeInTheDocument();
    } else {
      expect(screen.getByText(/from "newer\.pgn"/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Import Selected (1)' })).toBeInTheDocument();
    }
    expect(save).not.toHaveBeenCalled();
  },
);
