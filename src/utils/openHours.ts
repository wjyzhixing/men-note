export type OpenAtStatus = 'open' | 'closing_soon' | 'midday_break' | 'closed' | 'unknown';

export interface OpenTimeWindow {
  startMin: number; // 0..1439
  endMin: number; // 1..2880 (>1440 means crosses midnight into next day)
  isOvernight: boolean;
  startLabel: string;
  endLabel: string;
}

export interface OpenEvaluation {
  status: OpenAtStatus;
  minutesUntilClose?: number;
  closeTimeLabel?: string;
  nextOpenTimeLabel?: string;
  isOvernight?: boolean;
}

export interface RouteArrivalEvaluation extends OpenEvaluation {
  etaLabel: string;
  etaIsNextDay: boolean;
  headline: string;
  detail?: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatMinutesAsClock(totalMin: number, prefixNextDay = false): string {
  const normalized = ((totalMin % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  const clock = `${pad2(h)}:${pad2(m)}`;
  return prefixNextDay ? `次日 ${clock}` : clock;
}

const WEEKDAY_MAP: Record<string, number> = {
  日: 0,
  天: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
};

function weekdayMatchesSegment(segment: string, jsDay: number): boolean {
  // Check ranges like 周一至周五 / 周一-周六 / 周六至周日
  const rangeRe = /周([一二三四五六日天])\s*[至到\-~—]\s*周?([一二三四五六日天])/g;
  let matchedAnyDayRule = false;
  let m: RegExpExecArray | null;
  while ((m = rangeRe.exec(segment)) !== null) {
    matchedAnyDayRule = true;
    const start = WEEKDAY_MAP[m[1]];
    const end = WEEKDAY_MAP[m[2]];
    if (start === undefined || end === undefined) continue;
    if (start <= end) {
      if (jsDay >= start && jsDay <= end) return true;
    } else {
      if (jsDay >= start || jsDay <= end) return true;
    }
  }
  const singleRe = /周([一二三四五六日天])/g;
  while ((m = singleRe.exec(segment)) !== null) {
    matchedAnyDayRule = true;
    if (WEEKDAY_MAP[m[1]] === jsDay) return true;
  }
  return !matchedAnyDayRule;
}

function selectDayRelevantText(raw: string, jsDay: number): string {
  const normalized = raw.replace(/[：]/g, ':').replace(/[～~—–]/g, '-').trim();
  if (!normalized) return '';
  if (!/周[一二三四五六日天]/.test(normalized)) return normalized;

  const segments = normalized
    .split(/[;；\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length <= 1) return normalized;

  const matched = segments.filter((seg) => weekdayMatchesSegment(seg, jsDay));
  return matched.length > 0 ? matched.join(' ') : normalized;
}

export function parseOpenTimeWindows(openTimeStr?: string | null, jsDay?: number): OpenTimeWindow[] {
  if (!openTimeStr || !openTimeStr.trim()) return [];
  const raw = openTimeStr.trim();

  if (/24\s*小时|全天营业|00:00\s*[-~～]\s*24:00/.test(raw)) {
    return [
      {
        startMin: 0,
        endMin: 1440,
        isOvernight: false,
        startLabel: '00:00',
        endLabel: '24:00',
      },
    ];
  }

  const relevant = jsDay !== undefined ? selectDayRelevantText(raw, jsDay) : raw.replace(/[：]/g, ':').replace(/[～~—–]/g, '-');
  const windows: OpenTimeWindow[] = [];
  const re = /(\d{1,2}):(\d{2})\s*-\s*(次日\s*)?(\d{1,2}):(\d{2})/g;
  let m: RegExpExecArray | null;

  while ((m = re.exec(relevant)) !== null) {
    const sh = Number(m[1]);
    const sm = Number(m[2]);
    const hasNextDayWord = Boolean(m[3]);
    const eh = Number(m[4]);
    const em = Number(m[5]);

    if (sh > 24 || sm >= 60 || eh > 28 || em >= 60) continue;
    const startMin = sh * 60 + sm;
    let endMin = eh * 60 + em;
    let isOvernight = hasNextDayWord || eh > 24;

    if (eh === 24 && em === 0) {
      endMin = 1440;
      isOvernight = false;
    } else if (endMin <= startMin || hasNextDayWord) {
      if (endMin < 1440) endMin += 1440;
      isOvernight = true;
    }

    windows.push({
      startMin,
      endMin,
      isOvernight,
      startLabel: formatMinutesAsClock(startMin),
      endLabel: endMin === 1440 ? '24:00' : formatMinutesAsClock(endMin, isOvernight),
    });
  }

  return windows.sort((a, b) => a.startMin - b.startMin);
}

/**
 * Evaluates whether a shop is open at a specific clock moment (minutes from 00:00 + optional day of week).
 * Properly handles split midday breaks, cross-midnight windows (e.g. 18:00-02:00 covering 00:30),
 * and strict closing boundary (arriving exactly at close time = closed).
 */
export function evaluateOpenAtMinutes(
  openTimeStr: string | undefined | null,
  targetMinutes: number,
  jsDay?: number,
  closingSoonThresholdMin = 20
): OpenEvaluation {
  const windows = parseOpenTimeWindows(openTimeStr, jsDay);
  if (windows.length === 0) {
    return { status: 'unknown' };
  }

  const nowMin = ((Math.floor(targetMinutes) % 1440) + 1440) % 1440;

  // 1. Check direct coverage on current day (strictly `< endMin`: arriving at exact close time counts as closed)
  for (const w of windows) {
    if (nowMin >= w.startMin && nowMin < w.endMin) {
      const remaining = w.endMin - nowMin;
      return {
        status: remaining <= closingSoonThresholdMin ? 'closing_soon' : 'open',
        minutesUntilClose: remaining,
        closeTimeLabel: w.endLabel,
        isOvernight: w.isOvernight,
      };
    }
  }

  // 2. Check overnight tail from yesterday's window (e.g. 18:00-02:00 covering today 00:30)
  const prevDay = jsDay !== undefined ? (jsDay + 6) % 7 : undefined;
  const prevWindows =
    prevDay !== undefined && prevDay !== jsDay
      ? parseOpenTimeWindows(openTimeStr, prevDay)
      : windows;
  for (const w of prevWindows) {
    if (w.isOvernight && w.endMin > 1440) {
      const shiftedMin = nowMin + 1440;
      if (shiftedMin >= w.startMin && shiftedMin < w.endMin) {
        const remaining = w.endMin - shiftedMin;
        return {
          status: remaining <= closingSoonThresholdMin ? 'closing_soon' : 'open',
          minutesUntilClose: remaining,
          closeTimeLabel: formatMinutesAsClock(w.endMin, false),
          isOvernight: true,
        };
      }
    }
  }

  // 3. Check midday break (after at least one window ended today, before a later window starts today)
  const endedEarlier = windows.some((w) => !w.isOvernight && nowMin >= w.endMin);
  const nextWindowToday = windows.find((w) => w.startMin > nowMin);
  if (endedEarlier && nextWindowToday) {
    return {
      status: 'midday_break',
      nextOpenTimeLabel: nextWindowToday.startLabel,
    };
  }

  return {
    status: 'closed',
    nextOpenTimeLabel: nextWindowToday?.startLabel ?? windows[0]?.startLabel,
  };
}

/**
 * Evaluates shop opening status upon arrival (PRD v3.4 §4.7.3).
 */
export function evaluateRouteArrival(
  openTimeStr: string | undefined | null,
  durationMin: number | undefined | null,
  departureDate: Date = new Date()
): RouteArrivalEvaluation {
  if (typeof durationMin !== 'number' || !Number.isFinite(durationMin) || durationMin < 0) {
    return {
      status: 'unknown',
      etaLabel: '--:--',
      etaIsNextDay: false,
      headline: '到店时是否营业待确认',
      detail: '暂时无法计算路线耗时，建议先致电门店确认',
    };
  }

  const arrivalDate = new Date(departureDate.getTime() + Math.round(durationMin) * 60_000);
  const etaIsNextDay =
    arrivalDate.getFullYear() !== departureDate.getFullYear() ||
    arrivalDate.getMonth() !== departureDate.getMonth() ||
    arrivalDate.getDate() !== departureDate.getDate();

  const arrivalMin = arrivalDate.getHours() * 60 + arrivalDate.getMinutes();
  const etaLabel = formatMinutesAsClock(arrivalMin, etaIsNextDay);
  const openEval = evaluateOpenAtMinutes(openTimeStr, arrivalMin, arrivalDate.getDay(), 20);

  if (openEval.status === 'unknown') {
    return {
      ...openEval,
      etaLabel,
      etaIsNextDay,
      headline: `预计 ${etaLabel} 到达 · 到店时是否营业待确认`,
      detail: '缺少可靠的门店营业时段，出发前建议致电确认',
    };
  }

  if (openEval.status === 'closing_soon') {
    const mins = openEval.minutesUntilClose ?? 0;
    return {
      ...openEval,
      etaLabel,
      etaIsNextDay,
      headline: `预计 ${etaLabel} 到，离打烊只剩 ${mins} 分钟`,
      detail: openEval.closeTimeLabel
        ? `本时段营业至 ${openEval.closeTimeLabel}，建议先致电确认是否已停止接单`
        : '临近打烊，建议先致电确认是否还能点单',
    };
  }

  if (openEval.status === 'open') {
    const mins = openEval.minutesUntilClose ?? 0;
    return {
      ...openEval,
      etaLabel,
      etaIsNextDay,
      headline: `预计 ${etaLabel} 到 · 距本时段结束还有 ${mins >= 60 ? `${Math.floor(mins / 60)} 小时${mins % 60 > 0 ? ` ${mins % 60} 分` : ''}` : `${mins} 分钟`}`,
      detail: openEval.closeTimeLabel ? `营业至 ${openEval.closeTimeLabel}` : undefined,
    };
  }

  if (openEval.status === 'midday_break') {
    return {
      ...openEval,
      etaLabel,
      etaIsNextDay,
      headline: `预计 ${etaLabel} 到 · 正值门店午休`,
      detail: openEval.nextOpenTimeLabel
        ? `下一次开门时间：${openEval.nextOpenTimeLabel}`
        : '当前时段暂停营业',
    };
  }

  return {
    ...openEval,
    etaLabel,
    etaIsNextDay,
    headline: `预计 ${etaLabel} 到 · 预计到店时已结束营业`,
    detail: openEval.nextOpenTimeLabel
      ? `下一次参考营业开始：${openEval.nextOpenTimeLabel}`
      : '建议换一家或改选更快交通方式',
  };
}
