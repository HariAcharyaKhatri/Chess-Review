import { ChessPlatform } from '../types/chess';

export interface StoredSelectionRef {
  id: string;
  createdAt: string;
  gameIds: string[];
  requestedPlayer?: string;
  requestedPlayerId?: string;
  requestedPlatform?: ChessPlatform | 'local' | 'mixed';
  sourceLabel?: string;
}

const PREFIX = 'chessreview_sel_';
const MAX_STORED_REFS = 25;

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors in private/restricted modes
  }
  return null;
}

export function createSelectionRef(payload: Omit<StoredSelectionRef, 'id' | 'createdAt'>): string {
  const uniqueIds = Array.from(new Set(payload.gameIds.map((id) => id.trim()).filter(Boolean)));
  const id = `sel_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const record: StoredSelectionRef = {
    id,
    createdAt: new Date().toISOString(),
    gameIds: uniqueIds,
    requestedPlayer: payload.requestedPlayer?.trim() || undefined,
    requestedPlayerId: payload.requestedPlayerId?.trim() || undefined,
    requestedPlatform: payload.requestedPlatform,
    sourceLabel: payload.sourceLabel,
  };

  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(`${PREFIX}${id}`, JSON.stringify(record));
      pruneOldSelectionRefs(storage);
    } catch {
      // Ignore quota errors cleanly
    }
  }
  return id;
}

export function readSelectionRef(refId: string | null | undefined): StoredSelectionRef | null {
  if (!refId || !refId.trim()) return null;
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(`${PREFIX}${refId.trim()}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSelectionRef;
    if (!parsed || !Array.isArray(parsed.gameIds)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function pruneOldSelectionRefs(storage: Storage): void {
  try {
    const entries: Array<{ key: string; createdAt: string }> = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key || !key.startsWith(PREFIX)) continue;
      try {
        const val = JSON.parse(storage.getItem(key) || '{}');
        entries.push({ key, createdAt: val.createdAt || '' });
      } catch {
        entries.push({ key, createdAt: '' });
      }
    }
    if (entries.length <= MAX_STORED_REFS) return;
    entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const removeCount = entries.length - MAX_STORED_REFS;
    for (let i = 0; i < removeCount; i += 1) {
      storage.removeItem(entries[i].key);
    }
  } catch {
    // Ignore storage cleanup errors
  }
}
