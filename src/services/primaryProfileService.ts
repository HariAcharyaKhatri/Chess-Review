import { ChessPlatform } from '../types/chess';

export type PreferredLanguage = 'en' | 'hi';

export interface PrimaryProfile {
  id: string;
  platform: 'chesscom' | 'lichess' | 'guest';
  username: string;
  language: PreferredLanguage;
  autoSyncOnOpen: boolean;
  autoAnalyseNewGames: boolean;
  defaultSyncLimit: number;
  defaultTimeControls: string[];
  connectedAt: string;
  lastSyncAt?: string;
  lastSyncSummary?: string;
  isPrimary: boolean;
}

const PROFILES_KEY = 'chess_review_profiles_v1';
const ONBOARDING_DISMISSED_KEY = 'chess_review_onboarding_done_v1';
const PROFILE_EVENT = 'chess-primary-profile-change';

export function buildProfileId(platform: 'chesscom' | 'lichess' | 'guest', username: string): string {
  if (platform === 'guest') return 'guest_local';
  return `${platform}_${username.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '')}`;
}

export function loadSavedProfiles(): PrimaryProfile[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveProfilesList(profiles: PrimaryProfile[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
    }
  } catch {
    // ignore storage quota
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PROFILE_EVENT, { detail: profiles }));
  }
}

export function getPrimaryProfile(): PrimaryProfile | null {
  const list = loadSavedProfiles();
  return list.find((p) => p.isPrimary) || null;
}

export function hasCompletedOnboarding(): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    return localStorage.getItem(ONBOARDING_DISMISSED_KEY) === '1' || getPrimaryProfile() !== null;
  } catch {
    return true;
  }
}

export function markOnboardingCompleted(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ONBOARDING_DISMISSED_KEY, '1');
    }
  } catch {
    // ignore
  }
}

export function upsertPrimaryProfile(params: {
  platform: 'chesscom' | 'lichess' | 'guest';
  username: string;
  language: PreferredLanguage;
  autoSyncOnOpen?: boolean;
  autoAnalyseNewGames?: boolean;
  defaultSyncLimit?: number;
  defaultTimeControls?: string[];
}): PrimaryProfile {
  const cleanName = params.platform === 'guest' ? 'Guest' : params.username.trim();
  const id = buildProfileId(params.platform, cleanName);
  const existing = loadSavedProfiles();
  const prev = existing.find((p) => p.id === id);

  const profile: PrimaryProfile = {
    id,
    platform: params.platform,
    username: cleanName,
    language: params.language,
    autoSyncOnOpen: params.autoSyncOnOpen ?? prev?.autoSyncOnOpen ?? (params.platform !== 'guest'),
    autoAnalyseNewGames: params.autoAnalyseNewGames ?? prev?.autoAnalyseNewGames ?? false,
    defaultSyncLimit: params.defaultSyncLimit ?? prev?.defaultSyncLimit ?? 50,
    defaultTimeControls: params.defaultTimeControls ?? prev?.defaultTimeControls ?? [],
    connectedAt: prev?.connectedAt || new Date().toISOString(),
    lastSyncAt: prev?.lastSyncAt,
    lastSyncSummary: prev?.lastSyncSummary,
    isPrimary: true,
  };

  const next = existing
    .filter((p) => p.id !== id)
    .map((p) => ({ ...p, isPrimary: false }));
  next.unshift(profile);

  saveProfilesList(next);
  markOnboardingCompleted();
  return profile;
}

export function switchPrimaryProfile(profileId: string): PrimaryProfile | null {
  const list = loadSavedProfiles();
  const target = list.find((p) => p.id === profileId);
  if (!target) return null;
  const next = list.map((p) => ({ ...p, isPrimary: p.id === profileId }));
  saveProfilesList(next);
  return { ...target, isPrimary: true };
}

export function removeProfile(profileId: string): void {
  const list = loadSavedProfiles().filter((p) => p.id !== profileId);
  if (list.length > 0 && !list.some((p) => p.isPrimary)) {
    list[0].isPrimary = true;
  }
  saveProfilesList(list);
}

export function updatePrimaryProfileMeta(partial: Partial<Pick<PrimaryProfile, 'language' | 'lastSyncAt' | 'lastSyncSummary' | 'autoSyncOnOpen' | 'autoAnalyseNewGames' | 'defaultSyncLimit' | 'defaultTimeControls'>>): PrimaryProfile | null {
  const list = loadSavedProfiles();
  const idx = list.findIndex((p) => p.isPrimary);
  if (idx === -1) return null;
  const updated = { ...list[idx], ...partial };
  list[idx] = updated;
  saveProfilesList(list);
  return updated;
}

export function disconnectPrimaryProfile(): void {
  const list = loadSavedProfiles().map((p) => ({ ...p, isPrimary: false }));
  saveProfilesList(list);
}

export function subscribePrimaryProfile(listener: (profile: PrimaryProfile | null) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => listener(getPrimaryProfile());
  window.addEventListener(PROFILE_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(PROFILE_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}

export function profilePlatformToChessPlatform(p: PrimaryProfile['platform']): ChessPlatform {
  return p === 'chesscom' || p === 'lichess' ? p : 'manual';
}
