import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || '页面遇到了一点小波折',
    };
  }

  componentDidCatch(error: Error) {
    console.error('[MenNote ErrorBoundary]', error);
  }

  handleRecover = () => {
    this.setState({ hasError: false, message: '' });
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-[100dvh] bg-[#FAF6F0] flex items-center justify-center p-6">
        <div className="w-full max-w-[360px] rounded-[26px] bg-[#FFFDF9] border border-[#EAE0D2] p-6 text-center shadow-lg space-y-3">
          <div className="text-4xl" aria-hidden="true">
            🍜
          </div>
          <h1 className="font-serif-jp text-lg font-bold text-[#3B2F2A]">
            小手账不小心打翻啦
          </h1>
          <p className="text-xs leading-relaxed text-[#8C7C72]">
            别担心，你的吃面记录和照片都安全保存在本地与云端。点下面按钮就能立刻恢复如初～
          </p>
          <button
            type="button"
            onClick={this.handleRecover}
            className="mt-2 w-full rounded-full bg-[#E47D55] py-2.5 text-sm font-bold text-[#FFFDF9] shadow-[0_6px_16px_rgba(228,125,85,0.34)] active:scale-95 transition-transform"
          >
            重新翻开手账
          </button>
        </div>
      </div>
    );
  }
}
