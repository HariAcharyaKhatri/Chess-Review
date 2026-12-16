import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Swords,
  BarChart3,
  Search,
  Settings,
  Scale,
  Sun,
  Moon,
  Menu,
  X,
  Target,
  BookOpen,
  Award,
  Upload,
  Cpu,
  Radio,
  ChevronDown,
} from 'lucide-react';
import { analysisQueue } from '../analysis/analysisQueue';

export const Navbar: React.FC = () => {
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [queueStatus, setQueueStatus] = useState(analysisQueue.getStatus());
  const [isDark, setIsDark] = useState(true);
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
    // Theme setup
    const isSavedDark = localStorage.getItem('theme') !== 'light';
    setIsDark(isSavedDark);
    if (isSavedDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, []);

  const toggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    if (nextDark) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  };

  const navLinks = [
    { to: '/', label: 'Home', icon: Search },
    { to: '/import', label: 'Import', icon: Upload },
    { to: '/analysis', label: 'Analyse', icon: Cpu },
    { to: '/review', label: 'Review', icon: Swords },
    { to: '/report', label: 'Report', icon: Award },
    { to: '/drills', label: 'Drills', icon: Target },
    { to: '/openings', label: 'Openings', icon: BookOpen },
    { to: '/live', label: 'Live', icon: Radio },
    { to: '/player', label: 'Stats', icon: BarChart3 },
    { to: '/compare', label: 'Compare', icon: Scale },
    { to: '/settings', label: 'Settings', icon: Settings },
  ];

  // Ensure Live and Stats remain directly visible even on compact desktop/tablet bars!
  const compactPrimaryPaths = new Set(['/import', '/analysis', '/review', '/live', '/player']);
  const laptopPrimaryPaths = new Set(['/', '/import', '/analysis', '/review', '/report', '/live', '/player', '/drills']);

  const compactPrimaryLinks = navLinks.filter((l) => compactPrimaryPaths.has(l.to));
  const compactOverflowLinks = navLinks.filter((l) => !compactPrimaryPaths.has(l.to));

  const laptopPrimaryLinks = navLinks.filter((l) => laptopPrimaryPaths.has(l.to));
  const laptopOverflowLinks = navLinks.filter((l) => !laptopPrimaryPaths.has(l.to));

  const isRouteActive = (to: string) =>
    to === '/' ? location.pathname === '/' : location.pathname === to || location.pathname.startsWith(`${to}/`);

  const laptopOverflowActive = laptopOverflowLinks.some((l) => isRouteActive(l.to));
  const compactOverflowActive = compactOverflowLinks.some((l) => isRouteActive(l.to));

  return (
    <header className="sticky top-0 z-40 w-full border-b border-slate-800 bg-slate-900/90 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/90">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-3 sm:px-6 lg:px-8">
        {/* Brand */}
        <Link to="/" className="flex items-center gap-2 group shrink-0">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-400 text-white shadow-lg shadow-emerald-500/20 group-hover:scale-105 transition-transform">
            <Swords className="h-4.5 w-4.5" />
          </div>
          <div>
            <span className="text-base sm:text-lg font-bold tracking-tight text-white">Chess<span className="text-emerald-400">Review</span></span>
          </div>
        </Link>

        {/* Wide Desktop Navigation (>=1280px): all 11 links */}
        <nav className="hidden xl:flex items-center gap-1" aria-label="Primary navigation">
          {navLinks.map((link) => {
            const Icon = link.icon;
            const isActive = isRouteActive(link.to);
            return (
              <Link
                key={link.to}
                to={link.to}
                className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  isActive
                    ? 'bg-slate-800 text-emerald-400 dark:bg-slate-800 font-bold'
                    : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{link.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Laptop & Tablet Navigation (768px..1279px): always keeps Stats & Live visible + More menu */}
        <div className="hidden md:flex xl:hidden items-center gap-1 min-w-0" ref={moreMenuRef}>
          {/* 1024px..1279px (lg) primary set */}
          <nav className="hidden lg:flex items-center gap-1" aria-label="Laptop navigation">
            {laptopPrimaryLinks.map((link) => {
              const Icon = link.icon;
              const isActive = isRouteActive(link.to);
              return (
                <Link
                  key={link.to}
                  to={link.to}
                  className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                    isActive
                      ? 'bg-slate-800 text-emerald-400 font-bold'
                      : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{link.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* 768px..1023px (md) compact priority set */}
          <nav className="flex lg:hidden items-center gap-1" aria-label="Tablet navigation">
            {compactPrimaryLinks.map((link) => {
              const Icon = link.icon;
              const isActive = isRouteActive(link.to);
              return (
                <Link
                  key={link.to}
                  to={link.to}
                  className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                    isActive
                      ? 'bg-slate-800 text-emerald-400 font-bold'
                      : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{link.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Overflow More Dropdown (all remaining pages reachable in 1 click) */}
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMoreMenuOpen((v) => !v)}
              aria-expanded={moreMenuOpen}
              aria-haspopup="menu"
              aria-label="More navigation pages"
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                (laptopOverflowActive || compactOverflowActive)
                  ? 'bg-slate-800 text-emerald-400 font-bold'
                  : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
              }`}
            >
              <span>More</span>
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${moreMenuOpen ? 'rotate-180' : ''}`} />
            </button>

            {moreMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-48 rounded-xl border border-slate-700 bg-slate-900 shadow-2xl py-1.5 z-50"
              >
                <div className="hidden lg:block">
                  {laptopOverflowLinks.map((link) => {
                    const Icon = link.icon;
                    const isActive = isRouteActive(link.to);
                    return (
                      <Link
                        key={link.to}
                        to={link.to}
                        role="menuitem"
                        onClick={() => setMoreMenuOpen(false)}
                        className={`flex items-center gap-2 px-3 py-2 text-xs font-semibold transition-colors ${
                          isActive
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'text-slate-200 hover:bg-slate-800 hover:text-white'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        <span>{link.label}</span>
                      </Link>
                    );
                  })}
                </div>
                <div className="block lg:hidden">
                  {compactOverflowLinks.map((link) => {
                    const Icon = link.icon;
                    const isActive = isRouteActive(link.to);
                    return (
                      <Link
                        key={link.to}
                        to={link.to}
                        role="menuitem"
                        onClick={() => setMoreMenuOpen(false)}
                        className={`flex items-center gap-2 px-3 py-2 text-xs font-semibold transition-colors ${
                          isActive
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'text-slate-200 hover:bg-slate-800 hover:text-white'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        <span>{link.label}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right side controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Active Queue indicator */}
          {queueStatus.isRunning && (
            <Link
              to="/analysis"
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[11px] font-mono animate-pulse"
            >
              <span className="h-2 w-2 rounded-full bg-emerald-400"></span>
              <span className="hidden sm:inline">
                {queueStatus.isPaused ? 'Paused' : `Stockfish (${queueStatus.completedCount}/${queueStatus.totalCount})`}
              </span>
            </Link>
          )}

          {/* Theme Toggle */}
          <button
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
          >
            {isDark ? <Sun className="h-4.5 w-4.5 text-amber-400" /> : <Moon className="h-4.5 w-4.5 text-slate-400" />}
          </button>

          {/* Mobile menu button */}
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Menu Dropdown (<768px) */}
      {mobileMenuOpen && (
        <div className="md:hidden border-b border-slate-800 bg-slate-900/95 px-4 pt-2 pb-4 grid grid-cols-2 sm:grid-cols-3 gap-1 shadow-2xl">
          {navLinks.map((link) => {
            const Icon = link.icon;
            const isActive = isRouteActive(link.to);
            return (
              <Link
                key={link.to}
                to={link.to}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold ${
                  isActive
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 text-emerald-400" />
                <span>{link.label}</span>
              </Link>
            );
          })}
        </div>
      )}
    </header>
  );
};
