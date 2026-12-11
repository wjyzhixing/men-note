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
  baidu: string;
  tencent: string;
} {
  const name = encodeURIComponent(place.title);
  const addr = encodeURIComponent(place.address || place.title);
  return {
    apple: `https://maps.apple.com/?q=${name}&ll=${place.lat},${place.lng}`,
    amap: `https://uri.amap.com/marker?position=${place.lng},${place.lat}&name=${name}`,
    baidu: `https://api.map.baidu.com/marker?location=${place.lat},${place.lng}&title=${name}&content=${addr}&output=html&coord_type=gcj02&src=men-note`,
    tencent: `https://apis.map.qq.com/uri/v1/marker?marker=coord:${place.lat},${place.lng};title:${name};addr:${addr}&referer=men-note`,
  };
}

export function getExternalReviewLinks(place: {
  title: string;
  city?: string;
  amapId?: string;
  baiduDetailUrl?: string;
  lat: number;
  lng: number;
}): {
  dianping: string;
  xiaohongshu: string;
  meituan: string;
  amapDetail: string;
  baiduDetail: string;
} {
  const cleanTitle = place.title.replace(/[（(][^）)]*[）)]/g, '').trim() || place.title;
  const cityPrefix = place.city ? place.city.replace(/市$/, '') : '';
  const cityAndName = encodeURIComponent([cityPrefix, cleanTitle].filter(Boolean).join(' '));
  const exactName = encodeURIComponent(place.title);

  return {
    dianping: `https://m.dianping.com/shoplist/search?keyword=${cityAndName}`,
    xiaohongshu: `https://www.xiaohongshu.com/search_result?keyword=${cityAndName}`,
    meituan: `https://i.meituan.com/s/?w=${exactName}`,
    amapDetail: place.amapId
      ? `https://www.amap.com/place/${encodeURIComponent(place.amapId)}`
      : `https://uri.amap.com/marker?position=${place.lng},${place.lat}&name=${exactName}`,
    baiduDetail:
      place.baiduDetailUrl ||
      `https://api.map.baidu.com/marker?location=${place.lat},${place.lng}&title=${exactName}&output=html&coord_type=gcj02&src=men-note`,
  };
}

const NEARBY_CACHE_KEY = 'men-note:nearby-cache:v1';
const NEARBY_CACHE_TTL_MS = 5 * 60_000; // 5 minutes

export interface CachedNearbyState<TPlace = unknown, TLoc = unknown> {
  savedAt: number;
  location: TLoc;
  presetId: string;
  submittedKeyword: string;
  radius: number;
  sortBy: 'distance' | 'score';
  places: TPlace[];
  totalCount: number;
  page: number;
  hasMore: boolean;
}

export function loadCachedNearbyState<TPlace, TLoc>(): CachedNearbyState<TPlace, TLoc> | null {
  try {
    const raw = sessionStorage.getItem(NEARBY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedNearbyState<TPlace, TLoc>;
    if (!parsed || !parsed.location || Date.now() - parsed.savedAt > NEARBY_CACHE_TTL_MS) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveCachedNearbyState<TPlace, TLoc>(
  state: Omit<CachedNearbyState<TPlace, TLoc>, 'savedAt'>
): void {
  try {
    sessionStorage.setItem(
      NEARBY_CACHE_KEY,
      JSON.stringify({ ...state, savedAt: Date.now() })
    );
  } catch {
    // Ignore storage quota errors
  }
}
