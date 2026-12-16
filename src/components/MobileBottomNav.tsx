import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Home,
  Swords,
  Cpu,
  Radio,
  BarChart3,
} from 'lucide-react';

export const MobileBottomNav: React.FC = () => {
  const location = useLocation();

  const items = [
    { to: '/', label: 'Home', icon: Home },
    { to: '/review', label: 'Review', icon: Swords },
    { to: '/analysis', label: 'Analyse', icon: Cpu },
    { to: '/live', label: 'Live', icon: Radio },
    { to: '/player', label: 'Stats', icon: BarChart3 },
  ];

  const isItemActive = (to: string) => {
    if (to === '/') return location.pathname === '/';
    if (to === '/player') {
      return (
        location.pathname === '/player' ||
        location.pathname.startsWith('/player/') ||
        location.pathname.startsWith('/players')
      );
    }
    return location.pathname.startsWith(to);
  };

  return (
    <nav
      aria-label="Mobile bottom navigation"
      className="fixed bottom-0 left-0 right-0 z-40 md:hidden bg-nav border-t border-edge py-1.5 px-2 shadow-lg safe-area-pb"
    >
      <div className="grid grid-cols-5 gap-1">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = isItemActive(item.to);

          return (
            <Link
              key={item.to}
              to={item.to}
              className={`flex flex-col items-center justify-center py-1 rounded-xl text-center transition-colors ${
                isActive
                  ? 'text-accent font-bold bg-surface-selected'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="text-[11px] mt-0.5 tracking-tight truncate max-w-full px-0.5">
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};
