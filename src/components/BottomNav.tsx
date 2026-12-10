import React from 'react';
import { BookOpen, Plus, Sparkles } from 'lucide-react';

export type ActiveTab = 'journal' | 'pavilion';

interface BottomNavProps {
  activeTab: ActiveTab;
  onChangeTab: (tab: ActiveTab) => void;
  onOpenNewEntry: () => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onChangeTab,
  onOpenNewEntry,
}) => {
  return (
    <nav
      aria-label="主导航"
      className="fixed bottom-0 left-1/2 -translate-x-1/2 z-40 w-full max-w-[440px] bg-[#FFFDF9]/94 backdrop-blur-md border-t border-[#EAE0D2] safe-bottom"
    >
      <div className="grid grid-cols-3 items-end px-4 pt-1.5 pb-1">
        <button
          type="button"
          onClick={() => onChangeTab('journal')}
          className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl transition-colors ${
            activeTab === 'journal' ? 'text-[#E47D55]' : 'text-[#8C7C72]'
          }`}
        >
          <BookOpen size={21} strokeWidth={activeTab === 'journal' ? 2.3 : 1.8} />
          <span className="text-[11px] font-medium">面账</span>
        </button>

        <div className="flex flex-col items-center -mt-6">
          <button
            type="button"
            onClick={onOpenNewEntry}
            aria-label="记一碗新面"
            className="flex items-center justify-center w-14 h-14 rounded-full bg-[#E47D55] text-[#FFFDF9] shadow-[0_6px_18px_rgba(228,125,85,0.42)] border-[3.5px] border-[#FFFDF9] active:scale-92 transition-transform cursor-pointer"
          >
            <Plus size={27} strokeWidth={2.6} />
          </button>
          <span className="mt-1 text-[11px] font-bold text-[#E47D55]">记一碗</span>
        </div>

        <button
          type="button"
          onClick={() => onChangeTab('pavilion')}
          className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl transition-colors ${
            activeTab === 'pavilion' ? 'text-[#E47D55]' : 'text-[#8C7C72]'
          }`}
        >
          <Sparkles size={21} strokeWidth={activeTab === 'pavilion' ? 2.3 : 1.8} />
          <span className="text-[11px] font-medium">小馆</span>
        </button>
      </div>
    </nav>
  );
};
