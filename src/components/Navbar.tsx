import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Swords,
  BarChart3,
  Home,
  Settings,
  Scale,
  Sun,
  Moon,
  Monitor,
  GraduationCap,
  Target,
  BookOpen,
  Award,
  Upload,
  Cpu,
  Radio,
  HelpCircle,
  PanelLeftClose,
  PanelLeftOpen,
  ArrowLeft,
  Wrench,
  Library,
  Gamepad2,
  Clock,
} from 'lucide-react';
import { analysisQueue } from '../analysis/analysisQueue';
import {
  applyThemeMode,
  getStoredThemeMode,
  subscribeThemeChange,
  ThemeMode,
} from '../utils/themeManager';

const SIDEBAR_COLLAPSE_KEY = 'chess_review_sidebar_collapsed';

interface SidebarGroup {
  label: string;
  items: Array<{
    path: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    matchPrefix?: string[];
  }>;
}

const SIDEBAR_GROUPS: SidebarGroup[] = [
  {
    label: 'Analyse',
    items: [
      { path: '/', label: 'Home', icon: Home },
      { path: '/play', label: 'Play', icon: Gamepad2, matchPrefix: ['/play'] },
      { path: '/analysis', label: 'Analyse', icon: Cpu, matchPrefix: ['/analysis'] },
      { path: '/review', label: 'Review', icon: Swords, matchPrefix: ['/review'] },
      { path: '/report', label: 'Report', icon: Award, matchPrefix: ['/report'] },
      { path: '/import', label: 'Import', icon: Upload, matchPrefix: ['/import'] },
      { path: '/library', label: 'Library', icon: Library, matchPrefix: ['/library'] },
    ],
  },
  {
    label: 'Learn',
    items: [
      { path: '/coach', label: 'Coach', icon: GraduationCap, matchPrefix: ['/coach'] },
      { path: '/drills', label: 'Drills', icon: Target, matchPrefix: ['/drills'] },
      { path: '/openings', label: 'Openings', icon: BookOpen, matchPrefix: ['/openings'] },
    ],
  },
  {
    label: 'Explore',
    items: [
      { path: '/live', label: 'Live', icon: Radio, matchPrefix: ['/live'] },
      { path: '/player', label: 'Stats', icon: BarChart3, matchPrefix: ['/player', '/players'] },
      { path: '/compare', label: 'Compare', icon: Scale, matchPrefix: ['/compare'] },
      { path: '/compare-formats', label: 'Formats', icon: Clock, matchPrefix: ['/compare-formats'] },
    ],
  },
  {
    label: 'Manage',
    items: [
      { path: '/tools', label: 'Tools', icon: Wrench, matchPrefix: ['/tools'] },
      { path: '/settings', label: 'Settings', icon: Settings, matchPrefix: ['/settings'] },
      { path: '/guide', label: 'Guide', icon: HelpCircle, matchPrefix: ['/guide', '/about'] },
    ],
  },
];

function resolveMobileScreenMeta(pathname: string, search: string): {
  isDetail: boolean;
  title: string;
  fallbackBack: string;
} {
  if (/^\/analysis\/session\/[^/]+\/games/.test(pathname)) {
    return { isDetail: true, title: 'Analysed Games', fallbackBack: pathname.replace(/\/games.*$/, '') };
  }
  if (/^\/analysis\/session\/[^/]+\/opponents/.test(pathname)) {
    return { isDetail: true, title: 'Opponents', fallbackBack: pathname.replace(/\/opponents.*$/, '') };
  }
  if (/^\/analysis\/session\/[^/]+\/abilities\/.+/.test(pathname)) {
    return { isDetail: true, title: 'Ability Detail', fallbackBack: pathname.replace(/\/[^/]+$/, '') };
  }
  if (/^\/analysis\/session\/[^/]+\/abilities/.test(pathname)) {
    return { isDetail: true, title: 'Ability & Radar', fallbackBack: pathname.replace(/\/abilities.*$/, '') };
  }
  if (/^\/analysis\/session\/[^/]+\/moves/.test(pathname)) {
    return { isDetail: true, title: 'Move Statistics', fallbackBack: pathname.replace(/\/moves.*$/, '') };
  }
  if (/^\/analysis\/session\/[^/]+\/diagnostics/.test(pathname)) {
    return { isDetail: true, title: 'Diagnostics', fallbackBack: pathname.replace(/\/diagnostics.*$/, '') };
  }
  if (/^\/analysis\/session\//.test(pathname)) {
    return { isDetail: true, title: 'Batch Analysis', fallbackBack: '/analysis' };
  }
  if (/^\/players?\//.test(pathname)) {
    return { isDetail: true, title: 'Player Profile', fallbackBack: '/player' };
  }
  if (pathname.startsWith('/review') && search.includes('gameId=')) {
    return { isDetail: true, title: 'Game Review', fallbackBack: '/' };
  }
  if (pathname.startsWith('/report')) {
    return { isDetail: true, title: 'Game Report', fallbackBack: '/library' };
  }
  if (pathname.startsWith('/library')) {
    return { isDetail: true, title: 'Saved Library', fallbackBack: '/tools' };
  }
  if (pathname.startsWith('/import')) {
    return { isDetail: true, title: 'Import Games', fallbackBack: '/tools' };
  }
  if (pathname.startsWith('/coach')) {
    return { isDetail: true, title: 'Acharya Hari', fallbackBack: '/tools' };
  }
  if (pathname.startsWith('/drills')) {
    return { isDetail: true, title: 'Drills', fallbackBack: '/tools' };
  }
  if (pathname.startsWith('/openings')) {
    return { isDetail: true, title: 'Openings', fallbackBack: '/tools' };
  }
  if (pathname.startsWith('/compare')) {
    return { isDetail: true, title: 'Compare Players', fallbackBack: '/tools' };
  }
  if (pathname.startsWith('/settings')) {
    return { isDetail: true, title: 'Settings', fallbackBack: '/tools' };
  }
  if (pathname.startsWith('/tools')) {
    return { isDetail: true, title: 'Tools', fallbackBack: '/' };
  }
  if (pathname.startsWith('/guide') || pathname.startsWith('/about')) {
    return { isDetail: true, title: pathname.startsWith('/about') ? 'About' : 'Guide', fallbackBack: '/tools' };
  }
  return { isDetail: false, title: 'ChessReview', fallbackBack: '/' };
}

export const Navbar: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(SIDEBAR_COLLAPSE_KEY);
      if (saved === '1') return true;
      if (saved === '0') return false;
      // Adapt to tablet width cleanly by collapsing automatically below 1024px when unset
      return typeof window !== 'undefined' && window.innerWidth >= 768 && window.innerWidth < 1024;
    } catch {
      return false;
    }
  });
  const [queueStatus, setQueueStatus] = useState(analysisQueue.getStatus());
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredThemeMode());

  useEffect(() => {
    return analysisQueue.subscribe(() => setQueueStatus(analysisQueue.getStatus()));
  }, []);

  useEffect(() => {
    return subscribeThemeChange(({ mode }) => setThemeMode(mode));
  }, []);

  useEffect(() => {
    const onResize = () => {
      try {
        const pinned = localStorage.getItem(SIDEBAR_COLLAPSE_KEY);
        if (pinned === '0' || pinned === '1') return;
        setSidebarCollapsed(window.innerWidth >= 768 && window.innerWidth < 1024);
      } catch {
        // Ignore storage restrictions
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const cycleTheme = () => {
    const next: ThemeMode = themeMode === 'dark' ? 'light' : themeMode === 'light' ? 'system' : 'dark';
    setThemeMode(next);
    applyThemeMode(next, true);
  };

  const toggleSidebarCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  };

  const isNavItemActive = (path: string, matchPrefix?: string[]) => {
    if (path === '/') return location.pathname === '/';
    if (matchPrefix) return matchPrefix.some((p) => location.pathname.startsWith(p));
    return location.pathname.startsWith(path);
  };

  const mobileMeta = resolveMobileScreenMeta(location.pathname, location.search);

  const handleMobileBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate(mobileMeta.fallbackBack);
    }
  };

  return (
    <>
      {/* Desktop & Tablet Left Rail (hidden below md=768px; MobileBottomNav handles phones exclusively) */}
    <aside
        className={`hidden md:flex flex-col shrink-0 bg-nav border-r border-edge sticky top-0 h-screen select-none transition-all duration-150 ${
          sidebarCollapsed ? 'w-16' : 'w-52 lg:w-56'
        }`}
      >
        <div
          className={`h-14 flex items-center border-b border-edge px-3 ${
            sidebarCollapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          <Link to="/" className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-accent flex items-center justify-center shrink-0">
              <Swords className="w-4 h-4 text-accent-fg" />
            </div>
            {!sidebarCollapsed && (
              <span className="font-bold text-base tracking-tight text-ink truncate">
                Chess<span className="text-accent">Review</span>
              </span>
            )}
          </Link>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={toggleSidebarCollapse}
              title="Collapse navigation sidebar"
              aria-label="Collapse navigation sidebar"
              className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
        </div>

        <nav aria-label="Primary Navigation" className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
          {sidebarCollapsed && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={toggleSidebarCollapse}
                title="Expand navigation sidebar"
                aria-label="Expand navigation sidebar"
                className="p-2 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            </div>
          )}

          {SIDEBAR_GROUPS.map((group) => (
            <div key={group.label} className="space-y-1">
              {!sidebarCollapsed && (
                <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  {group.label}
                </div>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isNavItemActive(item.path, item.matchPrefix);
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    title={sidebarCollapsed ? item.label : undefined}
                    aria-current={active ? 'page' : undefined}
                    className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors min-h-[40px] ${
                      sidebarCollapsed ? 'justify-center' : ''
                    } ${
                      active
                        ? 'bg-surface-selected text-accent border border-accent/30'
                        : 'text-ink-secondary hover:text-ink hover:bg-surface-hover border border-transparent'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    {item.path === '/analysis' &&
                      queueStatus.isRunning &&
                      !sidebarCollapsed && (
                        <span className="ml-auto w-2 h-2 rounded-full bg-accent shrink-0" />
                      )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-2.5 border-t border-edge">
          <button
            type="button"
            onClick={cycleTheme}
            aria-label={`Theme: ${themeMode}`}
            title={`Theme: ${themeMode}. Click to switch.`}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 min-h-[40px] rounded-lg border border-edge bg-surface-subtle hover:bg-surface-hover text-xs font-medium text-ink-secondary hover:text-ink transition-colors ${
              sidebarCollapsed ? 'justify-center' : ''
            }`}
          >
            {themeMode === 'light' ? (
              <Sun className="w-4 h-4 text-accent shrink-0" />
            ) : themeMode === 'dark' ? (
              <Moon className="w-4 h-4 text-ink-secondary shrink-0" />
            ) : (
              <Monitor className="w-4 h-4 text-ink-secondary shrink-0" />
            )}
            {!sidebarCollapsed && (
              <span className="truncate">
                Theme: {themeMode === 'light' ? 'Light' : themeMode === 'dark' ? 'Dark' : 'System'}
              </span>
            )}
          </button>
        </div>
      </aside>

      {/* Mobile Compact Header (< md): brand OR back + title, plus at most ONE secondary utility entry (Tools).
          Never duplicates bottom-bar destinations (Live, Stats) or renders a second navigation menu. */}
      <header
        data-testid="mobile-top-header"
        className="md:hidden sticky top-0 z-40 w-full border-b border-edge bg-nav"
      >
        <div className="flex h-14 items-center justify-between gap-2 px-3">
          {mobileMeta.isDetail ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={handleMobileBack}
                aria-label="Go back"
                className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] -ml-1.5 rounded-lg text-ink hover:bg-surface-hover transition-colors shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <span className="font-semibold text-base text-ink truncate">
                {mobileMeta.title}
              </span>
            </div>
          ) : (
            <Link to="/" className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-accent flex items-center justify-center shrink-0">
                <Swords className="w-4 h-4 text-accent-fg" />
              </div>
              <span className="font-bold text-base tracking-tight text-ink truncate">
                Chess<span className="text-accent">Review</span>
              </span>
            </Link>
          )}

          {!location.pathname.startsWith('/tools') && (
            <Link
              to="/tools"
              aria-label="Tools"
              className="inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-lg text-xs font-semibold text-ink-secondary hover:text-ink hover:bg-surface-hover transition-colors shrink-0"
            >
              <Wrench className="w-4 h-4 text-ink-muted" />
              <span>Tools</span>
            </Link>
          )}
        </div>
      </header>
    </>
  );
};
