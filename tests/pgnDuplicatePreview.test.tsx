import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ImportPage } from '../src/pages/ImportPage';
import { storageService } from '../src/storage/indexedDb';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each(['paste', 'file'])('previews an identical game once in a mixed PGN (%s)', async (mode) => {
  vi.spyOn(storageService, 'getAllGames').mockResolvedValue([]);
  vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue([]);
  const save = vi.spyOn(storageService, 'saveGamesIdempotent');
  const { container } = render(<MemoryRouter><ImportPage /></MemoryRouter>);
  const game = '[Event "Same File"]\n[White "Duplicate Preview White"]\n[Black "Duplicate Preview Black"]\n[Result "*"]\n\n1. d4 d5 *';
  const invalid = '[Event "Illegal game"]\n[Result "*"]\n\n1. e5 *';
  const text = [game, invalid, game].join('\n\n');
  if (mode === 'paste') {
    fireEvent.change(screen.getByRole('textbox', { name: /paste pgn text/i }), { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: 'Parse & Preview PGN' }));
  } else {
    const input = container.querySelector('input[accept=".pgn"]')!;
    fireEvent.change(input, { target: { files: [new File([text], 'mixed.pgn')] } });
  }
  expect(await screen.findByRole('button', { name: 'Import Selected (1)' })).toBeInTheDocument();
  expect(screen.getAllByRole('checkbox', { name: /Duplicate Preview White/ })).toHaveLength(1);
  expect(screen.getByText('Selected: 1/1')).toBeInTheDocument();
  expect(screen.getByText(/1 repeated PGN entr/)).toBeInTheDocument();
  expect(screen.getByText('Game #2:')).toBeInTheDocument();
  expect(save).not.toHaveBeenCalled();
});
