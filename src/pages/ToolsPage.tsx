import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Upload,
  Library,
  Scale,
  GraduationCap,
  Target,
  BookOpen,
  FileBarChart2,
  Cpu,
  Settings,
  HelpCircle,
  Info,
  Sun,
  Moon,
  Monitor,
  ChevronRight,
} from 'lucide-react';
import { storageService } from '../storage/indexedDb';
import { AnalysisSession } from '../types/chess';
import { buildBatchSubRoute } from '../utils/routes';
import { getStoredThemeMode, ThemeMode } from '../utils/themeManager';

export const ToolsPage: React.FC = () => {
  const [libraryCount, setLibraryCount] = useState<number | null>(null);
  const [latestSession, setLatestSession] = useState<AnalysisSession | null>(null);
  const [themeMode] = useState<ThemeMode>(() => getStoredThemeMode());

  useEffect(() => {
    let active = true;
    Promise.all([storageService.getAllGames(), storageService.getAllSessions()])
      .then(([games, sessions]) => {
        if (!active) return;
        setLibraryCount(games.length);
        const sorted = [...sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        const preferred =
          sorted.find((s) => s.status === 'running' || s.status === 'paused' || s.status === 'stopped') ||
          sorted[0] ||
          null;
        setLatestSession(preferred);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const diagnosticsTarget = latestSession
    ? buildBatchSubRoute(latestSession.id, 'diagnostics')
    : '/analysis';

  const sections = [
    {
      title: 'Games & Data',
      items: [
        {
          to: '/import',
          title: 'Import Games',
          subtitle: 'Chess.com, Lichess, PGN paste or file, FEN position',
          icon: Upload,
        },
        {
          to: '/library',
          title: 'Saved Library',
          subtitle:
            libraryCount !== null
              ? `${libraryCount} saved game${libraryCount === 1 ? '' : 's'} · search, manage, repair`
              : 'Browse, search, and manage saved PGNs',
          icon: Library,
        },
      ],
    },
    {
      title: 'Training & Study',
      items: [
        {
          to: '/coach',
          title: 'Acharya Hari',
          subtitle: 'Personal lessons, practice and chess ideas',
          icon: GraduationCap,
        },
        {
          to: '/drills',
          title: 'Drills & Puzzles',
          subtitle: 'Tactical puzzles generated from your mistakes and critical moments',
          icon: Target,
        },
        {
          to: '/openings',
          title: 'Opening Academy',
          subtitle: 'ECO catalog, transposition tree, repertoire trainer & prep',
          icon: BookOpen,
        },
        {
          to: '/compare',
          title: 'Compare Players',
          subtitle: 'Head-to-head radars, rating timelines & time-control splits',
          icon: Scale,
        },
      ],
    },
    {
      title: 'Analysis & Telemetry',
      items: [
        {
          to: '/report',
          title: 'Game Reports',
          subtitle: 'Full single-game intelligence breakdowns & move statistics',
          icon: FileBarChart2,
        },
        {
          to: diagnosticsTarget,
          title: 'Engine Diagnostics',
          subtitle: latestSession
            ? `Inspect Stockfish workers & telemetry for ${latestSession.title}`
            : 'Open Batch Analysis to inspect Stockfish workers & benchmarks',
          icon: Cpu,
        },
      ],
    },
    {
      title: 'Preferences & Help',
      items: [
        {
          to: '/settings',
          title: 'Settings & Appearance',
          subtitle: `Theme (${themeMode}), Stockfish depth & engine options`,
          icon: Settings,
          badgeIcon: themeMode === 'light' ? Sun : themeMode === 'dark' ? Moon : Monitor,
        },
        {
          to: '/guide',
          title: 'User Guide',
          subtitle: 'How Chess Review accuracy, Stockfish & Maia analysis work',
          icon: HelpCircle,
        },
        {
          to: '/about',
          title: 'About Chess Review',
          subtitle: 'Local-first privacy & open-source engine methodology',
          icon: Info,
        },
      ],
    },
  ];

  return (
    <div className="max-w-4xl mx-auto px-4 py-5 space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl sm:text-2xl font-bold text-ink tracking-tight">Tools & Library</h1>
        <p className="text-sm text-ink-secondary">
          Secondary study rooms, saved games management, engine diagnostics, and appearance settings.
        </p>
      </div>

      <div className="space-y-5">
        {sections.map((section) => (
          <section key={section.title} className="space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted px-1">
              {section.title}
            </h2>
            <div className="bg-surface border border-edge rounded-xl divide-y divide-edge overflow-hidden">
              {section.items.map((item) => {
                const Icon = item.icon;
                const BadgeIcon = item.badgeIcon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className="flex items-center justify-between gap-3 px-4 py-3.5 min-h-[56px] hover:bg-surface-hover transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-lg bg-surface-subtle border border-edge flex items-center justify-center shrink-0 text-accent">
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-ink flex items-center gap-2">
                          <span className="truncate">{item.title}</span>
                          {BadgeIcon && <BadgeIcon className="w-3.5 h-3.5 text-ink-muted shrink-0" />}
                        </div>
                        <div className="text-xs text-ink-muted line-clamp-1">{item.subtitle}</div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
                  </Link>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
};
