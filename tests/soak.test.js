import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/engine/rng.js';
import { createInitialState } from '../src/engine/state.js';
import { applyAction, stepDay } from '../src/engine/sim.js';

const MODULE_TIERS = {
  curriculum: ['T1', 'T2', 'T3'],
  classroom: ['C1', 'C2', 'C3'],
  dormitory: ['D1', 'D2', 'D3'],
  toilet: ['W1', 'W2', 'W3'],
  schedule: ['S1', 'S2', 'S3', 'S4'],
};

const POLICY_OPTIONS = {
  subjectMix: ['SUB1', 'SUB2', 'SUB3'],
  density: ['DEN1', 'DEN2', 'DEN3'],
  dormCheck: ['CHK1', 'CHK2', 'CHK3'],
  toiletClean: ['CLN1', 'CLN2', 'CLN3'],
  weekend: ['WK1', 'WK2', 'WK3'],
  phone: ['P0', 'P1', 'P2', 'P3', 'P4'],
};

function runRandomSoak(seed, days = 180) {
  const rng = createRng(seed);
  let state = createInitialState(seed);
  const moduleKeys = Object.keys(MODULE_TIERS);
  const policyKeys = Object.keys(POLICY_OPTIONS);

  for (let day = 1; day <= days; day++) {
    const actionCount = rng.nextInt(0, 3);
    for (let i = 0; i < actionCount; i++) {
      const kind = rng.nextInt(0, 5);
      if (kind === 0) {
        const module = rng.pick(moduleKeys);
        const tierId = rng.pick(MODULE_TIERS[module]);
        state = applyAction(state, { type: 'UPGRADE_MODULE', module, tierId });
      } else if (kind === 1) {
        const key = rng.pick(policyKeys);
        const value = rng.pick(POLICY_OPTIONS[key]);
        state = applyAction(state, { type: 'SET_POLICY', key, value });
      } else if (kind === 2) {
        state = applyAction(state, { type: 'TOGGLE_MILD_REVENUE', enabled: rng.chance(0.5) });
      } else if (kind === 3) {
        state = applyAction(state, { type: 'ONE_TIME_EXPENSE', amount: rng.nextInt(100, 3000) });
      } else if (kind === 4) {
        state = applyAction(state, {
          type: 'ADJUST_CASH',
          amount: rng.nextInt(-2000, 2500),
          category: rng.chance(0.5) ? 'capex' : 'event',
        });
      } else {
        state = applyAction(state, {
          type: 'APPLY_EVENT',
          id: `SOAK_${day}_${i}`,
          cash: rng.nextInt(-3000, 3000),
          satisfaction: rng.nextInt(-10, 8),
          academics: rng.nextInt(-2, 2),
          supervisor: rng.nextInt(-5, 5),
          durationDays: rng.nextInt(1, 3),
        });
      }
    }

    state = stepDay(state);

    assert.ok(Number.isFinite(state.cash), `seed=${seed} day=${day} cash not finite: ${state.cash}`);
    assert.ok(
      Number.isFinite(state.satisfaction.school) &&
        state.satisfaction.school >= 0 &&
        state.satisfaction.school <= 100,
      `seed=${seed} day=${day} schoolSat out of range: ${state.satisfaction.school}`
    );

    for (const [archId, val] of Object.entries(state.satisfaction.byArchetype)) {
      assert.ok(
        Number.isFinite(val) && val >= 0 && val <= 100,
        `seed=${seed} day=${day} ${archId} sat out of range: ${val}`
      );
    }

    for (const [statKey, val] of Object.entries(state.stats)) {
      assert.ok(
        Number.isFinite(val) && val >= 0 && val <= 100,
        `seed=${seed} day=${day} stats.${statKey} out of range: ${val}`
      );
    }

    for (const [needKey, val] of Object.entries(state.hiddenNeeds)) {
      const maxVal = needKey === 'N06' ? 12 : 100;
      assert.ok(
        Number.isFinite(val) && val >= 0 && val <= maxVal,
        `seed=${seed} day=${day} hiddenNeeds.${needKey} out of range: ${val}`
      );
    }

    assert.ok(Number.isFinite(state.churn) && state.churn >= 0, `seed=${seed} day=${day} bad churn`);
  }

  return state;
}

test('180-day random soak across 5 seeds stays finite and bounded', () => {
  const seeds = [1, 7, 42, 2026, 99999];
  for (const seed of seeds) {
    const result = runRandomSoak(seed, 180);
    assert.equal(result.day, 180);
    assert.equal(result.history.length, 180);
  }
});

test('180-day random soak is deterministic for the same seed', () => {
  const a = runRandomSoak(42, 180);
  const b = runRandomSoak(42, 180);
  assert.equal(a.cash, b.cash);
  assert.equal(a.satisfaction.school, b.satisfaction.school);
  assert.equal(a.stats.academics, b.stats.academics);
});
