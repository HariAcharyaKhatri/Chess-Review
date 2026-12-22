import React from 'react';
import { TimeClass } from '../types/chess';

export type TimeControlChipOption = 'all' | TimeClass;

const DEFAULT_OPTIONS: Array<{ id: TimeControlChipOption; label: string }> = [
  { id: 'all', label: 'All Games' },
  { id: 'bullet', label: 'Bullet' },
  { id: 'blitz', label: 'Blitz' },
  { id: 'rapid', label: 'Rapid' },
  { id: 'classical', label: 'Classical' },
  { id: 'daily', label: 'Daily' },
  { id: 'correspondence', label: 'Correspondence' },
  { id: 'unknown', label: 'Unknown' },
];

interface TimeControlFilterChipsProps {
  selected: TimeControlChipOption[];
  onChange: (next: TimeControlChipOption[]) => void;
  counts?: Partial<Record<TimeControlChipOption, number>>;
  multiSelect?: boolean;
  compact?: boolean;
}

export const TimeControlFilterChips: React.FC<TimeControlFilterChipsProps> = ({
  selected,
  onChange,
  counts,
  multiSelect = false,
  compact = false,
}) => {
  const isAllSelected = selected.length === 0 || selected.includes('all');

  const handleClick = (id: TimeControlChipOption) => {
    if (id === 'all') {
      onChange(['all']);
      return;
    }
    if (!multiSelect) {
      onChange([id]);
      return;
    }
    const current = selected.filter((x) => x !== 'all');
    if (current.includes(id)) {
      const next = current.filter((x) => x !== id);
      onChange(next.length > 0 ? next : ['all']);
    } else {
      onChange([...current, id]);
    }
  };

  return (
    <div
      className="flex flex-wrap gap-1.5"
      role="group"
      aria-label="Filter by time control"
      data-testid="time-control-filter-chips"
    >
      {DEFAULT_OPTIONS.filter((opt) => !compact || ['all', 'bullet', 'blitz', 'rapid', 'classical'].includes(opt.id) || (counts?.[opt.id] ?? 0) > 0).map((opt) => {
        const active = opt.id === 'all' ? isAllSelected : !isAllSelected && selected.includes(opt.id);
        const count = counts?.[opt.id];
        return (
          <button
            key={opt.id}
            type="button"
            aria-pressed={active}
            onClick={() => handleClick(opt.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
              active
                ? 'bg-surface-selected border-accent text-accent'
                : 'bg-surface border-edge text-ink-secondary hover:text-ink hover:bg-surface-hover'
            }`}
          >
            <span>{opt.label}</span>
            {typeof count === 'number' && (
              <span className="text-[11px] opacity-80 tabular-nums">({count})</span>
            )}
          </button>
        );
      })}
    </div>
  );
};
