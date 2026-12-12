import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bike,
  Car,
  ChevronDown,
  ChevronUp,
  Clock,
  Footprints,
  LocateFixed,
  Navigation,
  Phone,
  Route,
  TrainFront,
} from 'lucide-react';
import type {
  NearbyPlace,
  PlaceRouteResponse,
  ResolvedLocation,
  RouteMode,
} from '../types/noodle';
import { apiPlaceRoute, apiRegeoLocation } from '../services/api';
import {
  formatDistance,
  getCurrentGpsPosition,
  loadCachedNearbyState,
} from '../utils/location';
import { evaluateRouteArrival } from '../utils/openHours';
import { NoodleMapView } from './NoodleMapView';

interface PlaceRoutePanelProps {
  place: NearbyPlace;
  openTime?: string;
  userLocation?: ResolvedLocation | null;
  initialExpanded?: boolean;
}

const ROUTE_MODES: Array<{
  id: RouteMode;
  label: string;
  Icon: React.FC<{ size?: number; className?: string }>;
}> = [
  { id: 'walking', label: '步行', Icon: Footprints },
  { id: 'bicycling', label: '骑行', Icon: Bike },
  { id: 'transit', label: '公交地铁', Icon: TrainFront },
  { id: 'driving', label: '驾车', Icon: Car },
];

export const PlaceRoutePanel: React.FC<PlaceRoutePanelProps> = ({
  place,
  openTime,
  userLocation,
  initialExpanded = false,
}) => {
  const [expanded, setExpanded] = useState(initialExpanded);
  const [mode, setMode] = useState<RouteMode>(() =>
    place.distance > 1800 ? 'transit' : 'walking'
  );
  const [origin, setOrigin] = useState<ResolvedLocation | null>(
    () => userLocation ?? loadCachedNearbyState<NearbyPlace, ResolvedLocation>()?.location ?? null
  );
  const [locating, setLocating] = useState(false);
  const [route, setRoute] = useState<PlaceRouteResponse | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [showAllSteps, setShowAllSteps] = useState(false);
  const [clockTs, setClockTs] = useState(() => Date.now());

  // Recompute arrival ETA on visibility return and every 30s while panel is open (AC14)
  useEffect(() => {
    if (!expanded) return;
    setClockTs(Date.now());
    const interval = window.setInterval(() => setClockTs(Date.now()), 30_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') setClockTs(Date.now());
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [expanded, mode, route?.durationMin]);

  const effectiveOpenTime =
    openTime || place.amap?.openTimeWeek || place.amap?.openTime || place.baidu?.openTime;

  const arrivalEval = useMemo(() => {
    if (!route) return null;
    return evaluateRouteArrival(effectiveOpenTime, route.durationMin, new Date(clockTs));
  }, [effectiveOpenTime, route, clockTs]);

  // Sync external userLocation updates
  useEffect(() => {
    if (userLocation) setOrigin(userLocation);
  }, [userLocation]);

  // Reset per-place state when switching shops
  useEffect(() => {
    setExpanded(initialExpanded);
    setMode(place.distance > 1800 ? 'transit' : 'walking');
    setRoute(null);
    setRouteError(null);
    setShowAllSteps(false);
  }, [place.id, place.distance, initialExpanded]);

  const locateNow = useCallback(async () => {
    setLocating(true);
    setRouteError(null);
    try {
      try {
        const gps = await getCurrentGpsPosition(7000);
        const resolved = await apiRegeoLocation({
          lat: gps.lat,
          lng: gps.lng,
          coordType: 'wgs84',
        });
        setOrigin({ ...resolved, source: 'gps' });
        return;
      } catch {
        const ipLoc = await apiRegeoLocation();
        setOrigin({ ...ipLoc, source: 'ip' });
      }
    } catch (err) {
      setRouteError(err instanceof Error ? err.message : '定位失败，请稍后重试');
    } finally {
      setLocating(false);
    }
  }, []);

  useEffect(() => {
    if (!expanded || !origin) return;
    let cancelled = false;
    setLoadingRoute(true);
    setRouteError(null);

    apiPlaceRoute({
      fromLat: origin.lat,
      fromLng: origin.lng,
      toLat: place.location.lat,
      toLng: place.location.lng,
      mode,
      city: place.city || origin.city,
    })
      .then((res) => {
        if (!cancelled) setRoute(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setRoute(null);
          setRouteError(err instanceof Error ? err.message : '路线规划暂时不可用');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingRoute(false);
      });

    return () => {
      cancelled = true;
    };
  }, [expanded, origin, place.location.lat, place.location.lng, place.city, mode]);

  const handleSelectMode = (nextMode: RouteMode) => {
    setMode(nextMode);
    setExpanded(true);
    setShowAllSteps(false);
    if (!origin && !locating) {
      void locateNow();
    }
  };

  const handleToggleExpand = () => {
    const next = !expanded;
    setExpanded(next);
    if (next && !origin && !locating) {
      void locateNow();
    }
  };

  const visibleSteps = route
    ? showAllSteps
      ? route.steps
      : route.steps.slice(0, 4)
    : [];

  return (
    <section className="paper-card rounded-[22px] p-4 space-y-3">
      {/* Section Header */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleToggleExpand}
          className="flex items-center gap-1.5 text-left min-w-0"
        >
          <Route size={15} className="text-[#E47D55] shrink-0" />
          <h3 className="font-serif-jp text-[15px] font-bold text-[#3B2F2A] truncate">
            怎么过去 · 地图与路线
          </h3>
        </button>

        <button
          type="button"
          onClick={handleToggleExpand}
          className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2.5 py-1 text-[11px] font-bold text-[#C65B32] active:scale-95"
        >
          <span>{expanded ? '收起地图' : '看地图路线'}</span>
          {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
        </button>
      </div>

      {/* Mode Switcher Pills (always visible so 1 tap opens map + route) */}
      <div className="grid grid-cols-4 gap-1.5">
        {ROUTE_MODES.map(({ id, label, Icon }) => {
          const active = expanded && mode === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleSelectMode(id)}
              className={`rounded-xl py-1.5 px-1.5 text-[11px] font-semibold border flex items-center justify-center gap-1 transition-all active:scale-95 ${
                active
                  ? 'bg-[#3B2F2A] text-[#FFFDF9] border-[#3B2F2A] shadow-xs'
                  : 'bg-[#FAF6F0] text-[#6B5B53] border-[#EAE0D2]'
              }`}
            >
              <Icon size={12} className={active ? 'text-[#F5B08B]' : 'text-[#E47D55]'} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {!expanded && (
        <p className="text-[11px] text-[#8C7C72] leading-relaxed">
          点击上方任意出行方式，即可在站内查看暖色手账地图、实时耗时与逐段走法指引。
        </p>
      )}

      {expanded && (
        <div className="space-y-3 pt-0.5">
          {/* Origin indicator */}
          {!origin ? (
            <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3 flex items-center justify-between gap-2">
              <span className="text-xs text-[#6B5B53]">
                {locating ? '正在获取你的当前位置…' : '需要你的出发位置来规划路线'}
              </span>
              <button
                type="button"
                disabled={locating}
                onClick={() => locateNow()}
                className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#E47D55] px-3 py-1 text-[11px] font-bold text-white active:scale-95 disabled:opacity-50"
              >
                <LocateFixed size={11} className={locating ? 'animate-spin' : ''} />
                {locating ? '定位中' : '获取位置'}
              </button>
            </div>
          ) : (
            <>
              {/* Interactive Route Map */}
              <NoodleMapView
                center={place.location}
                userLocation={{ lat: origin.lat, lng: origin.lng }}
                destination={{ point: place.location, title: place.title }}
                routeSegments={route?.segments}
                heightClassName="h-[215px]"
                defaultZoom={15}
              />

              {/* Route Summary Strip */}
              {loadingRoute ? (
                <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] px-3.5 py-3 flex items-center gap-2 text-xs text-[#7D6D63]">
                  <div className="w-3.5 h-3.5 rounded-full border-2 border-[#E47D55] border-t-transparent animate-spin shrink-0" />
                  <span>正在为你规划最优路线…</span>
                </div>
              ) : routeError ? (
                <div className="rounded-2xl bg-[#FAEEF0]/70 border border-[#EFCFD4] px-3.5 py-2.5 text-xs text-[#9E4250]">
                  {routeError}
                </div>
              ) : route ? (
                <div className="space-y-2.5">
                  <div className="rounded-2xl bg-[#FFFBF5] border border-[#EFE2CE] px-3.5 py-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-baseline gap-2 min-w-0">
                        <span className="font-hand text-[22px] font-bold text-[#C65B32] leading-none">
                          约 {route.durationMin} 分钟
                        </span>
                        <span className="text-xs font-semibold text-[#6B5B53]">
                          {formatDistance(route.distance)}
                        </span>
                        {route.fareYuan !== undefined && (
                          <span className="rounded-full bg-[#EEF4EE] border border-[#CBE0CD] px-2 py-0.5 text-[10.5px] font-bold text-[#4E7552]">
                            票价约 ¥{route.fareYuan}
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 text-[10px] text-[#A69589]">
                        {route.provider === 'tencent' ? '腾讯路线' : '高德路线'}
                      </span>
                    </div>

                    <div className="text-[11.5px] text-[#6B5B53] flex items-center gap-1.5">
                      <Navigation size={11} className="text-[#4E7552] shrink-0" />
                      <span className="truncate">{route.summary}</span>
                    </div>

                    {route.notice && (
                      <p className="text-[11px] text-[#A87822] pt-0.5">{route.notice}</p>
                    )}

                    {/* R7 / AC14: Arrival ETA & Closing-Time / Midday-Break / Overnight Reminder */}
                    {arrivalEval && (
                      <div
                        className={`mt-2 rounded-xl px-2.5 py-2 border text-[11px] space-y-0.5 ${
                          arrivalEval.status === 'open'
                            ? 'bg-[#EEF4EE]/85 border-[#CBE0CD] text-[#3B5F40]'
                            : arrivalEval.status === 'closing_soon'
                              ? 'bg-[#FFF8EB] border-[#F0D6A8] text-[#8A5A12]'
                              : arrivalEval.status === 'closed' ||
                                  arrivalEval.status === 'midday_break'
                                ? 'bg-[#FFF1F2] border-[#FECDD3] text-[#9F1239]'
                                : 'bg-[#FAF6F0] border-[#E7DAC6] text-[#6B5B53]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 font-semibold">
                          <span className="inline-flex items-center gap-1 min-w-0">
                            {arrivalEval.status === 'open' || arrivalEval.status === 'unknown' ? (
                              <Clock size={12} className="shrink-0" />
                            ) : (
                              <AlertTriangle size={12} className="shrink-0" />
                            )}
                            <span className="truncate">{arrivalEval.headline}</span>
                          </span>
                          {place.tel &&
                            (arrivalEval.status === 'closing_soon' ||
                              arrivalEval.status === 'closed' ||
                              arrivalEval.status === 'midday_break' ||
                              arrivalEval.status === 'unknown') && (
                              <a
                                href={`tel:${place.tel.split(/[,;，；\s]/)[0]}`}
                                className="shrink-0 inline-flex items-center gap-0.5 underline font-bold"
                              >
                                <Phone size={10} />
                                致电确认
                              </a>
                            )}
                        </div>
                        {arrivalEval.detail && (
                          <p className="text-[10.5px] opacity-90 leading-snug">
                            {arrivalEval.detail}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Step-by-Step Instructions */}
                  {route.steps.length > 0 && (
                    <div className="rounded-2xl bg-[#FAF6F0]/80 border border-[#EAE0D2] p-3 space-y-2">
                      <div className="text-[11px] font-bold text-[#8C7C72] flex items-center justify-between">
                        <span>
                          出发地：{origin.landmark || origin.district || '当前位置'}
                        </span>
                        <span>共 {route.steps.length} 步</span>
                      </div>

                      <ol className="space-y-2">
                        {visibleSteps.map((step, idx) => (
                          <li key={idx} className="flex items-start gap-2 text-xs text-[#4A3C35]">
                            <span
                              className={`mt-0.5 w-4.5 h-4.5 rounded-full shrink-0 flex items-center justify-center text-[10px] font-bold ${
                                step.kind === 'transit'
                                  ? 'bg-[#4E7552] text-[#FFFDF9]'
                                  : 'bg-[#FDF0E9] border border-[#F4C8B3] text-[#C65B32]'
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <div className="min-w-0 flex-1 leading-relaxed">
                              {step.kind === 'transit' && step.lineName && (
                                <span className="inline-block mr-1.5 mb-0.5 rounded-md bg-[#EEF4EE] border border-[#CBE0CD] px-1.5 py-0.5 text-[10px] font-bold text-[#4E7552]">
                                  {step.vehicle === 'SUBWAY' ? '🚇 ' : '🚌 '}
                                  {step.lineName}
                                </span>
                              )}
                              <span>{step.instruction}</span>
                              {step.distance > 0 && step.kind !== 'transit' && (
                                <span className="ml-1.5 text-[10.5px] text-[#9B8A80]">
                                  ({formatDistance(step.distance)})
                                </span>
                              )}
                            </div>
                          </li>
                        ))}
                      </ol>

                      {route.steps.length > 4 && (
                        <button
                          type="button"
                          onClick={() => setShowAllSteps((v) => !v)}
                          className="w-full pt-1 text-center text-[11px] font-semibold text-[#E47D55] active:opacity-70"
                        >
                          {showAllSteps
                            ? '收起详细步骤'
                            : `展开全部 ${route.steps.length} 步指引`}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : null}
            </>
          )}
        </div>
      )}
    </section>
  );
};
