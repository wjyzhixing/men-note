export async function copyToClipboard(text: string): Promise<boolean> {
  const value = text.trim();
  if (!value) return false;

  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fallback for iOS Safari / non-HTTPS contexts
    }
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.setSelectionRange(0, value.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '就在附近';
  if (meters < 1000) return `${Math.round(meters)}m`;
  return `${(meters / 1000).toFixed(1)}km`;
}

export function getCurrentGpsPosition(
  timeoutMs = 8500
): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('当前浏览器不支持定位'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      (err) => {
        reject(new Error(err.message || '未获得定位权限'));
      },
      {
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 60_000,
      }
    );
  });
}

export function getMapNavLinks(place: {
  title: string;
  address?: string;
  lat: number;
  lng: number;
}): {
  apple: string;
  amap: string;
  tencent: string;
} {
  const name = encodeURIComponent(place.title);
  const addr = encodeURIComponent(place.address || place.title);
  return {
    apple: `https://maps.apple.com/?q=${name}&ll=${place.lat},${place.lng}`,
    amap: `https://uri.amap.com/marker?position=${place.lng},${place.lat}&name=${name}`,
    tencent: `https://apis.map.qq.com/uri/v1/marker?marker=coord:${place.lat},${place.lng};title:${name};addr:${addr}&referer=men-note`,
  };
}
