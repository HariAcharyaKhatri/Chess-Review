import React from 'react';
import { EngineScore } from '../../types/chess';
import { AccuracyService } from '../../chess/accuracy';

interface EvaluationBarProps {
  score?: EngineScore;
  orientation?: 'white' | 'black';
  className?: string;
  horizontal?: boolean;
}

export const EvaluationBar: React.FC<EvaluationBarProps> = ({
  score = { type: 'cp', value: 0 },
  orientation = 'white',
  className = '',
  horizontal = false,
}) => {
  const cp = AccuracyService.scoreToCentipawns(score);
  const whitePercent = Math.max(5, Math.min(95, AccuracyService.centipawnsToWinProb(cp)));
  const fillPercent = orientation === 'white' ? whitePercent : 100 - whitePercent;

  let label = '0.0';
  if (score.type === 'mate') {
    label = score.value > 0 ? `M${score.value}` : `-M${Math.abs(score.value)}`;
  } else {
    const rawVal = score.value / 100;
    label = rawVal > 0 ? `+${rawVal.toFixed(1)}` : rawVal.toFixed(1);
    if (label === '-0.0') label = '0.0';
  }

  if (horizontal) {
    return (
      <div
        className={`relative h-6 w-full rounded-md overflow-hidden bg-[#292724] border border-edge-strong select-none ${className}`}
      >
        <div
          className="h-full bg-[#F5F5F4] transition-all duration-300 ease-out flex items-center px-2 justify-start font-mono text-xs font-bold text-[#1C1B19]"
          style={{ width: `${fillPercent}%` }}
        >
          {fillPercent > 20 && label}
        </div>
        {fillPercent <= 20 && (
          <span className="absolute right-2 top-0.5 font-mono text-xs font-bold text-[#F5F5F4]">
            {label}
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      className={`relative w-6 sm:w-8 h-full min-h-0 rounded-lg overflow-hidden bg-[#292724] border border-edge-strong flex flex-col justify-end select-none ${className}`}
    >
      <div className="absolute top-1.5 inset-x-0 text-center font-mono text-[10px] sm:text-[11px] font-bold text-[#E7E5E4] z-10 pointer-events-none">
        {orientation === 'white' && score.value < 0 && label}
        {orientation === 'black' && score.value > 0 && label}
      </div>

      <div
        className="w-full bg-[#F5F5F4] transition-all duration-300 ease-out relative"
        style={{ height: `${fillPercent}%` }}
      >
        <div className="absolute bottom-1.5 inset-x-0 text-center font-mono text-[10px] sm:text-[11px] font-bold text-[#1C1B19] z-10 pointer-events-none">
          {orientation === 'white' && score.value >= 0 && label}
          {orientation === 'black' && score.value <= 0 && label}
        </div>
      </div>
    </div>
  );
};
