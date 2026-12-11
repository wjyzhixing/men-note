import React from 'react';
import { BookOpen, Compass, Heart, Plus, User } from 'lucide-react';

export type ActiveTab = 'journal' | 'nearby' | 'lists' | 'profile';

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
      <div className="grid grid-cols-5 items-end px-2 pt-1.5 pb-1">
        <button
          type="button"
          onClick={() => onChangeTab('journal')}
          className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl transition-colors ${
            activeTab === 'journal' ? 'text-[#E47D55]' : 'text-[#8C7C72]'
          }`}
        >
          <BookOpen size={20} strokeWidth={activeTab === 'journal' ? 2.3 : 1.8} />
          <span className="text-[10.5px] font-medium">面账</span>
        </button>

        <button
          type="button"
          onClick={() => onChangeTab('nearby')}
          className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl transition-colors ${
            activeTab === 'nearby' ? 'text-[#E47D55]' : 'text-[#8C7C72]'
          }`}
        >
          <Compass size={20} strokeWidth={activeTab === 'nearby' ? 2.3 : 1.8} />
          <span className="text-[10.5px] font-medium">附近</span>
        </button>

        <div className="flex flex-col items-center -mt-6">
          <button
            type="button"
            onClick={onOpenNewEntry}
            aria-label="记一碗新面"
            className="flex items-center justify-center w-13 h-13 rounded-full bg-[#E47D55] text-[#FFFDF9] shadow-[0_6px_18px_rgba(228,125,85,0.42)] border-[3.5px] border-[#FFFDF9] active:scale-92 transition-transform cursor-pointer"
          >
            <Plus size={25} strokeWidth={2.6} />
          </button>
          <span className="mt-1 text-[10.5px] font-bold text-[#E47D55]">记一碗</span>
        </div>

        <button
          type="button"
          onClick={() => onChangeTab('lists')}
          className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl transition-colors ${
            activeTab === 'lists' ? 'text-[#E47D55]' : 'text-[#8C7C72]'
          }`}
        >
          <Heart size={20} strokeWidth={activeTab === 'lists' ? 2.3 : 1.8} />
          <span className="text-[10.5px] font-medium">清单</span>
        </button>

        <button
          type="button"
          onClick={() => onChangeTab('profile')}
          className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl transition-colors ${
            activeTab === 'profile' ? 'text-[#E47D55]' : 'text-[#8C7C72]'
          }`}
        >
          <User size={20} strokeWidth={activeTab === 'profile' ? 2.3 : 1.8} />
          <span className="text-[10.5px] font-medium">我的</span>
        </button>
      </div>
    </nav>
  );
};
