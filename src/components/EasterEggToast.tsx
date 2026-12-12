import React from 'react';
import { X } from 'lucide-react';
import { PaperApronIcon } from './icons/NoodleIcons';

interface EasterEggToastProps {
  message: string | null;
  actionLabel?: string;
  onAction?: () => void;
  onClose: () => void;
}

export const EasterEggToast: React.FC<EasterEggToastProps> = ({
  message,
  actionLabel,
  onAction,
  onClose,
}) => {
  if (!message) return null;

  return (
    <div
      role="status"
      className="pointer-events-none fixed bottom-[96px] left-1/2 -translate-x-1/2 z-[70] w-[calc(100%-32px)] max-w-[404px] animate-fade-up"
    >
      <div className="pointer-events-auto paper-card rounded-2xl px-3.5 py-3 flex items-center gap-2.5 bg-[#FFFDF9]/96 backdrop-blur-md border-[#F0D3C2] shadow-[0_10px_28px_rgba(59,47,42,0.16)]">
        <div className="shrink-0 w-9 h-9 rounded-full bg-[#FDF0E9] flex items-center justify-center">
          <PaperApronIcon size={24} />
        </div>
        <p className="flex-1 text-[12.5px] font-medium leading-snug text-[#3B2F2A]">
          {message}
        </p>
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="shrink-0 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2.5 py-1 text-[11.5px] font-bold text-[#C65B32] active:scale-95"
          >
            {actionLabel}
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭提示"
          className="p-1 text-[#8C7C72]"
        >
          <X size={15} />
        </button>
      </div>
    </div>
  );
};
