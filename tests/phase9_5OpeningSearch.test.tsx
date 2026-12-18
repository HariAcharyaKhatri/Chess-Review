import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { normalizeOpeningSearchMoves } from '../src/chess/openings';
import { OpeningsPage } from '../src/pages/OpeningsPage';
import { DEFAULT_SETTINGS, storageService } from '../src/storage/indexedDb';

describe('Phase 9.5 — CR-961 Opening Search Move Number Normalization', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  it('normalizes move numbers, dots, spacing, and annotations accurately', () => {
    expect(normalizeOpeningSearchMoves('1. e4 e5 2. Nf3 Nc6 3. Bb5')).toBe('e4 e5 nf3 nc6 bb5');
    expect(normalizeOpeningSearchMoves('1.e4 e5 2.Nf3')).toBe('e4 e5 nf3');
    expect(normalizeOpeningSearchMoves('1... c5 2. Nf3')).toBe('c5 nf3');
    expect(normalizeOpeningSearchMoves('e4 c5')).toBe('e4 c5');
  });

  it('OpeningsPage search matches Ruy Lopez on numbered PGN queries and shows empty notice when unmatched', async () => {
    vi.spyOn(storageService, 'getAllGames').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue([]);
    vi.spyOn(storageService, 'getSettings').mockResolvedValue(DEFAULT_SETTINGS);

    render(
      <MemoryRouter initialEntries={['/openings']}>
        <Routes>
          <Route path="/openings" element={<OpeningsPage />} />
        </Routes>
      </MemoryRouter>
    );

    const searchInput = await screen.findByPlaceholderText(/Search .*openings \(name, ECO, moves\)/i);
    fireEvent.change(searchInput, { target: { value: '1. e4 e5 2. Nf3 Nc6 3. Bb5' } });

    await waitFor(() =>
      expect(screen.getAllByText(/Ruy Lopez|Spanish Game/i).length).toBeGreaterThan(0)
    );

    // Checklist #11: Also match numbered Queen's Gambit query
    fireEvent.change(searchInput, { target: { value: '1. d4 d5 2. c4' } });
    await waitFor(() =>
      expect(screen.getAllByText(/Queen's Gambit/i).length).toBeGreaterThan(0)
    );

    // Works with ECO and name too
    fireEvent.change(searchInput, { target: { value: 'C65' } });
    await waitFor(() => expect(screen.getAllByText(/C65/i).length).toBeGreaterThan(0));

    // Unmatched displays clear empty notice
    fireEvent.change(searchInput, { target: { value: '1. z9 z9' } });
    await waitFor(() => expect(screen.getByText(/No matching openings found/i)).toBeInTheDocument());
  });
});
