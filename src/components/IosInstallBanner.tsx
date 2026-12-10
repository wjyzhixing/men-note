import React from 'react';
import { Share, PlusSquare, X } from 'lucide-react';
import { BrandBowlLogo } from './icons/NoodleIcons';

interface IosInstallBannerProps {
  onDismiss: () => void;
}

export const IosInstallBanner: React.FC<IosInstallBannerProps> = ({ onDismiss }) => {
  return (
    <div className="mx-4 mt-3 paper-card rounded-2xl p-3.5 border-[#F2D5C4] bg-[#FFFBF5] animate-fade-up">
      <div className="flex items-start gap-3">
        <div className="shrink-0 w-10 h-10 rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center">
          <BrandBowlLogo size={30} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-[13px] font-bold text-[#3B2F2A]">
              把「吃面手账」装到 iPhone 桌面
            </h4>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="关闭安装引导"
              className="p-1 -mr-1 text-[#8C7C72] hover:text-[#3B2F2A]"
            >
              <X size={15} />
            </button>
          </div>
          <p className="mt-1 text-[11.5px] leading-relaxed text-[#6B5B53]">
            点 Safari 底部{' '}
            <span className="inline-flex items-center gap-0.5 font-semibold text-[#E47D55]">
              <Share size={12} /> 分享
            </span>{' '}
            → 滑到{' '}
            <span className="inline-flex items-center gap-0.5 font-semibold text-[#3B2F2A]">
              <PlusSquare size={12} /> 添加到主屏幕
            </span>
            ，离线也能像原生 App 一样随时记面。
          </p>
        </div>
      </div>
    </div>
  );
};
