import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Home,
  Gamepad2,
  Swords,
  GraduationCap,
  MoreHorizontal,
  X,
  Cpu,
  BarChart3,
  Scale,
  Clock,
  BookOpen,
  Target,
  Library,
  Radio,
  Upload,
  Settings,
  Wrench,
} from 'lucide-react';

const MORE_ITEMS = [
  { to: '/analysis', label: 'Analysis', icon: Cpu },
  { to: '/player', label: 'Statistics', icon: BarChart3 },
  { to: '/compare', label: 'Compare', icon: Scale },
  { to: '/compare-formats', label: 'Formats', icon: Clock },
  { to: '/openings', label: 'Openings', icon: BookOpen },
  { to: '/drills', label: 'Drills', icon: Target },
  { to: '/library', label: 'Library', icon: Library },
  { to: '/live', label: 'Live', icon: Radio },
  { to: '/import', label: 'Import', icon: Upload },
  { to: '/tools', label: 'Tools', icon: Wrench },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export const MobileBottomNav: React.FC = () => {
  const location = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);

  const isActive = (prefixes: string[]) => {
    if (prefixes[0] === '/') return location.pathname === '/';
    return prefixes.some((p) => location.pathname.startsWith(p));
  };

  const navItems = [
    { to: '/', label: 'Home', icon: Home, prefixes: ['/'] },
    { to: '/play', label: 'Play', icon: Gamepad2, prefixes: ['/play'] },
    { to: '/review', label: 'Review', icon: Swords, prefixes: ['/review', '/report'] },
    { to: '/coach', label: 'Coach', icon: GraduationCap, prefixes: ['/coach'] },
  ];

  const isMoreActive = MORE_ITEMS.some((i) => location.pathname.startsWith(i.to));

  return (
    <>
      {moreOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end"
          onClick={() => setMoreOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="More navigation links"
        >
          <div
            className="w-full bg-surface border-t border-edge rounded-t-2xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-ink">More</span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close menu"
                className="p-2 rounded-lg text-ink-muted hover:text-ink"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {MORE_ITEMS.map(({ to, label, icon: Icon }) => {
                const active = location.pathname.startsWith(to);
                return (
                  <Link
                    key={to}
                    to={to}
                    onClick={() => setMoreOpen(false)}
                    className={`flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-xl border text-xs font-medium min-h-[60px] ${
                      active
                        ? 'bg-surface-selected border-accent/40 text-accent'
                        : 'bg-app border-edge text-ink-secondary hover:text-ink'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                    <span className="truncate">{label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <nav
        aria-label="Primary Mobile Navigation"
        data-testid="mobile-bottom-nav"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-nav/95 backdrop-blur-md border-t border-edge pb-[max(0.25rem,env(safe-area-inset-bottom))]"
      >
        <div className="grid grid-cols-5 gap-1 px-1.5 py-1.5">
          {navItems.map((item) => {
            const active = isActive(item.prefixes);
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={active ? 'page' : undefined}
                onClick={() => setMoreOpen(false)}
                className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-lg text-[11px] font-medium transition-colors min-h-[48px] ${
                  active ? 'text-accent bg-surface-selected' : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? 'text-accent' : ''}`} />
                <span className="truncate leading-tight">{item.label}</span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            aria-expanded={moreOpen}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-lg text-[11px] font-medium transition-colors min-h-[48px] cursor-pointer ${
              moreOpen || isMoreActive ? 'text-accent bg-surface-selected' : 'text-ink-muted hover:text-ink'
            }`}
          >
            <MoreHorizontal className="w-5 h-5" />
            <span className="truncate leading-tight">More</span>
          </button>
        </div>
      </nav>
    </>
  );
};
