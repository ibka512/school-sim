import test from 'node:test';
import assert from 'node:assert/strict';

import { createInitialState, createDefaultWeekTimetable } from '../src/engine/state.js';
import { stepDay } from '../src/engine/sim.js';
import { analyzeDayTimetable } from '../src/engine/formulas.js';
import {
  MINUTES_PER_DAY,
  MAJOR_TICK_MINUTES,
  MINOR_TICK_MINUTES,
  MIN_CARD_DURATION,
  DAYS_COUNT,
  CARD_TEMPLATES,
  getMajorTicks,
  formatMinutes,
  formatDurationLabel,
  formatCompactDurationLabel,
  computeAutoScrollDelta,
  minutesToY,
  yToMinutes,
  shouldShowMinorTicks,
  xToDay,
  dayToXRange,
  snapDurationMinutes,
  addCard,
  moveCard,
  resizeCard,
  removeCard,
  updateCardType,
  findOverlappingCardIds,
  copyDayCardsToWeek,
  copyDayCardsToDays,
  clearDayCards,
  cardsFromTimetable,
  cardsToTimetable,
} from '../src/ui/schedule-grid-model.js';

test('Y-axis scale conversions: 1440m day, 45m major ticks (32 intervals), 1m minor ticks', () => {
  assert.equal(MINUTES_PER_DAY, 1440);
  assert.equal(MAJOR_TICK_MINUTES, 45);
  assert.equal(MINOR_TICK_MINUTES, 1);
  assert.equal(DAYS_COUNT, 7);

  const ticks = getMajorTicks();
  assert.equal(ticks.length, 33); // 0..1440 inclusive => 32 major intervals
  assert.equal(ticks[0], 0);
  assert.equal(ticks[1], 45);
  assert.equal(ticks[2], 90);
  assert.equal(ticks[32], 1440);

  assert.equal(formatMinutes(0), '00:00');
  assert.equal(formatMinutes(45), '00:45');
  assert.equal(formatMinutes(90), '01:30');
  assert.equal(formatMinutes(1440), '24:00');

  // Round-trip minutes <-> y with 1-minute snapping
  const pxPerMin = 1.6;
  assert.equal(minutesToY(45, pxPerMin), 72);
  assert.equal(yToMinutes(72, pxPerMin), 45);
  assert.equal(yToMinutes(72.6, pxPerMin), 45);
  assert.equal(yToMinutes(73.1, pxPerMin), 46);
  assert.equal(yToMinutes(-20, pxPerMin), 0);
  assert.equal(yToMinutes(99999, pxPerMin), 1440);

  // Minor ticks visible when zoomed in, hidden in compact overview
  assert.equal(shouldShowMinorTicks(0.55), false);
  assert.equal(shouldShowMinorTicks(2.4), true);
});

test('X-axis 7-day mapping covers Mon-Sun evenly and clamps bounds', () => {
  const width = 350;
  for (let d = 0; d < 7; d++) {
    const range = dayToXRange(d, width, 'week', 0);
    assert.ok(Math.abs(range.left - d * 50) < 1e-6);
    assert.ok(Math.abs(range.width - 50) < 1e-6);
    assert.equal(xToDay(range.left + 1, width, 'week', 0), d);
    assert.equal(xToDay(range.left + range.width - 1, width, 'week', 0), d);
  }
  assert.equal(xToDay(-10, width, 'week', 0), 0);
  assert.equal(xToDay(width + 20, width, 'week', 0), 6);

  // Single-day mode pins xToDay to activeDay and fills full width
  assert.equal(xToDay(10, width, 'day', 4), 4);
  assert.equal(xToDay(340, width, 'day', 4), 4);
  assert.deepEqual(dayToXRange(4, width, 'day', 4), { left: 0, width: 350 });
});

test('card templates, stretch snapping (1m snap, min 15m), and pure CRUD operations', () => {
  const ids = CARD_TEMPLATES.map((t) => t.id);
  for (const required of ['chinese', 'math', 'english', 'pe', 'art', 'study', 'free']) {
    assert.ok(ids.includes(required), `missing template: ${required}`);
  }

  assert.equal(MIN_CARD_DURATION, 15);
  assert.equal(snapDurationMinutes(5, 480), 15);
  assert.equal(snapDurationMinutes(47.4, 480), 47);
  assert.equal(snapDurationMinutes(47.6, 480), 48);
  assert.equal(snapDurationMinutes(200, 1400), 40); // capped at 1440 - 1400

  assert.equal(formatDurationLabel(45), '45分');
  assert.equal(formatDurationLabel(60), '1小时');
  assert.equal(formatDurationLabel(135), '2小时15分');

  const initial = [];
  const added = addCard(initial, { day: 1, type: 'math', startMin: 480, durationMin: 45, id: 'c1' });
  assert.equal(initial.length, 0); // pure
  assert.equal(added.length, 1);
  assert.equal(added[0].day, 1);
  assert.equal(added[0].startMin, 480);
  assert.equal(added[0].durationMin, 45);

  const moved = moveCard(added, 'c1', { day: 3, startMin: 1420 });
  assert.equal(moved[0].day, 3);
  assert.equal(moved[0].startMin, 1395); // clamped so end <= 1440
  assert.equal(added[0].day, 1); // pure

  const resized = resizeCard(added, 'c1', 135.4);
  assert.equal(resized[0].durationMin, 135);
  assert.equal(added[0].durationMin, 45); // pure

  const minResized = resizeCard(added, 'c1', 3);
  assert.equal(minResized[0].durationMin, 15);

  const changed = updateCardType(added, 'c1', 'english');
  assert.equal(changed[0].type, 'english');

  const deleted = removeCard(added, 'c1');
  assert.equal(deleted.length, 0);
});

test('cards <-> engine timetable[7][24] round-trip and majority minute mapping', () => {
  const defaultTt = createDefaultWeekTimetable();
  const cards = cardsFromTimetable(defaultTt);
  assert.ok(cards.length > 0);
  const mappedBack = cardsToTimetable(cards);
  // Engine's default 'sleep' hours are idle blocks represented by the 'free' card -> 'empty'
  const normalized = defaultTt.map(row => row.map(s => s === 'sleep' ? 'empty' : s));
  assert.deepEqual(mappedBack, normalized);

  // Single 45m math card inside 08:00-08:45 maps hour 8 to 'math'
  const c45 = addCard([], { day: 0, type: 'math', startMin: 480, durationMin: 45, id: 'm1' });
  const tt45 = cardsToTimetable(c45);
  assert.equal(tt45[0][8], 'math');
  assert.equal(tt45[0][7], 'empty');

  // Majority rule: 40m chinese + 20m math in hour 9 -> chinese
  let mix = addCard([], { day: 0, type: 'chinese', startMin: 540, durationMin: 40, id: 'ch' });
  mix = addCard(mix, { day: 0, type: 'math', startMin: 580, durationMin: 20, id: 'ma' });
  assert.equal(cardsToTimetable(mix)[0][9], 'chinese');

  // Tie (30m each): later card in array wins
  let tie = addCard([], { day: 0, type: 'chinese', startMin: 600, durationMin: 30, id: 't1' });
  tie = addCard(tie, { day: 0, type: 'english', startMin: 630, durationMin: 30, id: 't2' });
  assert.equal(cardsToTimetable(tie)[0][10], 'english');

  // Rest card 'free' maps to engine 'empty' (idle hours)
  let rest = addCard([], { day: 0, type: 'free', startMin: 720, durationMin: 60, id: 'f1' });
  rest = addCard(rest, { day: 0, type: 'free', startMin: 780, durationMin: 60, id: 'f2' });
  const restTt = cardsToTimetable(rest);
  assert.equal(restTt[0][12], 'empty');
  assert.equal(restTt[0][13], 'empty');

  // Copy/clear helpers generate independent cards
  const copiedWeek = copyDayCardsToWeek(c45, 0);
  assert.equal(copiedWeek.length, 7);
  assert.equal(new Set(copiedWeek.map((c) => c.id)).size, 7);
  const copiedSome = copyDayCardsToDays(c45, 0, [2, 5]);
  assert.equal(copiedSome.length, 3);
  const clearedMon = clearDayCards(copiedSome, 0);
  assert.equal(clearedMon.filter((c) => c.day === 0).length, 0);
  assert.equal(clearedMon.filter((c) => c.day === 2).length, 1);
});

test('zero-block extreme schedules: overlap flagged without blocking; full-week math & midnight trigger engine rules', () => {
  // Overlapping cards are allowed and detected
  let cards = addCard([], { day: 0, type: 'math', startMin: 480, durationMin: 90, id: 'o1' });
  cards = addCard(cards, { day: 0, type: 'chinese', startMin: 510, durationMin: 60, id: 'o2' });
  cards = addCard(cards, { day: 0, type: 'pe', startMin: 600, durationMin: 45, id: 'o3' });
  assert.equal(cards.length, 3);
  const overlaps = findOverlappingCardIds(cards);
  assert.equal(overlaps.has('o1'), true);
  assert.equal(overlaps.has('o2'), true);
  assert.equal(overlaps.has('o3'), false);

  // Full week 24h math (1440m card copied to all 7 days)
  const monAllMath = addCard([], { day: 0, type: 'math', startMin: 0, durationMin: 1440, id: 'allm' });
  const weekAllMath = copyDayCardsToWeek(monAllMath, 0);
  const ttAllMath = cardsToTimetable(weekAllMath);

  const stats = analyzeDayTimetable(ttAllMath[0]);
  assert.equal(stats.mathCount, 24);
  assert.equal(stats.midnightClassCount, 6);
  assert.equal(stats.hasSingleSubjectOverload, true);
  assert.equal(stats.shiftBioHours, 12);

  let s = createInitialState(7);
  s.timetable = ttAllMath;
  const after1 = stepDay(s, { enableEvents: false });
  assert.equal(after1.history[0].dailyExpense, 1800 + 765);

  // Run 4 days with events enabled -> midnight math triggers EV26 & EV27
  let sEv = createInitialState(9);
  sEv.timetable = ttAllMath;
  for (let i = 0; i < 4; i++) {
    sEv = stepDay(sEv, { enableEvents: true });
  }
  const fired = new Set(sEv.eventTracker.historyIds);
  assert.ok(fired.has('EV26'), `expected EV26 in ${[...fired].join(',')}`);
  assert.ok(fired.has('EV27'), `expected EV27 in ${[...fired].join(',')}`);
});

test('compact duration formatting and bounded auto-scroll delta helpers', () => {
  assert.equal(formatCompactDurationLabel(45), '45分');
  assert.equal(formatCompactDurationLabel(60), '1h');
  assert.equal(formatCompactDurationLabel(206), '3h26m');
  assert.equal(formatCompactDurationLabel(135), '2h15m');
  assert.equal(formatDurationLabel(206), '3小时26分');

  const rect = { left: 0, right: 390, top: 274, bottom: 752 };
  assert.equal(computeAutoScrollDelta({ clientX: 100, clientY: 156, rect }), 0);
  assert.equal(computeAutoScrollDelta({ clientX: 100, clientY: 273, rect }), 0);
  assert.equal(computeAutoScrollDelta({ clientX: 100, clientY: 753, rect }), 0);
  assert.equal(computeAutoScrollDelta({ clientX: -1, clientY: 280, rect }), 0);
  assert.equal(computeAutoScrollDelta({ clientX: 391, clientY: 280, rect }), 0);
  assert.equal(
    computeAutoScrollDelta({ clientX: 100, clientY: 280, rect, allowTopEdge: false }),
    0
  );
  assert.equal(
    computeAutoScrollDelta({ clientX: 100, clientY: 280, rect, allowTopEdge: true }),
    -10
  );
  assert.equal(
    computeAutoScrollDelta({ clientX: 100, clientY: 740, rect, allowBottomEdge: true }),
    10
  );
  assert.equal(computeAutoScrollDelta({ clientX: 100, clientY: 450, rect }), 0);
});
