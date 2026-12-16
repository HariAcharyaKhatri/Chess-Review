import { GameMetadata, TimeClass } from '../types/chess';
import { PgnParser } from '../chess/pgnParser';
import { PlatformImportResult } from './chessComImporter';

export interface LichessPerfStat {
  games?: number;
  rating?: number;
  rd?: number;
  prog?: number;
  prov?: boolean;
}

export interface LichessUser {
  id: string;
  username: string;
  title?: string;
  online?: boolean;
  url?: string;
  createdAt?: number;
  seenAt?: number;
  profile?: {
    realName?: string;
    country?: string;
    location?: string;
    fideRating?: number;
    uscfRating?: number;
    ecfRating?: number;
  };
  count?: {
    all?: number;
    rated?: number;
    win?: number;
    loss?: number;
    draw?: number;
  };
  perfs?: Record<string, LichessPerfStat>;
}

export interface LichessRatingHistorySeries {
  name: string;
  points: Array<[number, number, number, number]>; // [year, month(0-based), day, rating]
}

export class LichessImporter {
  private static BASE_URL = 'https://lichess.org/api';

  /**
   * Retrieves Lichess user information.
   */
  static async getUser(username: string): Promise<LichessUser> {
    const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!cleanUsername) {
      throw new Error('A valid Lichess username is required.');
    }
    const res = await fetch(`${this.BASE_URL}/user/${encodeURIComponent(cleanUsername)}`);
    if (res.status === 404) {
      throw new Error(`Lichess player "${cleanUsername}" was not found.`);
    }
    if (res.status === 429) {
      throw new Error('Lichess rate limit reached. Please wait a minute before retrying.');
    }
    if (!res.ok) {
      throw new Error(`Failed to fetch Lichess profile (HTTP ${res.status}).`);
    }
    return await res.json();
  }

  /**
   * Fetches public Lichess rating history time-series across formats.
   */
  static async getRatingHistory(username: string): Promise<LichessRatingHistorySeries[]> {
    const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!cleanUsername) {
      throw new Error('A valid Lichess username is required.');
    }
    const res = await fetch(`${this.BASE_URL}/user/${encodeURIComponent(cleanUsername)}/rating-history`);
    if (!res.ok) {
      if (res.status === 404) return [];
      if (res.status === 429) throw new Error('Lichess rate limit reached. Please try again shortly.');
      throw new Error(`Failed to fetch Lichess rating history (HTTP ${res.status}).`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  /**
   * Fetches public games from Lichess with detailed NDJSON validation and error reporting.
   */
  static async fetchGamesDetailed(
    username: string,
    maxGames: number = 50,
    perfType?: string
  ): Promise<PlatformImportResult> {
    const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!cleanUsername) {
      throw new Error('A valid Lichess username is required.');
    }
    let url = `${this.BASE_URL}/games/user/${encodeURIComponent(cleanUsername)}?max=${maxGames}&pgnInJson=true&clocks=true&opening=true`;
    if (perfType) {
      url += `&perfType=${encodeURIComponent(perfType)}`;
    }

    let res: Response;
    try {
      res = await fetch(url, {
        headers: {
          Accept: 'application/x-ndjson',
        },
      });
    } catch (err: any) {
      throw new Error(
        `Network error connecting to Lichess (${err?.message || 'fetch failed'}). You can also import games directly using PGN upload.`
      );
    }

    if (res.status === 404) {
      throw new Error(`Lichess user "${cleanUsername}" does not exist.`);
    }
    if (res.status === 429) {
      throw new Error('Lichess rate limit reached. Please wait a moment and try again.');
    }
    if (!res.ok) {
      throw new Error(`Failed to fetch Lichess games (HTTP ${res.status}).`);
    }

    const text = await res.text();
    const lines = text.split('\n').filter((line) => line.trim().length > 0);
    const games: GameMetadata[] = [];
    const gameErrors: { index: number; reason: string; preview: string }[] = [];
    let unsupportedCount = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      try {
        const item = JSON.parse(line);
        if (item.variant && item.variant !== 'standard') {
          unsupportedCount++;
          gameErrors.push({
            index: i + 1,
            reason: `Unsupported Lichess variant "${item.variant}"`,
            preview: `https://lichess.org/${item.id || ''}`,
          });
          continue;
        }
        if (!item.pgn) {
          gameErrors.push({
            index: i + 1,
            reason: 'Missing PGN field in Lichess NDJSON record',
            preview: `https://lichess.org/${item.id || ''}`,
          });
          continue;
        }

        const parsed = PgnParser.parseGame(item.pgn, `lichess_${item.id}`);
        parsed.metadata.platform = 'lichess';
        parsed.metadata.sourceGameId = item.id;
        parsed.metadata.url = `https://lichess.org/${item.id}`;
        if (typeof item.lastMoveAt === 'number' || typeof item.createdAt === 'number') {
          parsed.metadata.endTime = item.lastMoveAt || item.createdAt;
        }
        const wPlayer = item.players?.white;
        const bPlayer = item.players?.black;
        if (typeof wPlayer?.rating === 'number') {
          parsed.metadata.whiteBeforeRating = wPlayer.rating;
          parsed.metadata.whiteElo =
            typeof wPlayer.ratingDiff === 'number' ? wPlayer.rating + wPlayer.ratingDiff : wPlayer.rating;
          if (typeof wPlayer.ratingDiff === 'number') {
            parsed.metadata.whiteRatingDiff = wPlayer.ratingDiff;
          }
        }
        if (typeof bPlayer?.rating === 'number') {
          parsed.metadata.blackBeforeRating = bPlayer.rating;
          parsed.metadata.blackElo =
            typeof bPlayer.ratingDiff === 'number' ? bPlayer.rating + bPlayer.ratingDiff : bPlayer.rating;
          if (typeof bPlayer.ratingDiff === 'number') {
            parsed.metadata.blackRatingDiff = bPlayer.ratingDiff;
          }
        }
        if (item.speed) {
          const speedTc = (item.speed === 'ultraBullet' ? 'bullet' : item.speed) as TimeClass;
          parsed.metadata.timeClass = speedTc;
          if (item.clock && typeof item.clock.initial === 'number') {
            const tcStr = `${item.clock.initial}+${item.clock.increment || 0}`;
            parsed.metadata.timeControl = tcStr;
            const tcDetails = PgnParser.parseTimeControlDetails(tcStr);
            parsed.metadata.timeControlDisplay = `${speedTc.charAt(0).toUpperCase() + speedTc.slice(1)} — ${tcDetails.display.replace(/^[^—]+—\s*/, '')}`;
          } else {
            parsed.metadata.timeControlDisplay = speedTc.charAt(0).toUpperCase() + speedTc.slice(1);
          }
        }
        if (item.opening?.name) {
          parsed.metadata.openingName = item.opening.name;
        }
        if (item.opening?.eco) {
          parsed.metadata.eco = item.opening.eco;
        }
        games.push(parsed.metadata);
      } catch (err: any) {
        gameErrors.push({
          index: i + 1,
          reason: err?.message || 'Malformed Lichess NDJSON record',
          preview: line.slice(0, 60),
        });
      }
    }

    games.sort((a, b) => (b.endTime || 0) - (a.endTime || 0));

    return {
      games,
      retrievedCount: lines.length,
      failedCount: gameErrors.length,
      unsupportedCount,
      archiveErrors: [],
      gameErrors,
    };
  }

  /**
   * Backward-compatible wrapper returning only the parsed games array.
   */
  static async fetchGames(
    username: string,
    maxGames: number = 50,
    perfType?: string
  ): Promise<GameMetadata[]> {
    const res = await this.fetchGamesDetailed(username, maxGames, perfType);
    return res.games;
  }
}
