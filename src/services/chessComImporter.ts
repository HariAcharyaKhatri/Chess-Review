import { GameMetadata, TimeClass } from '../types/chess';
import { PgnParser } from '../chess/pgnParser';

export interface ChessComProfile {
  player_id?: number;
  username: string;
  name?: string;
  avatar?: string;
  country?: string;
  title?: string;
  fide?: number;
  joined?: number;
  last_online?: number;
  url: string;
  status: string;
}

export interface ChessComRatingStat {
  last?: { rating: number; date: number; rd?: number };
  best?: { rating: number; date: number; game?: string };
  record?: { win: number; loss: number; draw: number };
}

export interface ChessComStatsResponse {
  chess_bullet?: ChessComRatingStat;
  chess_blitz?: ChessComRatingStat;
  chess_rapid?: ChessComRatingStat;
  chess_daily?: ChessComRatingStat;
  chess960_daily?: ChessComRatingStat;
  fide?: number;
  tactics?: { highest?: { rating: number; date: number }; lowest?: { rating: number; date: number } };
  puzzle_rush?: { best?: { total_attempts: number; score: number } };
}

export interface PlatformImportResult {
  games: GameMetadata[];
  retrievedCount: number;
  failedCount: number;
  unsupportedCount: number;
  archiveErrors: string[];
  gameErrors: { index: number; reason: string; preview: string }[];
}

export class ChessComImporter {
  private static BASE_URL = 'https://api.chess.com/pub';

  /**
   * Validates username and retrieves profile info.
   */
  static async getProfile(username: string): Promise<ChessComProfile> {
    const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!cleanUsername) {
      throw new Error('A valid Chess.com username is required.');
    }

    try {
      const res = await fetch(`${this.BASE_URL}/player/${encodeURIComponent(cleanUsername)}`);
      if (res.status === 404) {
        throw new Error(`Chess.com player "${cleanUsername}" was not found.`);
      }
      if (res.status === 429) {
        throw new Error('Chess.com API rate limit reached. Please wait a moment and try again.');
      }
      if (!res.ok) {
        throw new Error(`Chess.com request failed with status: ${res.status}`);
      }
      return await res.json();
    } catch (err: any) {
      if (err.name === 'TypeError' && err.message.includes('fetch')) {
        throw new Error('Network error or CORS restriction connecting to Chess.com. You can also import games directly using PGN upload.');
      }
      throw err;
    }
  }

  /**
   * Retrieves public format ratings and lifetime W/L/D stats from Chess.com.
   */
  static async getPlayerStats(username: string): Promise<ChessComStatsResponse> {
    const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!cleanUsername) {
      throw new Error('A valid Chess.com username is required.');
    }
    const res = await fetch(`${this.BASE_URL}/player/${encodeURIComponent(cleanUsername)}/stats`);
    if (res.status === 404) {
      throw new Error(`Chess.com stats for "${cleanUsername}" were not found.`);
    }
    if (res.status === 429) {
      throw new Error('Chess.com API rate limit reached. Please wait a moment and try again.');
    }
    if (!res.ok) {
      throw new Error(`Chess.com stats request failed with status: ${res.status}`);
    }
    return await res.json();
  }

  /**
   * Fetches public games from Chess.com archives in reverse chronological order
   * until `maxGames` eligible games are collected or archives are exhausted.
   */
  static async fetchGamesDetailed(
    username: string,
    maxGames: number = 50,
    maxMonths?: number,
    options?: { timeClasses?: TimeClass[] }
  ): Promise<PlatformImportResult> {
    const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!cleanUsername) {
      throw new Error('A valid Chess.com username is required.');
    }

    let archivesRes: Response;
    try {
      archivesRes = await fetch(`${this.BASE_URL}/player/${encodeURIComponent(cleanUsername)}/games/archives`);
    } catch (err: any) {
      throw new Error(
        `Network error connecting to Chess.com (${err?.message || 'fetch failed'}). You can also import games directly using PGN upload.`
      );
    }

    if (archivesRes.status === 404) {
      throw new Error(`Player "${cleanUsername}" does not exist on Chess.com.`);
    }
    if (archivesRes.status === 429) {
      throw new Error('Rate limit exceeded on Chess.com. Please wait a moment before fetching again.');
    }
    if (!archivesRes.ok) {
      throw new Error(`Failed to fetch game archives (HTTP ${archivesRes.status}).`);
    }

    const { archives } = (await archivesRes.json()) as { archives: string[] };
    if (!archives || archives.length === 0) {
      return {
        games: [],
        retrievedCount: 0,
        failedCount: 0,
        unsupportedCount: 0,
        archiveErrors: [],
        gameErrors: [],
      };
    }

    const recentArchives =
      maxMonths && maxMonths > 0
        ? archives.slice(-maxMonths).reverse()
        : [...archives].reverse();

    const allGames: GameMetadata[] = [];
    const seenIds = new Set<string>();
    const archiveErrors: string[] = [];
    const gameErrors: { index: number; reason: string; preview: string }[] = [];
    let retrievedCount = 0;
    let unsupportedCount = 0;

    const allowedClasses =
      options?.timeClasses && options.timeClasses.length > 0
        ? new Set(options.timeClasses.map((t) => t.toLowerCase()))
        : null;

    for (const archiveUrl of recentArchives) {
      if (allGames.length >= maxGames) break;

      try {
        const monthRes = await fetch(archiveUrl);
        if (monthRes.status === 429) {
          archiveErrors.push(`Rate limited while fetching archive ${archiveUrl}`);
          break;
        }
        if (!monthRes.ok) {
          archiveErrors.push(`Archive ${archiveUrl} returned HTTP ${monthRes.status}`);
          continue;
        }

        const data = await monthRes.json();
        const gamesList: any[] = Array.isArray(data.games) ? data.games : [];

        // Sort within archive newest-first by end_time
        const sortedMonth = [...gamesList].sort((a, b) => (b.end_time || 0) - (a.end_time || 0));

        for (const g of sortedMonth) {
          if (allGames.length >= maxGames) break;
          retrievedCount++;

          if (g.rules && g.rules !== 'chess') {
            unsupportedCount++;
            gameErrors.push({
              index: retrievedCount,
              reason: `Unsupported Chess.com variant "${g.rules}"`,
              preview: g.url || `${g.white?.username || '?'} vs ${g.black?.username || '?'}`,
            });
            continue;
          }

          if (!g.pgn) {
            gameErrors.push({
              index: retrievedCount,
              reason: 'Missing PGN payload in Chess.com response',
              preview: g.url || `${g.white?.username || '?'} vs ${g.black?.username || '?'}`,
            });
            continue;
          }

          const rawId = g.url ? g.url.split('/').pop() || g.uuid : g.uuid || `${g.end_time || Date.now()}`;
          const gameId = `chesscom_${rawId}`;
          if (seenIds.has(gameId)) continue;
          seenIds.add(gameId);

          try {
            const parsed = PgnParser.parseGame(g.pgn, gameId);
            parsed.metadata.platform = 'chesscom';
            parsed.metadata.sourceGameId = String(rawId);
            parsed.metadata.url = g.url;
            if (g.white?.uuid) parsed.metadata.whiteUuid = String(g.white.uuid);
            if (g.black?.uuid) parsed.metadata.blackUuid = String(g.black.uuid);
            if (typeof g.white?.rating === 'number') parsed.metadata.whiteElo = g.white.rating;
            if (typeof g.black?.rating === 'number') parsed.metadata.blackElo = g.black.rating;
            if (typeof g.end_time === 'number' && Number.isFinite(g.end_time)) {
              parsed.metadata.endTime = g.end_time * 1000;
            }

            const tcDetails = PgnParser.parseTimeControlDetails(
              g.time_control || parsed.metadata.timeControl,
              parsed.metadata.event
            );
            if (g.time_class) {
              const apiTc = g.time_class.toLowerCase() as TimeClass;
              parsed.metadata.timeClass = apiTc;
              const tcSuffix = g.time_control ? ` — ${tcDetails.display.replace(/^[^—]+—\s*/, '')}` : '';
              parsed.metadata.timeControlDisplay = `${apiTc.charAt(0).toUpperCase() + apiTc.slice(1)}${tcSuffix}`;
            } else {
              parsed.metadata.timeClass = tcDetails.timeClass;
              parsed.metadata.timeControlDisplay = tcDetails.display;
            }
            if (!parsed.metadata.timeControl && g.time_control) {
              parsed.metadata.timeControl = g.time_control;
            }

            // IMPORTANT: Apply time-control filter BEFORE enforcing the requested game limit!
            if (allowedClasses && !allowedClasses.has(parsed.metadata.timeClass.toLowerCase())) {
              continue;
            }

            allGames.push(parsed.metadata);
          } catch (err: any) {
            gameErrors.push({
              index: retrievedCount,
              reason: err?.message || 'Failed to parse Chess.com PGN',
              preview: g.url || `Game #${retrievedCount}`,
            });
          }
        }
      } catch (err: any) {
        archiveErrors.push(`Failed to fetch ${archiveUrl}: ${err?.message || err}`);
      }
    }

    // Sort strictly newest-first by endTime (falling back to date)
    allGames.sort((a, b) => {
      const ta = a.endTime ?? (Date.parse(a.date.replace(/\./g, '-')) || 0);
      const tb = b.endTime ?? (Date.parse(b.date.replace(/\./g, '-')) || 0);
      return tb - ta;
    });

    return {
      games: allGames.slice(0, maxGames),
      retrievedCount,
      failedCount: gameErrors.length,
      unsupportedCount,
      archiveErrors,
      gameErrors,
    };
  }

  /**
   * Backward-compatible wrapper returning only the parsed games array.
   */
  static async fetchGames(
    username: string,
    maxMonths?: number,
    maxGames: number = 50
  ): Promise<GameMetadata[]> {
    const res = await this.fetchGamesDetailed(username, maxGames, maxMonths);
    return res.games;
  }
}
