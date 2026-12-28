export const MINUTES_PER_DAY = 1440;
export const MAJOR_TICK_MINUTES = 45;
export const MINOR_TICK_MINUTES = 1;
export const MIN_CARD_DURATION = 15;
export const DAYS_COUNT = 7;

export const DAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
export const DAY_SHORT_LABELS = ['一', '二', '三', '四', '五', '六', '日'];

export const CARD_TEMPLATES = [
  { id: 'chinese', label: '语文', category: 'course', defaultDuration: 45, engineSubject: 'chinese', cls: 'sub-chinese' },
  { id: 'math', label: '数学', category: 'course', defaultDuration: 45, engineSubject: 'math', cls: 'sub-math' },
  { id: 'english', label: '英语', category: 'course', defaultDuration: 45, engineSubject: 'english', cls: 'sub-english' },
  { id: 'pe', label: '体育', category: 'course', defaultDuration: 45, engineSubject: 'pe', cls: 'sub-pe' },
  { id: 'art', label: '美术', category: 'course', defaultDuration: 45, engineSubject: 'art', cls: 'sub-art' },
  { id: 'study', label: '自习', category: 'course', defaultDuration: 45, engineSubject: 'study', cls: 'sub-study' },
  { id: 'free', label: '空闲', category: 'rest', defaultDuration: 45, engineSubject: 'empty', cls: 'sub-free' },
];

export const CARD_TEMPLATE_MAP = new Map(CARD_TEMPLATES.map((t) => [t.id, t]));
export const COURSE_TEMPLATES = CARD_TEMPLATES.filter((t) => t.category === 'course');
export const REST_TEMPLATES = CARD_TEMPLATES.filter((t) => t.category === 'rest');

let nextCardSeq = 1;

function makeCardId() {
  const id = `sc_${Date.now().toString(36)}_${nextCardSeq++}`;
  return id;
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function formatMinutes(minutes) {
  const m = clamp(Math.round(Number(minutes) || 0), 0, MINUTES_PER_DAY);
  if (m === MINUTES_PER_DAY) return '24:00';
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function formatDurationLabel(durationMin) {
  const d = Math.max(0, Math.round(Number(durationMin) || 0));
  const h = Math.floor(d / 60);
  const m = d % 60;
  if (h === 0) return `${m}分`;
  if (m === 0) return `${h}小时`;
  return `${h}小时${m}分`;
}

export function formatCompactDurationLabel(durationMin) {
  const d = Math.max(0, Math.round(Number(durationMin) || 0));
  const h = Math.floor(d / 60);
  const m = d % 60;
  if (h === 0) return `${m}分`;
  if (m === 0) return `${h}h`;
  return `${h}h${m}m`;
}

export function computeAutoScrollDelta({
  clientX,
  clientY,
  rect,
  edgePx = 28,
  stepPx = 10,
  allowTopEdge = true,
  allowBottomEdge = true,
} = {}) {
  if (!rect) return 0;
  if (
    clientX < rect.left ||
    clientX > rect.right ||
    clientY < rect.top ||
    clientY > rect.bottom
  ) {
    return 0;
  }
  if (allowTopEdge && clientY < rect.top + edgePx) return -stepPx;
  if (allowBottomEdge && clientY > rect.bottom - edgePx) return stepPx;
  return 0;
}

export function getMajorTicks() {
  const ticks = [];
  for (let m = 0; m <= MINUTES_PER_DAY; m += MAJOR_TICK_MINUTES) {
    ticks.push(m);
  }
  return ticks;
}

export function shouldShowMinorTicks(pxPerMin) {
  return Number(pxPerMin) >= 1.8;
}

export function minutesToY(minutes, pxPerMin) {
  const m = clamp(Number(minutes) || 0, 0, MINUTES_PER_DAY);
  return m * Number(pxPerMin);
}

export function yToMinutes(y, pxPerMin, snap = MINOR_TICK_MINUTES) {
  const safePx = Math.max(0.0001, Number(pxPerMin) || 1);
  const safeSnap = Math.max(1, Number(snap) || 1);
  const raw = (Number(y) || 0) / safePx;
  const snapped = Math.round(raw / safeSnap) * safeSnap;
  return clamp(snapped, 0, MINUTES_PER_DAY);
}

export function xToDay(x, width, viewMode = 'week', activeDay = 0) {
  if (viewMode === 'day') {
    return clamp(Math.floor(Number(activeDay) || 0), 0, DAYS_COUNT - 1);
  }
  const safeW = Math.max(1, Number(width) || 1);
  const ratio = clamp((Number(x) || 0) / safeW, 0, 0.999999);
  return clamp(Math.floor(ratio * DAYS_COUNT), 0, DAYS_COUNT - 1);
}

export function dayToXRange(day, width, viewMode = 'week', activeDay = 0) {
  const safeW = Math.max(0, Number(width) || 0);
  if (viewMode === 'day') {
    return { left: 0, width: safeW };
  }
  const d = clamp(Math.floor(Number(day) || 0), 0, DAYS_COUNT - 1);
  const colW = safeW / DAYS_COUNT;
  return { left: d * colW, width: colW };
}

export function snapDurationMinutes(durationMin, startMin = 0, snap = MINOR_TICK_MINUTES) {
  const safeStart = clamp(Math.round(Number(startMin) || 0), 0, MINUTES_PER_DAY - MIN_CARD_DURATION);
  const safeSnap = Math.max(1, Number(snap) || 1);
  const maxDur = MINUTES_PER_DAY - safeStart;
  const raw = Math.round((Number(durationMin) || 0) / safeSnap) * safeSnap;
  return clamp(raw, MIN_CARD_DURATION, maxDur);
}

export function addCard(cards, { day, type, startMin, durationMin, id } = {}) {
  const tpl = CARD_TEMPLATE_MAP.get(type);
  if (!tpl) return cards.map((c) => ({ ...c }));
  const safeDay = clamp(Math.floor(Number(day) || 0), 0, DAYS_COUNT - 1);
  const safeStart = clamp(Math.round(Number(startMin) || 0), 0, MINUTES_PER_DAY - MIN_CARD_DURATION);
  const safeDur = snapDurationMinutes(durationMin ?? tpl.defaultDuration, safeStart);
  const card = {
    id: id || makeCardId(),
    day: safeDay,
    type: tpl.id,
    startMin: safeStart,
    durationMin: safeDur,
  };
  return [...cards.map((c) => ({ ...c })), card];
}

export function moveCard(cards, cardId, { day, startMin } = {}) {
  return cards.map((c) => {
    if (c.id !== cardId) return { ...c };
    const nextDay = day === undefined ? c.day : clamp(Math.floor(Number(day) || 0), 0, DAYS_COUNT - 1);
    const rawStart = startMin === undefined ? c.startMin : Math.round(Number(startMin) || 0);
    const maxStart = Math.max(0, MINUTES_PER_DAY - c.durationMin);
    const nextStart = clamp(rawStart, 0, maxStart);
    return { ...c, day: nextDay, startMin: nextStart };
  });
}

export function resizeCard(cards, cardId, nextDurationMin) {
  return cards.map((c) => {
    if (c.id !== cardId) return { ...c };
    const dur = snapDurationMinutes(nextDurationMin, c.startMin);
    return { ...c, durationMin: dur };
  });
}

export function removeCard(cards, cardId) {
  return cards.filter((c) => c.id !== cardId).map((c) => ({ ...c }));
}

export function updateCardType(cards, cardId, nextType) {
  if (!CARD_TEMPLATE_MAP.has(nextType)) return cards.map((c) => ({ ...c }));
  return cards.map((c) => (c.id === cardId ? { ...c, type: nextType } : { ...c }));
}

export function findOverlappingCardIds(cards) {
  const overlap = new Set();
  for (let i = 0; i < cards.length; i++) {
    const a = cards[i];
    const aEnd = a.startMin + a.durationMin;
    for (let j = i + 1; j < cards.length; j++) {
      const b = cards[j];
      if (a.day !== b.day) continue;
      const bEnd = b.startMin + b.durationMin;
      if (a.startMin < bEnd && b.startMin < aEnd) {
        overlap.add(a.id);
        overlap.add(b.id);
      }
    }
  }
  return overlap;
}

export function copyDayCardsToDays(cards, fromDay, targetDays) {
  const srcDay = clamp(Math.floor(Number(fromDay) || 0), 0, DAYS_COUNT - 1);
  const srcCards = cards.filter((c) => c.day === srcDay);
  const targets = new Set(
    (Array.isArray(targetDays) ? targetDays : [])
      .map((d) => Math.floor(Number(d)))
      .filter((d) => d >= 0 && d < DAYS_COUNT && d !== srcDay)
  );
  if (targets.size === 0) return cards.map((c) => ({ ...c }));

  const kept = cards.filter((c) => !targets.has(c.day)).map((c) => ({ ...c }));
  for (const d of [...targets].sort((a, b) => a - b)) {
    for (const sc of srcCards) {
      kept.push({
        id: makeCardId(),
        day: d,
        type: sc.type,
        startMin: sc.startMin,
        durationMin: sc.durationMin,
      });
    }
  }
  return kept;
}

export function copyDayCardsToWeek(cards, fromDay) {
  return copyDayCardsToDays(cards, fromDay, [0, 1, 2, 3, 4, 5, 6]);
}

export function clearDayCards(cards, day) {
  const d = clamp(Math.floor(Number(day) || 0), 0, DAYS_COUNT - 1);
  return cards.filter((c) => c.day !== d).map((c) => ({ ...c }));
}

export function clearAllCards() {
  return [];
}

export function cardsFromTimetable(timetable) {
  const out = [];
  if (!Array.isArray(timetable)) return out;

  for (let d = 0; d < DAYS_COUNT; d++) {
    const row = Array.isArray(timetable[d]) ? timetable[d] : [];
    let h = 0;
    while (h < 24) {
      const sub = row[h] ?? 'empty';
      if (sub === 'empty' || !CARD_TEMPLATE_MAP.has(sub)) {
        h += 1;
        continue;
      }
      let endH = h + 1;
      while (endH < 24 && row[endH] === sub) {
        endH += 1;
      }
      out.push({
        id: `init_${d}_${h}_${sub}`,
        day: d,
        type: sub,
        startMin: h * 60,
        durationMin: (endH - h) * 60,
      });
      h = endH;
    }
  }
  return out;
}

/**
 * Convert minute-precision XY cards to engine timetable[7][24].
 * Rule: For each hour [h*60, (h+1)*60), compute covered minutes per engine subject.
 * - Majority duration wins.
 * - Ties break in favor of the card placed later (higher array index).
 * - Rest card 'free' maps to engine 'empty' (idle / unscheduled hours).
 */
export function cardsToTimetable(cards) {
  const tt = Array.from({ length: DAYS_COUNT }, () => Array(24).fill('empty'));
  if (!Array.isArray(cards) || cards.length === 0) return tt;

  for (let d = 0; d < DAYS_COUNT; d++) {
    const dayCards = [];
    for (let idx = 0; idx < cards.length; idx++) {
      const c = cards[idx];
      if (!c || c.day !== d) continue;
      const tpl = CARD_TEMPLATE_MAP.get(c.type);
      if (!tpl) continue;
      const start = clamp(Number(c.startMin) || 0, 0, MINUTES_PER_DAY);
      const end = clamp(start + (Number(c.durationMin) || 0), start, MINUTES_PER_DAY);
      if (end <= start) continue;
      dayCards.push({
        subject: tpl.engineSubject,
        start,
        end,
        order: idx,
      });
    }
    if (dayCards.length === 0) continue;

    for (let h = 0; h < 24; h++) {
      const hStart = h * 60;
      const hEnd = hStart + 60;
      const tally = new Map(); // subject -> { mins, lastOrder }
      for (const item of dayCards) {
        const ov = Math.min(hEnd, item.end) - Math.max(hStart, item.start);
        if (ov <= 0) continue;
        const prev = tally.get(item.subject) ?? { mins: 0, lastOrder: -1 };
        tally.set(item.subject, {
          mins: prev.mins + ov,
          lastOrder: Math.max(prev.lastOrder, item.order),
        });
      }
      if (tally.size === 0) continue;
      let bestSub = 'empty';
      let bestMins = -1;
      let bestOrder = -1;
      for (const [sub, stat] of tally.entries()) {
        if (stat.mins > bestMins || (stat.mins === bestMins && stat.lastOrder > bestOrder)) {
          bestSub = sub;
          bestMins = stat.mins;
          bestOrder = stat.lastOrder;
        }
      }
      tt[d][h] = bestSub;
    }
  }
  return tt;
}
