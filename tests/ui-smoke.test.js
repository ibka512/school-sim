import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createInitialState } from '../src/engine/state.js';
import { applyAction, stepDay } from '../src/engine/sim.js';
import {
  calcSubjectMarginalGain,
  analyzeDayTimetable,
  calcNightShiftExtraCost,
} from '../src/engine/formulas.js';
import { T2_EVENT_IDS, getT2Events, triggerEventById } from '../src/engine/events.js';
import {
  applyBrushToCell,
  copyDayToWeek,
  copyDayToDays,
  clearDay,
  applyRoutineToDaySlots,
  TIME_BLOCKS,
  BLOCK_PRESETS,
  summarizeBlockSlots,
  applyBlockPresetToDay,
} from '../src/ui/timetable.js';
import { EVENT_TAB_MAP, createDanmakuQueue } from '../src/ui/danmaku.js';
import { createModalQueue } from '../src/ui/modals.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('timetable pure helpers: brush, copyWeek, copyDays, clearDay, routine', () => {
  const s = createInitialState(1);
  const painted = applyBrushToCell(s.timetable, 0, 8, 'art');
  assert.equal(painted[0][8], 'art');
  assert.equal(s.timetable[0][8], 'math'); // pure

  const copiedAll = copyDayToWeek(painted, 0);
  for (let d = 0; d < 7; d++) {
    assert.deepEqual(copiedAll[d], painted[0]);
  }

  const copiedSome = copyDayToDays(painted, 0, [2, 4]);
  assert.deepEqual(copiedSome[2], painted[0]);
  assert.deepEqual(copiedSome[4], painted[0]);
  assert.notDeepEqual(copiedSome[5], painted[0]);

  const cleared = clearDay(painted, 0);
  assert.ok(cleared[0].every((x) => x === 'empty'));

  const routineSlots = applyRoutineToDaySlots(Array(24).fill('math'), {
    wakeHour: 7,
    lightsOutHour: 23,
    napHours: 2,
  });
  assert.equal(routineSlots[23], 'sleep');
  assert.equal(routineSlots[0], 'sleep');
  assert.equal(routineSlots[6], 'sleep');
  assert.equal(routineSlots[7], 'math');
  assert.equal(routineSlots[12], 'empty');
  assert.equal(routineSlots[13], 'empty');
});

test('timetable block helpers: 4 blocks cover 0-23h, presets apply purely, summaries detect midnight', () => {
  assert.equal(TIME_BLOCKS.length, 4);
  const allHours = TIME_BLOCKS.flatMap((b) => b.hours);
  assert.deepEqual(
    allHours,
    Array.from({ length: 24 }, (_, i) => i)
  );
  assert.equal(BLOCK_PRESETS.length, 6);

  const s = createInitialState(1);
  const nightMath = applyBlockPresetToDay(s.timetable, 0, 'night', 'all_math');
  assert.deepEqual(nightMath[0].slice(0, 6), Array(6).fill('math'));
  assert.deepEqual(s.timetable[0].slice(0, 6), Array(6).fill('sleep')); // pure

  const nightSummary = summarizeBlockSlots(nightMath[0], TIME_BLOCKS[0]);
  assert.equal(nightSummary.summaryText, '数学×6');
  assert.equal(nightSummary.hasMidnightClass, true);

  const mixDay = applyBlockPresetToDay(nightMath, 0, 'morning', 'core_mix');
  assert.deepEqual(mixDay[0].slice(6, 12), ['chinese', 'math', 'english', 'math', 'chinese', 'english']);
  const mixSummary = summarizeBlockSlots(mixDay[0], TIME_BLOCKS[1]);
  assert.equal(mixSummary.summaryText, '语文×2 数学×2 英语×2');
  assert.equal(mixSummary.hasMidnightClass, false);

  const clearedEvening = applyBlockPresetToDay(mixDay, 0, 'evening', 'clear_block');
  assert.deepEqual(clearedEvening[0].slice(18, 24), Array(6).fill('empty'));
  assert.equal(summarizeBlockSlots(clearedEvening[0], TIME_BLOCKS[3]).summaryText, '空白×6');
});

test('timetable engine rules: >=8 same subject decay/fatigue, midnight x1.8 cost, Shift_bio', () => {
  // Marginal decay: 1-3=1.0, 4=0.7, 5=0.3, 6+=0.05
  const m3 = calcSubjectMarginalGain(3);
  assert.equal(m3.totalEffective, 3);
  const m6 = calcSubjectMarginalGain(6);
  assert.ok(Math.abs(m6.totalEffective - 4.05) < 1e-6);
  assert.equal(m6.lastMultiplier, 0.05);

  // Night shift cost for 6 midnight classes on T1 (850/day) -> +680 wage + 85 light = +765
  const night = calcNightShiftExtraCost(6, 850, 1);
  assert.equal(night.teacherExtra, 680);
  assert.equal(night.lightingExtra, 85);
  assert.equal(night.totalExtra, 765);

  let s = createInitialState(10);
  // Put 6 midnight math + 2 daytime math = 8 math classes on Monday (day 0)
  for (let h = 0; h < 6; h++) {
    s = applyAction(s, { type: 'SET_TIMETABLE_CELL', day: 0, hour: h, subject: 'math' });
  }
  s = applyAction(s, { type: 'SET_TIMETABLE_CELL', day: 0, hour: 8, subject: 'math' });
  s = applyAction(s, { type: 'SET_TIMETABLE_CELL', day: 0, hour: 9, subject: 'math' });
  // Move sleep to afternoon to verify Shift_bio > 0
  for (let h = 12; h <= 19; h++) {
    s = applyAction(s, { type: 'SET_TIMETABLE_CELL', day: 0, hour: h, subject: 'sleep' });
  }
  s = applyAction(s, { type: 'SET_TIMETABLE_CELL', day: 0, hour: 22, subject: 'empty' });
  s = applyAction(s, { type: 'SET_TIMETABLE_CELL', day: 0, hour: 23, subject: 'empty' });

  const info = analyzeDayTimetable(s.timetable[0]);
  assert.equal(info.midnightClassCount, 6);
  assert.equal(info.midnightMathCount, 6);
  assert.equal(info.mathCount, 8);
  assert.equal(info.hasSingleSubjectOverload, true);
  assert.ok(info.shiftBioHours >= 6);

  const after1 = stepDay(s, { enableEvents: false });
  assert.equal(after1.history[0].dailyExpense, 1800 + 765);
  assert.equal(after1.stats.teacherFatigue, 45); // 20 + 25 overload
  assert.ok(after1.hiddenNeeds.N06 >= 6);
});

test('all 10 T2 events exist, trigger via triggerEventById, and EV27 is once per semester', () => {
  const list = getT2Events();
  assert.equal(list.length, 10);
  assert.deepEqual(
    list.map((e) => e.id),
    T2_EVENT_IDS
  );

  for (const id of T2_EVENT_IDS) {
    const s0 = createInitialState(2);
    const { state: s1, triggered, record } = triggerEventById(s0, id, applyAction);
    assert.equal(triggered, true, `event ${id} should trigger`);
    assert.equal(record.id, id);
    assert.equal(s1.pendingEvents.length, 1);
    assert.equal(s1.triggeredEvents.length, 1);
    assert.equal(s1.cash, s0.cash + record.effects.cash);
    assert.ok(EVENT_TAB_MAP[id], `event ${id} should map to a tab`);
  }

  // EV27 once-only limit
  const s0 = createInitialState(3);
  const r1 = triggerEventById(s0, 'EV27', applyAction);
  assert.equal(r1.triggered, true);
  const r2 = triggerEventById(r1.state, 'EV27', applyAction);
  assert.equal(r2.triggered, false);
});

test('7-day rolling window triggers EV01, EV05, EV24, EV25, EV26, EV27, EV32 automatically', () => {
  let s = createInitialState(9);
  for (let h = 0; h < 6; h++) {
    s = applyAction(s, { type: 'SET_TIMETABLE_CELL', day: 0, hour: h, subject: 'math' });
  }
  s = applyAction(s, { type: 'SET_TIMETABLE_CELL', day: 0, hour: 8, subject: 'math' });
  s = applyAction(s, { type: 'SET_TIMETABLE_CELL', day: 0, hour: 9, subject: 'math' });
  s = applyAction(s, { type: 'COPY_TIMETABLE_DAY', fromDay: 0, targetDays: [1, 2, 3, 4, 5, 6] });
  s = applyAction(s, { type: 'SET_CANTEEN_NO_HOT_DISH', enabled: true });

  for (let i = 0; i < 4; i++) {
    s = stepDay(s, { enableEvents: true });
  }
  const firedIds = new Set(s.eventTracker.historyIds);
  for (const expected of ['EV01', 'EV05', 'EV24', 'EV25', 'EV26', 'EV27', 'EV32']) {
    assert.ok(firedIds.has(expected), `expected ${expected} in ${[...firedIds].join(',')}`);
  }
});

test('danmaku queue and modal queue handle ordering and dismissal', () => {
  const events = getT2Events();
  const dq = createDanmakuQueue(events);
  const initialList = dq.list(5);
  assert.equal(initialList.length, 5);

  dq.pushUrgent({ id: 'EV26', name: '紧急夜课', sampleCopy: '凌晨三点亮如白昼', category: '负向' });
  const first = dq.next();
  assert.equal(first.id, 'EV26');
  assert.equal(first.urgent, true);
  assert.equal(first.targetTab, 'timetable');

  const mq = createModalQueue();
  mq.enqueueMany([events[0], events[1]]);
  assert.equal(mq.size(), 2);
  assert.ok(mq.getText().includes(events[0].id));
  mq.dismiss();
  assert.equal(mq.size(), 1);
  assert.ok(mq.getText().includes(events[1].id));
  mq.dismiss();
  assert.equal(mq.size(), 0);
  assert.equal(mq.getText(), '');
});

test('static asset & ES module import check: zero missing files or empty deliverables', () => {
  const requiredFiles = [
    'index.html',
    'DESIGN.md',
    'README.md',
    'src/main.js',
    'src/ui/topbar.js',
    'src/ui/timetable.js',
    'src/ui/schedule-grid-model.js',
    'src/ui/schedule-grid.js',
    'src/ui/modals.js',
    'src/ui/danmaku.js',
    'src/ui/layout.css',
    'src/map/campus-canvas.js',
    'src/engine/events.js',
    'tests/ui-smoke.test.js',
    'tests/schedule-grid.test.js',
  ];

  for (const rel of requiredFiles) {
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `missing required file: ${rel}`);
    assert.ok(fs.statSync(abs).size > 0, `empty file: ${rel}`);
  }

  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const htmlWithoutDataUri = html.replace(/href="data:image\/svg\+xml,[^"]*"/gi, '');
  assert.ok(!/https?:\/\//i.test(htmlWithoutDataUri), 'index.html must not depend on external CDNs');
  const htmlRefs = [...html.matchAll(/(?:src|href)="(\.[^"]+)"/g)].map((m) => m[1]);
  assert.ok(htmlRefs.length >= 2);
  for (const ref of htmlRefs) {
    assert.ok(fs.existsSync(path.resolve(ROOT, ref)), `missing html asset: ${ref}`);
  }

  const jsFiles = [
    'src/main.js',
    'src/ui/topbar.js',
    'src/ui/timetable.js',
    'src/ui/schedule-grid-model.js',
    'src/ui/schedule-grid.js',
    'src/ui/modals.js',
    'src/ui/danmaku.js',
    'src/map/campus-canvas.js',
    'src/engine/events.js',
    'src/engine/sim.js',
    'src/engine/state.js',
    'src/engine/formulas.js',
    'src/engine/rng.js',
  ];

  for (const rel of jsFiles) {
    const abs = path.join(ROOT, rel);
    const src = fs.readFileSync(abs, 'utf8');
    const imports = [...src.matchAll(/from\s+['"](\.[^'"]+)['"]/g)].map((m) => m[1]);
    for (const spec of imports) {
      const target = path.resolve(path.dirname(abs), spec);
      assert.ok(fs.existsSync(target), `broken import in ${rel}: ${spec}`);
    }
  }
});

test('campus map and timetable editor are separate full-height screens', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(/id="app-shell"[^>]*data-screen="campus"/.test(html), 'app shell should start on campus screen');

  const css = fs.readFileSync(path.join(ROOT, 'src/ui/layout.css'), 'utf8');
  assert.ok(/\.phone-shell\[data-screen="timetable"\]\s+\.campus-stage\s*\{\s*display:\s*none;/.test(css), 'timetable screen must hide the campus map');
  assert.ok(/\.phone-shell\[data-screen="campus"\]\s+\.planner-dock\s*\{\s*display:\s*none;/.test(css), 'campus screen must hide the timetable editor');

  const gridSrc = fs.readFileSync(path.join(ROOT, 'src/ui/schedule-grid.js'), 'utf8');
  assert.ok(gridSrc.includes('data-act="backCampus"'), 'timetable toolbar needs a back-to-campus button');
  assert.ok(gridSrc.includes('onBackToCampus'), 'timetable editor must accept the back-to-campus callback');
  assert.ok(gridSrc.includes('onShow()'), 'timetable editor must re-measure when shown');

  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
  assert.ok(mainSrc.includes("setScreen('timetable')"), 'building taps should enter the timetable screen');
  assert.ok(mainSrc.includes("setScreen('campus')"), 'back button should return to the campus screen');
});

test('resize handle does not protrude below card and modals release focus before aria-hidden', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/ui/layout.css'), 'utf8');
  const handleAfterMatch = css.match(/\.xy-resize-handle::after\s*\{([^}]*)\}/);
  assert.ok(handleAfterMatch, 'expected .xy-resize-handle::after rule');
  assert.ok(!/bottom\s*:\s*-/.test(handleAfterMatch[1]), 'resize handle ::after must not use negative bottom offset');

  const modalsSrc = fs.readFileSync(path.join(ROOT, 'src/ui/modals.js'), 'utf8');
  assert.ok(modalsSrc.includes('inert'), 'modals should toggle inert when hidden');
  assert.ok(modalsSrc.includes('.blur()'), 'modals should blur focused descendants before setting aria-hidden');
});
