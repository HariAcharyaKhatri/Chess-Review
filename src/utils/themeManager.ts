export type ThemeMode = 'dark' | 'light' | 'system';
export type ResolvedTheme = 'dark' | 'light';

const THEME_STORAGE_KEY = 'theme';
const THEME_CHANGE_EVENT = 'chess-theme-change';

let mediaQueryAttached = false;

export function getStoredThemeMode(): ThemeMode {
  try {
    if (typeof localStorage === 'undefined') return 'dark';
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
    return 'dark';
  } catch {
    return 'dark';
  }
}

export function resolveThemeMode(mode: ThemeMode): ResolvedTheme {
  if (mode === 'light') return 'light';
  if (mode === 'dark') return 'dark';
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
  } catch {
    // ignore matchMedia errors in headless environments
  }
  return 'dark';
}

export function applyThemeMode(mode: ThemeMode, persist: boolean = true): ResolvedTheme {
  const resolved = resolveThemeMode(mode);
  if (persist) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(THEME_STORAGE_KEY, mode);
      }
    } catch {
      // ignore storage quota / private mode
    }
  }

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    if (resolved === 'dark') {
      root.classList.add('dark');
      root.classList.remove('light');
    } else {
      root.classList.remove('dark');
      root.classList.add('light');
    }
    root.dataset.themeMode = mode;
    root.dataset.resolvedTheme = resolved;
  }

  if (typeof window !== 'undefined') {
    ensureSystemThemeListener();
    window.dispatchEvent(
      new CustomEvent(THEME_CHANGE_EVENT, {
        detail: { mode, resolved },
      })
    );
  }

  return resolved;
}

export function ensureSystemThemeListener(): void {
  if (mediaQueryAttached || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return;
  }
  try {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => {
      if (getStoredThemeMode() === 'system') {
        applyThemeMode('system', false);
      }
    };
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', handler);
    } else if (typeof (mq as any).addListener === 'function') {
      (mq as any).addListener(handler);
    }
    mediaQueryAttached = true;
  } catch {
    // ignore environments without matchMedia listener support
  }
}

export function subscribeThemeChange(
  listener: (state: { mode: ThemeMode; resolved: ResolvedTheme }) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => {
    const mode = getStoredThemeMode();
    listener({ mode, resolved: resolveThemeMode(mode) });
  };
  window.addEventListener(THEME_CHANGE_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(THEME_CHANGE_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}
