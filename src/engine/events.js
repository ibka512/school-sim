import eventsData from '../../config/events.json' with { type: 'json' };

export const T2_EVENT_IDS = [
  'EV01',
  'EV03',
  'EV05',
  'EV07',
  'EV11',
  'EV24',
  'EV25',
  'EV26',
  'EV27',
  'EV32',
];

const EVENT_BY_ID = new Map(eventsData.events.map((ev) => [ev.id, ev]));
const ONCE_ONLY_EVENTS = new Set(['EV27']);
const DEFAULT_COOLDOWN_DAYS = 7;

export function getAllEvents() {
  return eventsData.events;
}

export function getEventById(id) {
  return EVENT_BY_ID.get(id) ?? null;
}

export function getT2Events() {
  return T2_EVENT_IDS.map((id) => EVENT_BY_ID.get(id)).filter(Boolean);
}

function buildEventRecord(ev, day) {
  return {
    id: ev.id,
    name: ev.name,
    category: ev.category,
    sampleCopy: ev.sampleCopy,
    triggerCondition: ev.triggerCondition,
    effects: { ...ev.effects },
    day,
  };
}

function canTrigger(tracker, id, day) {
  if (ONCE_ONLY_EVENTS.has(id) && tracker.onceFired[id]) return false;
  const readyDay = tracker.cooldowns[id] ?? 0;
  return day >= readyDay;
}

function markTriggered(tracker, id, day) {
  tracker.cooldowns[id] = day + DEFAULT_COOLDOWN_DAYS;
  if (ONCE_ONLY_EVENTS.has(id)) {
    tracker.onceFired[id] = true;
  }
  if (!tracker.historyIds.includes(id)) {
    tracker.historyIds.push(id);
  }
}

function countWindow(window7, predicate) {
  return window7.reduce((sum, entry) => sum + (predicate(entry) ? 1 : 0), 0);
}

// Evaluates the 10 T2 events against the post-day state and returns triggered event specs.
export function evaluateT2Events(state) {
  const tracker = state.eventTracker;
  const w7 = tracker.window7;
  const day = state.day;
  const today = w7[w7.length - 1] ?? {};
  const triggered = [];

  const check = (id, cond) => {
    if (!cond) return;
    if (!canTrigger(tracker, id, day)) return;
    const ev = getEventById(id);
    if (!ev) return;
    triggered.push(ev);
    markTriggered(tracker, id, day);
  };

  check('EV01', state.modules.toilet === 'W1' && tracker.toiletL1Streak >= 2);
  check(
    'EV03',
    (state.modules.schedule === 'S3' ||
      state.modules.schedule === 'S4' ||
      (today.earlyMorningClassCount ?? 0) >= 1) &&
      state.stats.fatigue >= 65
  );
  check('EV05', state.modules.dormitory === 'D1' && tracker.dormL1RunDays >= 4);
  check(
    'EV07',
    countWindow(w7, (d) => d.mildRevenue) >= 2 && state.satisfaction.school < 65
  );
  check(
    'EV11',
    (state.modules.toilet === 'W2' || state.modules.toilet === 'W3') &&
      state.policies.toiletClean === 'CLN3'
  );
  check('EV24', countWindow(w7, (d) => d.mathCount >= 8) >= 2);
  check(
    'EV25',
    tracker.historyIds.includes('EV24') &&
      (state.stats.teacherFatigue >= 85 ||
        countWindow(w7, (d) => d.maxSameSubjectCount >= 8) >= 3)
  );
  check('EV26', countWindow(w7, (d) => d.midnightClassCount >= 4) >= 2);
  check('EV27', countWindow(w7, (d) => d.midnightMathCount >= 4) >= 3);
  check('EV32', countWindow(w7, (d) => d.noHotDish) >= 4);

  return triggered.map((ev) => buildEventRecord(ev, day));
}

export function triggerEventById(state, eventId, applyActionFn) {
  const ev = getEventById(eventId);
  if (!ev) throw new Error(`Unknown event id: ${eventId}`);

  if (ONCE_ONLY_EVENTS.has(eventId) && state.eventTracker?.onceFired?.[eventId]) {
    return { state, triggered: false, record: null };
  }

  let next = applyActionFn(state, {
    type: 'APPLY_EVENT',
    id: ev.id,
    cash: ev.effects.cash,
    satisfaction: ev.effects.satisfaction,
    academics: ev.effects.academics,
    supervisor: ev.effects.supervisor,
    durationDays: ev.effects.durationDays,
  });

  const record = buildEventRecord(ev, next.day);
  next.pendingEvents = [...next.pendingEvents, record];
  next.triggeredEvents = [...next.triggeredEvents, record];
  markTriggered(next.eventTracker, ev.id, next.day);
  return { state: next, triggered: true, record };
}
