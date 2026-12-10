import { dataUrlToBlob } from './image';

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const isAppleMobile = /iPhone|iPad|iPod/i.test(ua);
  const isIpadOs = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return isAppleMobile || isIpadOs;
}

export function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    nav.standalone === true
  );
}

export function shouldShowIosInstallPrompt(): boolean {
  if (!isIosDevice() || isStandaloneMode()) return false;
  const ua = navigator.userAgent;
  // Prefer Safari on iOS (Chrome/Firefox on iOS cannot add true PWA to Home Screen cleanly)
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
  return isSafari;
}

export async function shareOrDownloadPoster(
  dataUrl: string,
  title: string,
  filename: string
): Promise<'shared' | 'downloaded' | 'cancelled' | 'fallback'> {
  const blob = dataUrlToBlob(dataUrl);
  const file = new File([blob], filename, { type: 'image/png' });

  // Try native Web Share API with file (best UX on iOS Safari & PWA)
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function'
  ) {
    try {
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title,
          text: `${title} — 记录于 麺と私 · 吃面手账`,
        });
        return 'shared';
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to download / long-press fallback
    }
  }

  // On desktop or non-share browsers, trigger download
  if (!isIosDevice()) {
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return 'downloaded';
  }

  return 'fallback';
}
