export type AiConstraintKind =
  | 'no_spicy'
  | 'avoid_ingredient'
  | 'max_price'
  | 'open_at'
  | 'max_distance'
  | 'max_walk_min'
  | 'exclude_shop'
  | 'prefer_light'
  | 'prefer_spicy'
  | 'prefer_solo';

export interface AiConstraint {
  id: string;
  kind: AiConstraintKind;
  label: string;
  hard: boolean;
  value?: number | string;
  source: 'user_query' | 'user_edit' | 'preference';
}

export interface ConstraintCandidateInput {
  id: string;
  title: string;
  category: string;
  distance: number; // meters
  cost: number | null;
  openTime?: string;
  openTimeWeek?: string;
  tags: string[];
  myPastDishes?: string[]; // user's own historical dishes at this shop (for reference)
  verifiedWalkMin?: number; // only populated when actual routing API checked
  explicitNonSpicyDishes?: string[]; // explicit shop menu evidence if available
}

export interface CandidateConstraintAudit {
  eligible: boolean; // false if ANY hard constraint is known-violated
  bucket: 'verified' | 'pending' | 'excluded';
  matchedCount: number;
  pendingCount: number;
  failedReasons: string[];
  evidenceTags: string[];
  missingChecks: string[];
  openStatus: 'open' | 'closing_soon' | 'midday_break' | 'closed' | 'unknown';
}

const WEEKDAY_CN: Record<string, number> = {
  日: 0,
  天: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
};

function selectDaySegment(raw: string, jsDay?: number): string {
  const norm = raw.replace(/[：]/g, ':').replace(/[～~—–]/g, '-').trim();
  if (!norm || jsDay === undefined || !/周[一二三四五六日天]/.test(norm)) return norm;
  const parts = norm.split(/[;；\n]+/).map((s) => s.trim()).filter(Boolean);
  if (parts.length <= 1) return norm;
  const hit = parts.filter((seg) => {
    let sawRule = false;
    const rangeRe = /周([一二三四五六日天])\s*[至到\-~—]\s*周?([一二三四五六日天])/g;
    let m: RegExpExecArray | null;
    while ((m = rangeRe.exec(seg)) !== null) {
      sawRule = true;
      const a = WEEKDAY_CN[m[1]];
      const b = WEEKDAY_CN[m[2]];
      if (a <= b ? jsDay >= a && jsDay <= b : jsDay >= a || jsDay <= b) return true;
    }
    const singleRe = /周([一二三四五六日天])/g;
    while ((m = singleRe.exec(seg)) !== null) {
      sawRule = true;
      if (WEEKDAY_CN[m[1]] === jsDay) return true;
    }
    return !sawRule;
  });
  return hit.length > 0 ? hit.join(' ') : norm;
}

export function evaluateShopOpenAtClock(
  openTimeStr: string | undefined,
  clockHHMM: string | undefined,
  jsDay?: number
): { status: 'open' | 'closing_soon' | 'midday_break' | 'closed' | 'unknown'; minutesLeft?: number } {
  if (!openTimeStr || !openTimeStr.trim()) return { status: 'unknown' };
  const raw = openTimeStr.trim();
  if (/24\s*小时|全天营业|00:00\s*[-~～]\s*24:00/.test(raw)) {
    return { status: 'open', minutesLeft: 1440 };
  }

  let targetMin: number;
  const mClock = clockHHMM?.match(/^(\d{1,2}):(\d{2})$/);
  if (mClock) {
    targetMin = Number(mClock[1]) * 60 + Number(mClock[2]);
  } else {
    const d = new Date(Date.now() + 8 * 3600_000);
    targetMin = d.getUTCHours() * 60 + d.getUTCMinutes();
  }

  const relevant = selectDaySegment(raw, jsDay);
  const windows: Array<{ start: number; end: number; overnight: boolean }> = [];
  const re = /(\d{1,2}):(\d{2})\s*-\s*(次日\s*)?(\d{1,2}):(\d{2})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(relevant)) !== null) {
    const sh = Number(m[1]);
    const sm = Number(m[2]);
    const nextDay = Boolean(m[3]);
    const eh = Number(m[4]);
    const em = Number(m[5]);
    if (sh > 24 || sm >= 60 || eh > 28 || em >= 60) continue;
    const start = sh * 60 + sm;
    let end = eh * 60 + em;
    let overnight = nextDay || eh > 24;
    if (eh === 24 && em === 0) {
      end = 1440;
      overnight = false;
    } else if (end <= start || nextDay) {
      if (end < 1440) end += 1440;
      overnight = true;
    }
    windows.push({ start, end, overnight });
  }
  if (windows.length === 0) return { status: 'unknown' };
  windows.sort((a, b) => a.start - b.start);

  for (const w of windows) {
    if (targetMin >= w.start && targetMin < w.end) {
      const left = w.end - targetMin;
      return { status: left <= 20 ? 'closing_soon' : 'open', minutesLeft: left };
    }
  }
  for (const w of windows) {
    if (w.overnight && w.end > 1440) {
      const shifted = targetMin + 1440;
      if (shifted >= w.start && shifted < w.end) {
        const left = w.end - shifted;
        return { status: left <= 20 ? 'closing_soon' : 'open', minutesLeft: left };
      }
    }
  }
  const endedEarlier = windows.some((w) => !w.overnight && targetMin >= w.end);
  const laterStarts = windows.some((w) => w.start > targetMin);
  if (endedEarlier && laterStarts) return { status: 'midday_break' };
  return { status: 'closed' };
}

function parseChineseHourToHHMM(query: string): string | null {
  // Match explicit "21:00到" / "晚上9点半到" / "晚上九点到" / "中午12点"
  const numClock = query.match(/(\d{1,2})\s*[:：]\s*(\d{2})\s*(?:到|去|吃|营业)/);
  if (numClock) {
    const h = Number(numClock[1]);
    const m = Number(numClock[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }

  const cnNumMap: Record<string, number> = {
    零: 0,
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
    十: 10,
    十一: 11,
    十二: 12,
  };
  const cnClock = query.match(/(凌晨|早上|上午|中午|下午|傍晚|晚上|夜里|深夜)?\s*(十一|十二|[一二两三四五六七八九十]|\d{1,2})\s*点\s*(半|\d{1,2}分?)?\s*(?:到|去|吃|还开|营业)/);
  if (cnClock) {
    const period = cnClock[1] || '';
    const rawH = cnClock[2];
    let h = /^\d+$/.test(rawH) ? Number(rawH) : cnNumMap[rawH];
    if (h === undefined || !Number.isFinite(h)) return null;
    if ((period === '下午' || period === '傍晚' || period === '晚上' || period === '夜里' || period === '深夜') && h < 12) {
      h += 12;
    }
    if (period === '凌晨' && h === 12) h = 0;
    const minPart = cnClock[3] || '';
    const m = minPart === '半' ? 30 : /^\d+/.test(minPart) ? Number(minPart.replace(/分$/, '')) : 0;
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }
  return null;
}

/**
 * Negation-safe deterministic constraint parser (PRD v3.4 §4.7.1).
 * Always identifies negations BEFORE positive flavor keywords so "不吃辣" never triggers spicy search!
 */
export function parseConstraintsFromQuery(query: string, localTime?: string): AiConstraint[] {
  const q = (query || '').trim();
  const out: AiConstraint[] = [];
  if (!q) return out;

  // 1. Negation-first spice handling
  const noSpicyRe = /不吃辣|不要辣|不能吃辣|别放辣|免辣|不要麻辣|不吃麻辣|别太辣|微辣都不行|一点辣都不|无辣|不辣|忌辣|戒辣/;
  const hasNoSpicy = noSpicyRe.test(q);
  if (hasNoSpicy) {
    out.push({
      id: 'c-no-spicy',
      kind: 'no_spicy',
      label: '不吃辣',
      hard: true,
      source: 'user_query',
    });
  } else if (/微辣|重口|麻辣|香辣|酸辣|吃辣|想吃辣|加辣|过瘾/.test(q)) {
    out.push({
      id: 'c-prefer-spicy',
      kind: 'prefer_spicy',
      label: '偏爱辣口',
      hard: false,
      source: 'user_query',
    });
  }

  // 2. Ingredient exclusions ("不吃香菜", "不要葱", "忌海鲜", "不吃牛/猪")
  const ingRe = /(?:不吃|不要|别放|不加|忌口?|过敏)\s*([\u4e00-\u9fa5]{1,4})/g;
  const skipWords = new Set(['辣', '麻辣', '太辣', '太远', '太贵', '油腻', '重口', '排队', '这家', '那家', '吃面']);
  let ingM: RegExpExecArray | null;
  while ((ingM = ingRe.exec(q)) !== null) {
    const item = ingM[1].replace(/[的了哦呀啊呢]$/, '').trim();
    if (!item || skipWords.has(item) || /辣/.test(item)) continue;
    if (!out.some((c) => c.kind === 'avoid_ingredient' && c.value === item)) {
      out.push({
        id: `c-avoid-${item}`,
        kind: 'avoid_ingredient',
        label: `不要${item}`,
        hard: true,
        value: item,
        source: 'user_query',
      });
    }
  }

  // 3. Budget: hard ceiling vs soft preference
  const hardBudget = q.match(/(?:人均)?\s*(\d{1,3})\s*(?:元|块)?\s*(?:以内|以下|内|封顶)|(?:不超过|最多|控制在|<=|≤)\s*(\d{1,3})\s*(?:元|块)?/);
  const softBudget = q.match(/(?:人均)?\s*(\d{1,3})\s*(?:元|块)?\s*(?:左右|上下|附近)|(?:大概|大约|预算)\s*(\d{1,3})\s*(?:元|块)?/);
  if (hardBudget) {
    const val = Number(hardBudget[1] || hardBudget[2]);
    if (Number.isFinite(val) && val >= 5 && val <= 500) {
      out.push({
        id: 'c-max-price',
        kind: 'max_price',
        label: `人均参考 ≤ ¥${val}`,
        hard: true,
        value: val,
        source: 'user_query',
      });
    }
  } else if (softBudget) {
    const val = Number(softBudget[1] || softBudget[2]);
    if (Number.isFinite(val) && val >= 5 && val <= 500) {
      out.push({
        id: 'c-max-price',
        kind: 'max_price',
        label: `预算约 ¥${val}`,
        hard: false,
        value: val,
        source: 'user_query',
      });
    }
  }

  // 4. Open-at constraint (explicit target time OR "现在营业")
  const explicitClock = parseChineseHourToHHMM(q);
  if (explicitClock) {
    out.push({
      id: 'c-open-at',
      kind: 'open_at',
      label: `${explicitClock} 营业`,
      hard: true,
      value: explicitClock,
      source: 'user_query',
    });
  } else if (/现在营业|正在营业|还开着|没打烊|开着的|现在能吃|别打烊|营业中/.test(q)) {
    const clock = localTime?.match(/(\d{1,2}:\d{2})/)?.[1] || 'now';
    out.push({
      id: 'c-open-at',
      kind: 'open_at',
      label: '现在营业',
      hard: true,
      value: clock,
      source: 'user_query',
    });
  }

  // 5. Distance (explicit straight-line radius) & walk time
  const kmMatch = q.match(/(\d(?:\.\d)?)\s*(?:公里|千米|km)\s*(?:以内|内|左右)?/i);
  const mMatch = q.match(/(\d{3,4})\s*(?:米|m)\s*(?:以内|内)?/i);
  if (kmMatch) {
    const meters = Math.round(Number(kmMatch[1]) * 1000);
    if (meters >= 200 && meters <= 10000) {
      out.push({
        id: 'c-max-dist',
        kind: 'max_distance',
        label: `${kmMatch[1]}公里内`,
        hard: !/左右/.test(kmMatch[0]),
        value: meters,
        source: 'user_query',
      });
    }
  } else if (mMatch) {
    const meters = Math.round(Number(mMatch[1]));
    if (meters >= 100 && meters <= 10000) {
      out.push({
        id: 'c-max-dist',
        kind: 'max_distance',
        label: `${meters}m 内`,
        hard: true,
        value: meters,
        source: 'user_query',
      });
    }
  }

  const walkMinMatch = q.match(/(?:步行|走路|走过去)\s*(\d{1,2})\s*分钟\s*(?:以内|内)?/);
  if (walkMinMatch) {
    const mins = Number(walkMinMatch[1]);
    if (mins >= 3 && mins <= 60) {
      out.push({
        id: 'c-walk-min',
        kind: 'max_walk_min',
        label: `步行 ≤ ${mins} 分钟`,
        hard: true,
        value: mins,
        source: 'user_query',
      });
    }
  } else if (/走过去|步行可达|走路到|很近/.test(q)) {
    out.push({
      id: 'c-walk-min',
      kind: 'max_walk_min',
      label: '步行可达',
      hard: false,
      value: 15,
      source: 'user_query',
    });
  }

  // 6. Soft preferences: light / solo
  if (/清淡|清爽|不油腻|养胃|解腻/.test(q)) {
    out.push({
      id: 'c-light',
      kind: 'prefer_light',
      label: '清爽不油腻',
      hard: false,
      source: 'user_query',
    });
  }
  if (/一个人|一人食|独食|独自/.test(q)) {
    out.push({
      id: 'c-solo',
      kind: 'prefer_solo',
      label: '一人食友好',
      hard: false,
      source: 'user_query',
    });
  }

  // 7. Exclude specific shop/brand ("避开味千", "不去和府")
  const exShopRe = /(?:避开|不去|别推|排除)\s*([\u4e00-\u9fa5A-Za-z0-9·]{2,12})/g;
  let exM: RegExpExecArray | null;
  while ((exM = exShopRe.exec(q)) !== null) {
    const target = exM[1].replace(/[的了店馆]$/, '').trim();
    if (target.length >= 2 && !/这家|那家|辣|远|贵/.test(target)) {
      out.push({
        id: `c-exclude-${target}`,
        kind: 'exclude_shop',
        label: `避开 ${target}`,
        hard: true,
        value: target,
        source: 'user_query',
      });
    }
  }

  return out;
}

const SPICY_CONFLICT_RE = /麻辣|香辣|红油|酸辣|重庆小面|螺蛳粉|川味|辣面|燃面|椒麻|藤椒|辣子|泡椒|爆辣|重辣|冒菜|水煮|火锅面/;
const EXPLICIT_NON_SPICY_RE = /无辣|不辣|免辣|清汤|白汤|原味|阳春面|素面|菌菇|番茄|鸡汤|松茸|葱油拌面|乌冬|猪骨清汤|柚子盐/;

/**
 * Strict deterministic evaluator for PRD v3.4 §4.7.1–4.7.2 (AC13).
 * - ANY violated hard constraint -> excluded (never enters verified or pending).
 * - ALL hard constraints positively evidenced -> verified.
 * - Zero hard violations, >=1 unverified/missing datum -> pending with explicit missingChecks.
 */
export function evaluateCandidateConstraints(
  cand: ConstraintCandidateInput,
  constraints: AiConstraint[],
  opts: { localTime?: string; jsDay?: number } = {}
): CandidateConstraintAudit {
  const openEval = evaluateShopOpenAtClock(
    cand.openTime || cand.openTimeWeek,
    opts.localTime,
    opts.jsDay
  );
  const failedReasons: string[] = [];
  const evidenceTags: string[] = [];
  const missingChecks: string[] = [];
  let matchedCount = 0;

  const textBlob = `${cand.title} ${cand.category} ${cand.tags.join(' ')}`.toLowerCase();
  const explicitMenuText = `${(cand.explicitNonSpicyDishes ?? []).join(' ')} ${cand.tags.join(' ')}`;

  for (const c of constraints) {
    if (!c.hard) {
      // Soft preference adds positive evidence only when satisfied
      if (c.kind === 'max_price' && typeof c.value === 'number' && cand.cost !== null && cand.cost <= c.value) {
        evidenceTags.push(`参考人均 ¥${cand.cost}`);
        matchedCount += 1;
      } else if (c.kind === 'prefer_light' && /清汤|素面|乌冬|阳春|鸡汤|菌菇|番茄|柚子/.test(textBlob)) {
        evidenceTags.push('标签偏清淡');
        matchedCount += 1;
      } else if (c.kind === 'prefer_solo' && /单人|一人|面馆|快餐|拉面/.test(textBlob)) {
        evidenceTags.push('适合一人食');
        matchedCount += 1;
      }
      continue;
    }

    // HARD CONSTRAINTS
    switch (c.kind) {
      case 'exclude_shop': {
        const target = String(c.value || '').toLowerCase().trim();
        const normTarget = target.replace(/[（(][^）)]*[）)]/g, '').replace(/[\s·•\-_,.，。]+/g, '');
        const normTitle = cand.title.toLowerCase().replace(/[（(][^）)]*[）)]/g, '').replace(/[\s·•\-_,.，。]+/g, '');
        if (
          (target && textBlob.includes(target)) ||
          (normTarget.length >= 2 && normTitle.includes(normTarget))
        ) {
          failedReasons.push(`已按要求避开「${c.value}」`);
        }
        break;
      }
      case 'max_price': {
        const limit = Number(c.value);
        if (!Number.isFinite(limit)) break;
        if (cand.cost !== null) {
          if (cand.cost <= limit) {
            matchedCount += 1;
            evidenceTags.push(`参考人均 ¥${cand.cost}（实际以点单为准）`);
          } else {
            failedReasons.push(`参考人均 ¥${cand.cost} 超出 ¥${limit} 上限`);
          }
        } else {
          missingChecks.push('人均价格未知');
        }
        break;
      }
      case 'open_at': {
        const targetClock = c.value && c.value !== 'now' ? String(c.value) : opts.localTime;
        const ev = evaluateShopOpenAtClock(cand.openTime || cand.openTimeWeek, targetClock, opts.jsDay);
        if (ev.status === 'open' || ev.status === 'closing_soon') {
          matchedCount += 1;
          evidenceTags.push(
            c.value && c.value !== 'now'
              ? `${c.value} 在营业时段内`
              : ev.status === 'closing_soon'
                ? '营业中（临近打烊）'
                : '当前营业中'
          );
        } else if (ev.status === 'closed' || ev.status === 'midday_break') {
          failedReasons.push(
            ev.status === 'midday_break' ? '目标时刻正值午休' : '目标时刻已结束营业'
          );
        } else {
          missingChecks.push('营业时间待确认');
        }
        break;
      }
      case 'max_distance': {
        const limitM = Number(c.value);
        if (!Number.isFinite(limitM)) break;
        if (cand.distance <= limitM) {
          matchedCount += 1;
          evidenceTags.push(`距你 ${cand.distance < 1000 ? `${cand.distance}m` : `${(cand.distance / 1000).toFixed(1)}km`}`);
        } else {
          failedReasons.push(`直线距离 ${cand.distance}m 超出 ${limitM}m`);
        }
        break;
      }
      case 'max_walk_min': {
        const limitMin = Number(c.value);
        if (!Number.isFinite(limitMin)) break;
        if (typeof cand.verifiedWalkMin === 'number') {
          if (cand.verifiedWalkMin <= limitMin) {
            matchedCount += 1;
            evidenceTags.push(`步行约 ${cand.verifiedWalkMin} 分钟`);
          } else {
            failedReasons.push(`步行约 ${cand.verifiedWalkMin} 分钟超出 ${limitMin} 分钟`);
          }
        } else {
          // Never convert straight-line distance into fake verified walk minutes!
          missingChecks.push('步行耗时待确认');
        }
        break;
      }
      case 'no_spicy': {
        const hasExplicitNonSpicy =
          (cand.explicitNonSpicyDishes && cand.explicitNonSpicyDishes.length > 0) ||
          EXPLICIT_NON_SPICY_RE.test(explicitMenuText);
        const isSpicyPrimary = SPICY_CONFLICT_RE.test(textBlob) && !hasExplicitNonSpicy;
        if (isSpicyPrimary) {
          failedReasons.push('主营辣味面食，与不吃辣冲突');
        } else if (hasExplicitNonSpicy) {
          matchedCount += 1;
          evidenceTags.push('标签提及清淡/无辣面品');
        } else {
          if (cand.myPastDishes && cand.myPastDishes.length > 0) {
            evidenceTags.push(`你上次点过「${cand.myPastDishes[0]}」`);
          }
          missingChecks.push('需向店家确认能否无辣');
        }
        break;
      }
      case 'avoid_ingredient': {
        const ing = String(c.value || '').trim().toLowerCase();
        if (!ing) break;
        if (textBlob.includes(ing)) {
          failedReasons.push(`门店/招牌含忌口食材「${c.value}」`);
        } else {
          missingChecks.push(`点单时请备注不要${c.value}`);
        }
        break;
      }
      default:
        break;
    }
  }

  if (failedReasons.length > 0) {
    return {
      eligible: false,
      bucket: 'excluded',
      matchedCount,
      pendingCount: missingChecks.length,
      failedReasons,
      evidenceTags,
      missingChecks,
      openStatus: openEval.status,
    };
  }

  return {
    eligible: true,
    bucket: missingChecks.length === 0 ? 'verified' : 'pending',
    matchedCount,
    pendingCount: missingChecks.length,
    failedReasons: [],
    evidenceTags,
    missingChecks,
    openStatus: openEval.status,
  };
}

/**
 * Post-rank dish safety check: prevents LLM from recommending spicy dishes when no_spicy is active,
 * or dishes containing an explicitly avoided ingredient.
 */
export function isDishViolatingConstraints(dish: string, constraints: AiConstraint[]): boolean {
  const text = (dish || '').trim().toLowerCase();
  if (!text) return false;
  for (const c of constraints) {
    if (!c.hard) continue;
    if (c.kind === 'no_spicy' && SPICY_CONFLICT_RE.test(text)) {
      return true;
    }
    if (c.kind === 'avoid_ingredient' && c.value && text.includes(String(c.value).toLowerCase())) {
      return true;
    }
  }
  return false;
}
