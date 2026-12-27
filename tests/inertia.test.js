import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/engine/rng.js';
import {
  calcShortagePenalty,
  calcTargetSatisfactions,
  applyAsymmetricInertia,
  calcSchoolSatisfaction,
  stepSatisfaction,
  calcAcademicsMultiplier,
  calcCanteenShare,
  calcQueueTimeMinutes,
  calcInspectionExposeRate,
} from '../src/engine/formulas.js';

function approxEqual(actual, expected, tol = 0.01, msg) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg ? msg + ': ' : ''}expected ${actual} to be within ${tol} of ${expected}`
  );
}

test('createRng is deterministic per seed and stays in bounds', () => {
  const r1 = createRng(12345);
  const r2 = createRng(12345);
  const r3 = createRng(54321);

  const seq1 = Array.from({ length: 20 }, () => r1.next());
  const seq2 = Array.from({ length: 20 }, () => r2.next());
  const seq3 = Array.from({ length: 20 }, () => r3.next());

  assert.deepEqual(seq1, seq2);
  assert.notDeepEqual(seq1, seq3);
  for (const v of seq1) {
    assert.ok(v >= 0 && v < 1, `rng value out of [0, 1): ${v}`);
  }

  for (let i = 0; i < 100; i++) {
    const n = r1.nextInt(3, 9);
    assert.ok(Number.isInteger(n) && n >= 3 && n <= 9);
  }
});

test('GDD §6.3 worked example A: Day 1 and Day 2 all-L1 asymmetric inertia', () => {
  const modsL1 = {
    curriculum: 55,
    classroom: 42,
    dormitory: 38,
    toilet: 25,
    schedule: 60,
  };

  approxEqual(calcShortagePenalty(modsL1), 4.0, 0.001, 'shortage penalty');

  const targets = calcTargetSatisfactions(modsL1, 0);
  approxEqual(targets.byArchetype.ST1, 41.2, 0.01, 'ST1 target');
  approxEqual(targets.byArchetype.ST2, 40.05, 0.01, 'ST2 target');
  approxEqual(targets.byArchetype.ST3, 42.5, 0.01, 'ST3 target');
  approxEqual(targets.byArchetype.ST4, 40.3, 0.01, 'ST4 target');
  approxEqual(targets.schoolTarget, 40.81, 0.01, 'T1 school target');

  const init = { ST1: 50, ST2: 50, ST3: 50, ST4: 50 };
  const day1 = stepSatisfaction(init, modsL1, 0);
  approxEqual(day1.schoolSat, 46.32, 0.01, 'Day 1 closing sat');

  const day2 = stepSatisfaction(day1.byArchetype, modsL1, 0);
  approxEqual(day2.schoolSat, 44.12, 0.01, 'Day 2 closing sat');
});

test('GDD §6.3 worked example B: Day 3 upgrade toilet L1->L2', () => {
  const modsL1 = {
    curriculum: 55,
    classroom: 42,
    dormitory: 38,
    toilet: 25,
    schedule: 60,
  };
  const modsW2 = { ...modsL1, toilet: 70 };

  const day1 = stepSatisfaction({ ST1: 50, ST2: 50, ST3: 50, ST4: 50 }, modsL1, 0);
  const day2 = stepSatisfaction(day1.byArchetype, modsL1, 0);

  const day3 = stepSatisfaction(day2.byArchetype, modsW2, 0);
  assert.equal(day3.shortagePenalty, 0);
  approxEqual(day3.targets.ST1, 51.95, 0.01, 'W2 ST1 target');
  approxEqual(day3.targets.ST2, 53.05, 0.01, 'W2 ST2 target');
  approxEqual(day3.targets.ST3, 53.25, 0.01, 'W2 ST3 target');
  approxEqual(day3.targets.ST4, 55.55, 0.01, 'W2 ST4 target');
  approxEqual(day3.schoolTarget, 53.25, 0.01, 'W2 school target');
  approxEqual(day3.schoolSat, 45.76, 0.01, 'Day 3 closing sat');
});

test('GDD §6.3 5-day washout resistance: 35 -> target 90 reaches 69.61 (<70)', () => {
  let sat = 35;
  for (let i = 0; i < 5; i++) {
    sat = applyAsymmetricInertia(sat, 90);
  }
  approxEqual(sat, 69.61, 0.01, '5-day washout');
  assert.ok(sat < 70);

  const weighted = calcSchoolSatisfaction({ ST1: 50, ST2: 50, ST3: 50, ST4: 50 });
  approxEqual(weighted, 50, 0.001, 'weighted sum');
});

test('Supplementary formula checks: academics cap, canteen share, queue time, inspection expose', () => {
  const capped = calcAcademicsMultiplier({
    teacherMult: 1.45,
    classroomMult: 1.22,
    stateDeltas: [0.35, 0.18, 0.12, 0.1, 0.1, 0.06],
  });
  assert.equal(capped, 2.2);

  approxEqual(calcCanteenShare(-17), 230, 0.01, 'canteen share Day 1 mantou+vit');
  approxEqual(calcCanteenShare(-33), 80, 0.01, 'canteen share Day 7 mantou+vit');

  approxEqual(calcQueueTimeMinutes({ people: 60, gates: 1, alarmCount: 10 }), 5.8, 0.05, 'queue time');

  approxEqual(
    calcInspectionExposeRate({ baseRisk: 22, displayScore: 64, realScore: 20, schoolSat: 35, isFocus: true }),
    71.8,
    0.05,
    'inspection expose F1'
  );
  approxEqual(
    calcInspectionExposeRate({ baseRisk: 12, displayScore: 80, realScore: 60, schoolSat: 82, isFocus: false }),
    13.0,
    0.05,
    'inspection expose F2'
  );
});
