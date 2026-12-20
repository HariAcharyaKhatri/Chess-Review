import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Home, Swords, Cpu, Radio, BarChart3 } from 'lucide-react';

interface BottomNavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  matchPaths: string[];
}

const MOBILE_NAV_ITEMS: BottomNavItem[] = [
  { to: '/', label: 'Home', icon: Home, matchPaths: ['/'] },
  { to: '/review', label: 'Review', icon: Swords, matchPaths: ['/review', '/report'] },
  { to: '/analysis', label: 'Analyse', icon: Cpu, matchPaths: ['/analysis'] },
  { to: '/live', label: 'Live', icon: Radio, matchPaths: ['/live'] },
  { to: '/player', label: 'Stats', icon: BarChart3, matchPaths: ['/player', '/players'] },
];

export const MobileBottomNav: React.FC = () => {
  const location = useLocation();

  const isActive = (item: BottomNavItem) => {
    if (item.to === '/') return location.pathname === '/';
    return item.matchPaths.some((prefix) => location.pathname.startsWith(prefix));
  };

  return (
    <nav
      aria-label="Primary Mobile Navigation"
      data-testid="mobile-bottom-nav"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-nav/95 backdrop-blur-md border-t border-edge pb-[max(0.25rem,env(safe-area-inset-bottom))]"
    >
      <div className="grid grid-cols-5 gap-1 px-1.5 py-1.5">
        {MOBILE_NAV_ITEMS.map((item) => {
          const active = isActive(item);
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-lg text-[11px] font-medium transition-colors min-h-[48px] ${
                active
                  ? 'text-accent bg-surface-selected'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Icon className={`w-5 h-5 ${active ? 'text-accent' : ''}`} />
              <span className="truncate leading-tight">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};
