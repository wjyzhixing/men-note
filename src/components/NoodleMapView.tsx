import React, { useEffect, useRef, useState } from 'react';
import { LocateFixed, Minus, Plus, RefreshCw } from 'lucide-react';
import type {
  MapViewportBounds,
  NearbyPlace,
  RoutePoint,
  RouteSegmentPath,
  ShopAggregate,
} from '../types/noodle';
import {
  loadAmapSdk,
  type AMapInstance,
  type AMapNamespace,
  type AMapOverlay,
} from '../utils/amapLoader';

interface NoodleMapViewProps {
  /** Center point when no overlays define bounds */
  center: RoutePoint;
  /** Current user / selected area pin */
  userLocation?: RoutePoint | null;
  /** Nearby shop pins (used in Nearby map view) */
  places?: NearbyPlace[];
  /** Currently selected place id in Nearby map view */
  selectedPlaceId?: string | null;
  /** v3.5 F1 Personal Footprint shop pins */
  footprintShops?: ShopAggregate[];
  /** Currently selected shopKey in Footprint view */
  selectedShopKey?: string | null;
  /** Destination shop pin (used in PlaceDetail route map) */
  destination?: { point: RoutePoint; title: string } | null;
  /** Route polylines to render */
  routeSegments?: RouteSegmentPath[];
  /** Container height tailwind/css class */
  heightClassName?: string;
  /** Initial zoom level */
  defaultZoom?: number;
  /** Callback when clicking a nearby shop marker */
  onSelectPlace?: (place: NearbyPlace) => void;
  /** Callback when clicking a personal footprint shop marker */
  onSelectFootprintShop?: (shop: ShopAggregate) => void;
  /** Emitted locally when map pans/zooms (never triggers LBS search) */
  onViewportBoundsChange?: (bounds: MapViewportBounds) => void;
  /** Triggered when AMap SDK fails or is offline so caller can auto-fallback to List view */
  onMapUnavailable?: (reason: string) => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function createOriginPinHtml(): string {
  return `
    <div style="position:relative;width:28px;height:28px;display:flex;align-items:center;justify-content:center;">
      <span style="position:absolute;inset:0;border-radius:999px;background:rgba(78,117,82,0.22);"></span>
      <span style="position:relative;width:14px;height:14px;border-radius:999px;background:#4E7552;border:2.5px solid #FFFDF9;box-shadow:0 2px 6px rgba(59,47,42,0.28);"></span>
    </div>
  `;
}

function createDestinationPinHtml(title: string): string {
  const shortTitle = title.length > 12 ? `${title.slice(0, 12)}…` : title;
  return `
    <div style="display:flex;flex-direction:column;align-items:center;pointer-events:auto;">
      <div style="background:#E47D55;color:#FFFDF9;border:2px solid #FFFDF9;border-radius:999px;padding:4px 10px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 4px 12px rgba(198,91,50,0.34);display:flex;align-items:center;gap:4px;">
        <span>🍜</span>
        <span>${escapeHtml(shortTitle)}</span>
      </div>
      <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:7px solid #E47D55;margin-top:-1px;"></div>
    </div>
  `;
}

function createShopPinHtml(place: NearbyPlace, selected: boolean): string {
  const score =
    place.myStats?.avgScore ??
    place.communityStats.avgScore ??
    place.amap?.rating ??
    place.baidu?.rating ??
    null;
  const scoreLabel = score ? `${score.toFixed(1)}★` : '';
  const shortName = place.title.replace(/\(.*?\)|（.*?）/g, '').trim();
  const displayTitle = shortName.length > 8 ? `${shortName.slice(0, 8)}…` : shortName;

  if (selected) {
    return `
      <div style="display:flex;flex-direction:column;align-items:center;transform:scale(1.06);transition:transform 0.15s ease;">
        <div style="background:#E47D55;color:#FFFDF9;border:2px solid #FFFDF9;border-radius:999px;padding:4px 10px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 5px 14px rgba(198,91,50,0.38);display:flex;align-items:center;gap:4px;">
          <span>🍜</span>
          <span>${escapeHtml(displayTitle)}</span>
          ${scoreLabel ? `<span style="background:rgba(255,253,249,0.22);border-radius:999px;padding:0 5px;font-size:10px;">${scoreLabel}</span>` : ''}
        </div>
        <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:7px solid #E47D55;margin-top:-1px;"></div>
      </div>
    `;
  }

  return `
    <div style="display:flex;flex-direction:column;align-items:center;cursor:pointer;">
      <div style="background:#FFFDF9;color:#3B2F2A;border:1.5px solid #E8C5B0;border-radius:999px;padding:3px 8px;font-size:10.5px;font-weight:700;white-space:nowrap;box-shadow:0 3px 9px rgba(59,47,42,0.16);display:flex;align-items:center;gap:3px;">
        <span>🍜</span>
        <span>${scoreLabel || escapeHtml(displayTitle.slice(0, 5))}</span>
      </div>
      <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:6px solid #E8C5B0;margin-top:-1px;"></div>
    </div>
  `;
}

function createFootprintPinHtml(shop: ShopAggregate, selected: boolean): string {
  const palette =
    shop.pinStatus === 'must'
      ? { bg: '#4E7552', border: '#FFFDF9', icon: '♡', label: '必二刷' }
      : shop.pinStatus === 'blacklist'
        ? { bg: '#B44B48', border: '#FFFDF9', icon: '!', label: '避雷' }
        : shop.pinStatus === 'wish'
          ? { bg: '#E2AC44', border: '#FFFDF9', icon: '★', label: '想吃' }
          : { bg: '#E47D55', border: '#FFFDF9', icon: '🍜', label: '吃过' };

  const shortName = shop.shopName.replace(/\(.*?\)|（.*?）/g, '').trim();
  const displayTitle = shortName.length > 7 ? `${shortName.slice(0, 7)}…` : shortName;
  const scoreText = shop.avgScore !== null ? shop.avgScore.toFixed(1) : palette.label;

  const wishCorner = shop.showWishBadge
    ? `<span style="position:absolute;top:-5px;right:-5px;width:15px;height:15px;border-radius:999px;background:#F2C14E;border:1.5px solid #FFFDF9;font-size:9px;display:flex;align-items:center;justify-content:center;color:#5A3E05;font-weight:800;">★</span>`
    : '';
  const crownCorner = shop.showFiveStarCrownOnMap
    ? `<span style="position:absolute;top:-6px;left:-5px;width:16px;height:16px;border-radius:999px;background:#FFF7D6;border:1.5px solid #E2AC44;font-size:9px;display:flex;align-items:center;justify-content:center;">👑</span>`
    : '';

  const scale = selected ? 'transform:scale(1.12);' : '';
  const pillBg = selected ? palette.bg : '#FFFDF9';
  const pillColor = selected ? '#FFFDF9' : '#3B2F2A';
  const pillBorder = selected ? '#FFFDF9' : palette.bg;

  return `
    <div style="position:relative;display:flex;flex-direction:column;align-items:center;cursor:pointer;${scale}transition:transform 0.15s ease;">
      <div style="position:relative;background:${pillBg};color:${pillColor};border:2px solid ${pillBorder};border-radius:999px;padding:3px 9px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 4px 12px rgba(59,47,42,0.22);display:flex;align-items:center;gap:4px;">
        <span style="display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:999px;background:${selected ? 'rgba(255,253,249,0.22)' : palette.bg};color:#FFFDF9;font-size:10px;">${palette.icon}</span>
        <span>${selected ? escapeHtml(displayTitle) : scoreText}</span>
        ${selected && shop.avgScore !== null ? `<span style="font-size:10px;opacity:0.9;">${shop.avgScore.toFixed(1)}</span>` : ''}
        ${crownCorner}
        ${wishCorner}
      </div>
      <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:6px solid ${pillBorder};margin-top:-1px;"></div>
    </div>
  `;
}

function createClusterPinHtml(count: number): string {
  return `
    <div style="width:36px;height:36px;border-radius:999px;background:#E47D55;color:#FFFDF9;border:2.5px solid #FFFDF9;box-shadow:0 4px 14px rgba(198,91,50,0.38);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;cursor:pointer;">
      ${count}
    </div>
  `;
}

interface FootprintCluster {
  lat: number;
  lng: number;
  shops: ShopAggregate[];
}

function clusterFootprintShops(shops: ShopAggregate[], zoom: number): FootprintCluster[] {
  const located = shops.filter((s) => s.hasLocation && typeof s.lat === 'number' && typeof s.lng === 'number');
  // At zoomed-in neighborhood levels, display individual shop pins
  if (zoom >= 12 || located.length <= 1) {
    return located.map((s) => ({ lat: s.lat!, lng: s.lng!, shops: [s] }));
  }
  const cellSize = zoom <= 6 ? 1.2 : zoom <= 8 ? 0.35 : zoom <= 10 ? 0.1 : 0.035;
  const buckets = new Map<string, ShopAggregate[]>();
  for (const s of located) {
    const gx = Math.floor(s.lat! / cellSize);
    const gy = Math.floor(s.lng! / cellSize);
    const key = `${gx}:${gy}`;
    const list = buckets.get(key) ?? [];
    list.push(s);
    buckets.set(key, list);
  }
  const out: FootprintCluster[] = [];
  for (const list of buckets.values()) {
    const lat = list.reduce((sum, s) => sum + s.lat!, 0) / list.length;
    const lng = list.reduce((sum, s) => sum + s.lng!, 0) / list.length;
    out.push({ lat, lng, shops: list });
  }
  return out;
}

export const NoodleMapView: React.FC<NoodleMapViewProps> = ({
  center,
  userLocation,
  places,
  selectedPlaceId,
  footprintShops,
  selectedShopKey,
  destination,
  routeSegments,
  heightClassName = 'h-[230px]',
  defaultZoom = 15,
  onSelectPlace,
  onSelectFootprintShop,
  onViewportBoundsChange,
  onMapUnavailable,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<AMapInstance | null>(null);
  const amapNsRef = useRef<AMapNamespace | null>(null);
  const overlaysRef = useRef<AMapOverlay[]>([]);
  const fitDoneKeyRef = useRef<string>('');
  const onSelectPlaceRef = useRef(onSelectPlace);
  onSelectPlaceRef.current = onSelectPlace;
  const onSelectFootprintRef = useRef(onSelectFootprintShop);
  onSelectFootprintRef.current = onSelectFootprintShop;
  const onViewportBoundsRef = useRef(onViewportBoundsChange);
  onViewportBoundsRef.current = onViewportBoundsChange;
  const onMapUnavailableRef = useRef(onMapUnavailable);
  onMapUnavailableRef.current = onMapUnavailable;

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const [currentZoom, setCurrentZoom] = useState(defaultZoom);

  // Initialize AMap instance once per mount (or retry)
  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setErrorMsg(null);

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const msg = '当前处于离线模式，地图底图不可用，已为你切到个人足迹列表';
      setStatus('error');
      setErrorMsg(msg);
      onMapUnavailableRef.current?.(msg);
      return;
    }

    loadAmapSdk()
      .then((AMap) => {
        if (cancelled || !containerRef.current) return;
        amapNsRef.current = AMap;

        const map = new AMap.Map(containerRef.current, {
          viewMode: '2D',
          zoom: defaultZoom,
          center: [center.lng, center.lat],
          mapStyle: 'amap://styles/macaron',
          showLabel: true,
          resizeEnable: true,
        });
        mapRef.current = map;

        const emitBounds = () => {
          const z = map.getZoom?.();
          if (typeof z === 'number') setCurrentZoom(z);
          const b = map.getBounds?.();
          if (b && onViewportBoundsRef.current) {
            const ne = b.getNorthEast();
            const sw = b.getSouthWest();
            onViewportBoundsRef.current({
              north: ne.getLat(),
              east: ne.getLng(),
              south: sw.getLat(),
              west: sw.getLng(),
              zoom: z,
            });
          }
        };

        map.on?.('moveend', emitBounds);
        map.on?.('zoomend', emitBounds);

        setStatus('ready');
        window.setTimeout(emitBounds, 180);
      })
      .catch((err) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '地图加载失败';
        setStatus('error');
        setErrorMsg(msg);
        onMapUnavailableRef.current?.(msg);
      });

    return () => {
      cancelled = true;
      overlaysRef.current = [];
      if (mapRef.current) {
        try {
          mapRef.current.destroy();
        } catch {
          // ignore cleanup error
        }
        mapRef.current = null;
      }
    };
    // Intentionally initialize only on mount / manual retry
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retryToken]);

  // Sync markers & route polylines whenever data changes
  useEffect(() => {
    const map = mapRef.current;
    const AMap = amapNsRef.current;
    if (status !== 'ready' || !map || !AMap) return;

    map.clearMap();
    const nextOverlays: AMapOverlay[] = [];
    const fitTargets: AMapOverlay[] = [];

    // 1. Route polylines
    if (routeSegments && routeSegments.length > 0) {
      for (const seg of routeSegments) {
        if (seg.points.length < 2) continue;
        const path: Array<[number, number]> = seg.points.map((p) => [p.lng, p.lat]);
        const isWalk = seg.kind === 'walk';
        const isTransit = seg.kind === 'transit';
        const isRide = seg.kind === 'ride';

        const polyline = new AMap.Polyline({
          path,
          strokeColor: isTransit
            ? '#4E7552'
            : isRide
              ? '#D4942A'
              : isWalk
                ? '#E47D55'
                : '#C65B32',
          strokeWeight: isTransit ? 6 : 5,
          strokeOpacity: 0.92,
          strokeStyle: isWalk ? 'dashed' : 'solid',
          strokeDasharray: isWalk ? [8, 6] : undefined,
          lineJoin: 'round',
          lineCap: 'round',
          showDir: !isWalk,
          zIndex: isTransit ? 60 : 50,
        });
        nextOverlays.push(polyline);
        fitTargets.push(polyline);
      }
    }

    // 2. Origin / user dot
    if (userLocation) {
      const originMarker = new AMap.Marker({
        position: [userLocation.lng, userLocation.lat],
        content: createOriginPinHtml(),
        anchor: 'center',
        zIndex: 90,
        title: '我的位置',
      });
      nextOverlays.push(originMarker);
      fitTargets.push(originMarker);
    }

    // 3. Destination pin (single-shop route mode)
    if (destination) {
      const destMarker = new AMap.Marker({
        position: [destination.point.lng, destination.point.lat],
        content: createDestinationPinHtml(destination.title),
        anchor: 'bottom-center',
        zIndex: 110,
        title: destination.title,
      });
      nextOverlays.push(destMarker);
      fitTargets.push(destMarker);
    }

    // 4. Nearby shop markers (Nearby map view mode)
    if (places && places.length > 0) {
      for (const place of places) {
        const isSelected = place.id === selectedPlaceId;
        const marker = new AMap.Marker({
          position: [place.location.lng, place.location.lat],
          content: createShopPinHtml(place, isSelected),
          anchor: 'bottom-center',
          zIndex: isSelected ? 130 : 80,
          title: place.title,
        });
        marker.on('click', () => {
          onSelectPlaceRef.current?.(place);
        });
        nextOverlays.push(marker);
        fitTargets.push(marker);
      }
    }

    // 5. v3.5 F1 Footprint markers with zoomed-out clustering
    if (footprintShops && footprintShops.length > 0) {
      const clusters = clusterFootprintShops(footprintShops, currentZoom);
      for (const cluster of clusters) {
        if (cluster.shops.length > 1) {
          const clusterMarker = new AMap.Marker({
            position: [cluster.lng, cluster.lat],
            content: createClusterPinHtml(cluster.shops.length),
            anchor: 'center',
            zIndex: 100,
            title: `${cluster.shops.length} 家面馆`,
          });
          clusterMarker.on('click', () => {
            const targetZoom = Math.min(16, (map.getZoom?.() ?? currentZoom) + 3);
            if (map.setZoomAndCenter) {
              map.setZoomAndCenter(targetZoom, [cluster.lng, cluster.lat]);
            } else {
              map.setCenter([cluster.lng, cluster.lat]);
              map.setZoom(targetZoom);
            }
          });
          nextOverlays.push(clusterMarker);
          fitTargets.push(clusterMarker);
        } else {
          const shop = cluster.shops[0];
          const isSelected = shop.shopKey === selectedShopKey;
          const marker = new AMap.Marker({
            position: [shop.lng!, shop.lat!],
            content: createFootprintPinHtml(shop, isSelected),
            anchor: 'bottom-center',
            zIndex: isSelected ? 140 : 90,
            title: shop.shopName,
          });
          marker.on('click', () => {
            onSelectFootprintRef.current?.(shop);
          });
          nextOverlays.push(marker);
          fitTargets.push(marker);
        }
      }
    }

    if (nextOverlays.length > 0) {
      map.add(nextOverlays);
      overlaysRef.current = nextOverlays;

      const footprintSig = footprintShops
        ? footprintShops.map((s) => s.shopKey).sort().join('|')
        : '';

      if (
        routeSegments?.length ||
        destination ||
        (places && places.length > 0 && !selectedPlaceId) ||
        (footprintShops && footprintShops.length > 0 && fitDoneKeyRef.current !== footprintSig)
      ) {
        if (footprintSig) fitDoneKeyRef.current = footprintSig;
        window.setTimeout(() => {
          try {
            map.setFitView(fitTargets, false, [46, 42, 36, 58], footprintShops ? 14 : 16);
          } catch {
            map.setCenter([center.lng, center.lat]);
          }
        }, 60);
      } else if (selectedPlaceId && places) {
        const active = places.find((p) => p.id === selectedPlaceId);
        if (active) {
          map.setCenter([active.location.lng, active.location.lat]);
        }
      } else if (selectedShopKey && footprintShops) {
        const activeShop = footprintShops.find((s) => s.shopKey === selectedShopKey);
        if (activeShop && activeShop.hasLocation) {
          // Only pan map if selected footprint shop is outside current visible bounds
          const b = map.getBounds?.();
          const inView =
            b &&
            activeShop.lat! <= b.getNorthEast().getLat() &&
            activeShop.lat! >= b.getSouthWest().getLat() &&
            activeShop.lng! <= b.getNorthEast().getLng() &&
            activeShop.lng! >= b.getSouthWest().getLng();
          if (!inView) {
            map.setCenter([activeShop.lng!, activeShop.lat!]);
          }
        }
      }
    } else {
      map.setCenter([center.lng, center.lat]);
    }
  }, [
    status,
    center.lat,
    center.lng,
    userLocation,
    places,
    selectedPlaceId,
    footprintShops,
    selectedShopKey,
    currentZoom,
    destination,
    routeSegments,
  ]);

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    if (overlaysRef.current.length > 0) {
      map.setFitView(overlaysRef.current, false, [46, 42, 36, 58], 17);
    } else {
      map.setCenter([center.lng, center.lat]);
      map.setZoom(defaultZoom);
    }
  };

  return (
    <div
      className={`relative isolate z-0 w-full overflow-hidden rounded-[20px] border border-[#EAE0D2] bg-[#F5EFE6] ${heightClassName}`}
    >
      <div ref={containerRef} className="w-full h-full" />

      {/* Warm Paper Loading Skeleton */}
      {status === 'loading' && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[#FAF6F0]/90 backdrop-blur-[2px]">
          <div className="w-7 h-7 rounded-full border-2 border-[#E47D55] border-t-transparent animate-spin" />
          <span className="text-[11.5px] font-medium text-[#7D6D63]">正在铺开手账地图…</span>
        </div>
      )}

      {/* Graceful Fallback UI */}
      {status === 'error' && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 px-5 text-center bg-[#FAF6F0]">
          <p className="text-xs font-semibold text-[#6B5B53]">地图底图暂未加载成功</p>
          <p className="text-[11px] text-[#8C7C72] leading-relaxed">{errorMsg}</p>
          <button
            type="button"
            onClick={() => setRetryToken((v) => v + 1)}
            className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#FFFDF9] border border-[#E4D7C5] px-3 py-1 text-[11px] font-semibold text-[#C65B32] active:scale-95"
          >
            <RefreshCw size={11} />
            重试加载地图
          </button>
        </div>
      )}

      {/* Floating Minimal Map Controls */}
      {status === 'ready' && (
        <div className="absolute right-2.5 bottom-3 z-20 flex flex-col gap-1.5">
          <button
            type="button"
            onClick={handleRecenter}
            aria-label="重置地图视野"
            className="w-8 h-8 rounded-full bg-[#FFFDF9]/95 border border-[#E5D8C6] shadow-sm flex items-center justify-center text-[#5C4B42] active:scale-95"
          >
            <LocateFixed size={14} className="text-[#E47D55]" />
          </button>
          <div className="flex flex-col rounded-full bg-[#FFFDF9]/95 border border-[#E5D8C6] shadow-sm overflow-hidden">
            <button
              type="button"
              onClick={() => mapRef.current?.zoomIn()}
              aria-label="放大地图"
              className="w-8 h-8 flex items-center justify-center text-[#5C4B42] border-b border-[#EFE6DA] active:bg-[#FAF6F0]"
            >
              <Plus size={14} />
            </button>
            <button
              type="button"
              onClick={() => mapRef.current?.zoomOut()}
              aria-label="缩小地图"
              className="w-8 h-8 flex items-center justify-center text-[#5C4B42] active:bg-[#FAF6F0]"
            >
              <Minus size={14} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
