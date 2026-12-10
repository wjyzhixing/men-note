import React, { useState } from 'react';
import { getScoreComment } from '../types/noodle';
import { BowlScoreIcon } from './icons/NoodleIcons';

interface BowlRatingInputProps {
  value: number;
  onChange: (score: number) => void;
}

export const BowlRatingInput: React.FC<BowlRatingInputProps> = ({ value, onChange }) => {
  const [poppedIndex, setPoppedIndex] = useState<number | null>(null);

  const triggerSelect = (nextScore: number, idx: number) => {
    const clamped = Math.max(0.5, Math.min(5, Math.round(nextScore * 2) / 2));
    onChange(clamped);
    setPoppedIndex(idx);
    window.setTimeout(() => setPoppedIndex(null), 340);
  };

  return (
    <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] px-4 py-3.5">
      <div className="flex items-baseline justify-between mb-2.5">
        <span className="text-xs font-medium text-[#8C7C72]">综合喜爱度（点左半碗 0.5 分）</span>
        <div className="flex items-baseline gap-1">
          <span className="font-hand text-3xl font-bold text-[#E47D55] tabular-nums leading-none">
            {value.toFixed(1)}
          </span>
          <span className="text-xs text-[#8C7C72]">/ 5.0</span>
        </div>
      </div>

      <div className="flex items-center justify-between gap-1 py-1">
        {[1, 2, 3, 4, 5].map((i) => {
          const fill: 'full' | 'half' | 'empty' =
            value >= i ? 'full' : value >= i - 0.5 ? 'half' : 'empty';
          return (
            <div
              key={i}
              className={`relative flex-1 flex items-center justify-center py-1 ${
                poppedIndex === i ? 'animate-bowl-pop' : ''
              }`}
            >
              <BowlScoreIcon fill={fill} size={42} />
              {/* Left half = i - 0.5 */}
              <button
                type="button"
                aria-label={`打 ${i - 0.5} 分`}
                onClick={() => triggerSelect(i - 0.5, i)}
                className="absolute inset-y-0 left-0 w-1/2 cursor-pointer"
              />
              {/* Right half = i */}
              <button
                type="button"
                aria-label={`打 ${i} 分`}
                onClick={() => triggerSelect(i, i)}
                className="absolute inset-y-0 right-0 w-1/2 cursor-pointer"
              />
            </div>
          );
        })}
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2 pt-2 border-t border-dashed border-[#DFD2C0]">
        <span className="text-xs font-medium text-[#6B5B53]">{getScoreComment(value)}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => triggerSelect(value - 0.5, Math.max(1, Math.ceil(value - 0.5)))}
            disabled={value <= 0.5}
            className="w-7 h-7 rounded-full border border-[#DFD2C0] bg-[#FFFDF9] text-sm font-bold text-[#6B5B53] disabled:opacity-40 active:scale-95 transition-transform"
            aria-label="减 0.5 分"
          >
            -
          </button>
          <button
            type="button"
            onClick={() => triggerSelect(value + 0.5, Math.min(5, Math.ceil(value + 0.5)))}
            disabled={value >= 5}
            className="w-7 h-7 rounded-full border border-[#DFD2C0] bg-[#FFFDF9] text-sm font-bold text-[#E47D55] disabled:opacity-40 active:scale-95 transition-transform"
            aria-label="加 0.5 分"
          >
            +
          </button>
        </div>
      </div>
    </div>
  );
};
