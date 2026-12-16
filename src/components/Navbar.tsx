import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Swords,
  BarChart3,
  Home,
  Settings,
  Scale,
  Sun,
  Moon,
  Monitor,
  Menu,
  X,
  Target,
  BookOpen,
  Award,
  Upload,
  Cpu,
  Radio,
  ChevronDown,
  HelpCircle,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { analysisQueue } from '../analysis/analysisQueue';
import {
  applyThemeMode,
  getStoredThemeMode,
  subscribeThemeChange,
  ThemeMode,
} from '../utils/themeManager';

const SIDEBAR_COLLAPSE_KEY = 'chess_review_sidebar_collapsed';

export const Navbar: React.FC = () => {
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [queueStatus, setQueueStatus] = useState(analysisQueue.getStatus());
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredThemeMode());
  const moreMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const unsubscribe = analysisQueue.subscribe(() => {
      setQueueStatus(analysisQueue.getStatus());
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    setMoreMenuOpen(false);
    setMobileMenuOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreMenuOpen(false);
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    return subscribeThemeChange(({ mode }) => setThemeMode(mode));
  }, []);

  const cycleTheme = () => {
    const next: ThemeMode = themeMode === 'dark' ? 'light' : themeMode === 'light' ? 'system' : 'dark';
    setThemeMode(next);
    applyThemeMode(next, true);
  };

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const navGroups = [
    {
      label: 'Analyse',
      items: [
        { to: '/', label: 'Home', icon: Home },
        { to: '/import', label: 'Import', icon: Upload },
        { to: '/analysis', label: 'Analyse', icon: Cpu },
        { to: '/review', label: 'Review', icon: Swords },
        { to: '/report', label: 'Report', icon: Award },
      ],
    },
    {
      label: 'Learn',
      items: [
        { to: '/drills', label: 'Drills', icon: Target },
        { to: '/openings', label: 'Openings', icon: BookOpen },
      ],
    },
    {
      label: 'Explore',
      items: [
        { to: '/live', label: 'Live', icon: Radio },
        { to: '/player', label: 'Stats', icon: BarChart3 },
        { to: '/compare', label: 'Compare', icon: Scale },
      ],
    },
    {
      label: 'Manage',
      items: [
        { to: '/settings', label: 'Settings', icon: Settings },
        { to: '/about', label: 'Guide', icon: HelpCircle },
      ],
    },
  ];

  const allLinks = navGroups.flatMap((g) => g.items);

  const isRouteActive = (to: string) => {
    if (to === '/') return location.pathname === '/';
    if (to === '/player') return location.pathname === '/player' || location.pathname.startsWith('/player/') || location.pathname.startsWith('/players');
    if (to === '/about') return location.pathname === '/about' || location.pathname === '/guide';
    return location.pathname === to || location.pathname.startsWith(`${to}/`);
  };

  const ThemeIcon = themeMode === 'light' ? Sun : themeMode === 'dark' ? Moon : Monitor;
  const themeLabel = themeMode === 'light' ? 'Light' : themeMode === 'dark' ? 'Dark' : 'System';

  return (
    <>
      {/* Desktop Collapsible Navigation Sidebar */}
      <aside
        aria-label="Primary sidebar navigation"
        className={`hidden md:flex flex-col shrink-0 bg-nav border-r border-edge sticky top-0 h-screen z-40 transition-all duration-200 ${
          sidebarCollapsed ? 'w-[68px]' : 'w-56'
        }`}
      >
        {/* Brand + Collapse Toggle */}
        <div className="h-14 px-3 border-b border-edge flex items-center justify-between gap-2">
          <Link to="/" className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-accent text-accent-fg flex items-center justify-center shrink-0">
              <Swords className="h-5 w-5" />
            </div>
            {!sidebarCollapsed && (
              <span className="text-base font-extrabold tracking-tight text-ink truncate">
                Chess<span className="text-accent">Review</span>
              </span>
            )}
          </Link>

          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? 'Expand navigation sidebar' : 'Collapse navigation sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-lg text-ink-secondary hover:text-ink hover:bg-surface-hover cursor-pointer shrink-0"
          >
            {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        {/* Grouped Vertical Links */}
        <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-4" aria-label="Desktop navigation">
          {navGroups.map((group) => (
            <div key={group.label} className="space-y-1">
              {!sidebarCollapsed && (
                <div className="px-2.5 text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                  {group.label}
                </div>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isRouteActive(item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    title={sidebarCollapsed ? item.label : undefined}
                    className={`flex items-center ${
                      sidebarCollapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
                    } py-2 rounded-xl text-sm font-semibold transition-colors ${
                      active
                        ? 'bg-surface-selected text-accent border border-accent/30 font-bold'
                        : 'text-ink-secondary hover:text-ink hover:bg-surface-hover'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Sidebar Footer: Queue Status + Theme Switcher */}
        <div className="p-2.5 border-t border-edge space-y-2">
          {queueStatus.isRunning && (
            <Link
              to="/analysis"
              className="flex items-center justify-center gap-2 px-2.5 py-1.5 rounded-xl bg-surface-selected border border-accent/40 text-accent text-xs font-mono"
            >
              <span className="h-2 w-2 rounded-full bg-accent animate-pulse shrink-0" />
              {!sidebarCollapsed && (
                <span className="truncate">
                  {queueStatus.isPaused ? 'Paused' : `${queueStatus.completedCount}/${queueStatus.totalCount} queued`}
                </span>
              )}
            </Link>
          )}

          <button
            type="button"
            onClick={cycleTheme}
            aria-label="Toggle theme"
            title={`Theme: ${themeLabel} (click to switch)`}
            className={`w-full flex items-center ${
              sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3'
            } py-2 rounded-xl bg-surface border border-edge hover:bg-surface-hover text-ink text-xs font-semibold cursor-pointer transition-colors`}
          >
            <span className="inline-flex items-center gap-2">
              <ThemeIcon className="h-4 w-4 text-accent shrink-0" />
              {!sidebarCollapsed && <span>Theme: {themeLabel}</span>}
            </span>
          </button>
        </div>
      </aside>

      {/* Mobile Header (< md): single top bar — no simultaneous duplicate desktop bar */}
      <header className="md:hidden sticky top-0 z-40 w-full border-b border-edge bg-nav">
        <div className="flex h-14 items-center justify-between gap-1 px-2.5 max-w-full">
          <Link to="/" className="flex items-center gap-1.5 shrink-0 min-w-0">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-accent-fg shrink-0">
              <Swords className="h-4 w-4" />
            </div>
            <span className="text-sm font-extrabold tracking-tight text-ink">
              Chess<span className="text-accent">Review</span>
            </span>
          </Link>

          <div className="flex items-center gap-0.5 shrink-0" ref={moreMenuRef}>
            <Link
              to="/live"
              className={`px-1.5 py-1 rounded-lg text-[11px] font-semibold ${
                isRouteActive('/live') ? 'bg-surface-selected text-accent' : 'text-ink-secondary hover:text-ink'
              }`}
            >
              Live
            </Link>
            <Link
              to="/player"
              className={`px-1.5 py-1 rounded-lg text-[11px] font-semibold ${
                isRouteActive('/player') ? 'bg-surface-selected text-accent' : 'text-ink-secondary hover:text-ink'
              }`}
            >
              Stats
            </Link>

            <div className="relative">
              <button
                type="button"
                onClick={() => setMoreMenuOpen((v) => !v)}
                aria-expanded={moreMenuOpen}
                aria-haspopup="menu"
                aria-label="More navigation pages"
                className="flex items-center gap-0.5 px-1.5 py-1 rounded-lg text-[11px] font-semibold text-ink-secondary hover:text-ink hover:bg-surface-hover cursor-pointer"
              >
                <span>More</span>
                <ChevronDown className={`h-3 w-3 transition-transform ${moreMenuOpen ? 'rotate-180' : ''}`} />
              </button>

              {moreMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-48 rounded-xl border border-edge-strong bg-surface shadow-2xl py-1.5 z-50"
                >
                  {allLinks.map((link) => {
                    const Icon = link.icon;
                    const active = isRouteActive(link.to);
                    return (
                      <Link
                        key={link.to}
                        to={link.to}
                        role="menuitem"
                        onClick={() => setMoreMenuOpen(false)}
                        className={`flex items-center gap-2 px-3 py-2 text-xs font-semibold ${
                          active ? 'bg-surface-selected text-accent' : 'text-ink hover:bg-surface-hover'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 text-accent shrink-0" />
                        <span>{link.label}</span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={cycleTheme}
              aria-label="Toggle mobile theme"
              title={`Theme: ${themeLabel}`}
              className="rounded-lg p-1.5 bg-surface border border-edge text-ink hover:bg-surface-hover cursor-pointer shrink-0"
            >
              <ThemeIcon className="h-3.5 w-3.5 text-accent" />
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="rounded-lg p-1.5 text-ink-secondary hover:text-ink hover:bg-surface-hover cursor-pointer shrink-0"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-edge bg-surface px-3 py-3 grid grid-cols-2 gap-1.5 shadow-xl">
            {allLinks.map((link) => {
              const Icon = link.icon;
              const active = isRouteActive(link.to);
              return (
                <Link
                  key={link.to}
                  to={link.to}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold ${
                    active ? 'bg-surface-selected text-accent border border-accent/30' : 'text-ink hover:bg-surface-hover'
                  }`}
                >
                  <Icon className="h-4 w-4 text-accent shrink-0" />
                  <span>{link.label}</span>
                </Link>
              );
            })}
          </div>
        )}
      </header>
    </>
  );
};
