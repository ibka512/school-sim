import test from 'node:test';
import assert from 'node:assert/strict';
import balance from '../config/balance.json' with { type: 'json' };
import { createInitialState } from '../src/engine/state.js';
import { applyAction, stepDay, runScenario } from '../src/engine/sim.js';

const BASELINE_ACTIONS = {
  3: [{ type: 'UPGRADE_MODULE', module: 'toilet', tierId: 'W2' }],
  5: [
    {
      type: 'APPLY_EVENT',
      id: 'EV05',
      cash: -3000,
      satisfaction: -3,
      supervisor: -1,
      durationDays: 1,
    },
  ],
  8: [{ type: 'UPGRADE_MODULE', module: 'dormitory', tierId: 'D2' }],
  20: [{ type: 'UPGRADE_MODULE', module: 'classroom', tierId: 'C2' }],
  25: [{ type: 'TOGGLE_MILD_REVENUE', enabled: true }],
};

test('GDD §5.6 Month 1 30-day baseline cashflow matches every day and total ledger', () => {
  const initial = createInitialState(42);
  const final = runScenario(initial, BASELINE_ACTIONS, 30);

  // Required key checkpoints
  assert.equal(final.history[13].endBalance, 8950, 'Day 14 balance');
  assert.equal(final.history[14].endBalance, 25850, 'Day 15 balance');
  assert.equal(final.history[18].schoolIncome, 1000, 'Day 19 income before sat>=70');
  assert.equal(final.history[19].schoolIncome, 1050, 'Day 20 income after sat>=70');
  assert.equal(final.history[19].endBalance, 10250, 'Day 20 balance');
  assert.equal(final.history[23].endBalance, 5450, 'Day 24 balance');
  assert.equal(final.history[28].endBalance, 450, 'Day 29 balance');
  assert.equal(final.history[29].endBalance, 25450, 'Day 30 balance');

  // Every single day matches config/balance.json month1Cashflow
  for (let i = 0; i < 30; i++) {
    const ref = balance.month1Cashflow[i];
    const row = final.history[i];
    assert.equal(row.day, ref.day);
    assert.equal(row.schoolIncome, ref.schoolIncome, `Day ${ref.day} schoolIncome`);
    assert.equal(row.grantIncome, ref.grantIncome, `Day ${ref.day} grantIncome`);
    assert.equal(row.bonusIncome, ref.bonusIncome, `Day ${ref.day} bonusIncome`);
    assert.equal(row.dailyExpense, ref.dailyExpense, `Day ${ref.day} dailyExpense`);
    assert.equal(row.capex, ref.capex, `Day ${ref.day} capex`);
    assert.equal(row.eventExpense, ref.eventExpense, `Day ${ref.day} eventExpense`);
    assert.equal(row.endBalance, ref.endBalance, `Day ${ref.day} endBalance`);
  }

  // Month 1 totals check
  const { startBalance, schoolIncome, grantIncome, bonusIncome, dailyExpense, capex, eventExpense } =
    final.totals;
  const totalIn = schoolIncome + grantIncome + bonusIncome;
  const totalOut = dailyExpense + capex + eventExpense;

  assert.equal(startBalance, 50000);
  assert.equal(schoolIncome, 31750);
  assert.equal(grantIncome, 36000);
  assert.equal(bonusIncome, 8000);
  assert.equal(totalIn, 75750);
  assert.equal(dailyExpense, 63300);
  assert.equal(capex, 34000);
  assert.equal(eventExpense, 3000);
  assert.equal(totalOut, 100300);
  assert.equal(startBalance + totalIn - totalOut, 25450);
  assert.equal(final.cash, 25450);
  assert.deepEqual(final.totals, {
    startBalance: balance.month1Summary.startBalance,
    schoolIncome: balance.month1Summary.schoolIncome,
    grantIncome: balance.month1Summary.grantIncome,
    bonusIncome: balance.month1Summary.bonusIncome,
    dailyExpense: balance.month1Summary.dailyExpense,
    capex: balance.month1Summary.capex,
    eventExpense: balance.month1Summary.eventExpense,
  });
});

test('applyAction and stepDay are pure and do not mutate input state', () => {
  const s0 = createInitialState(7);
  const snap = structuredClone(s0);

  const s1 = applyAction(s0, { type: 'ONE_TIME_EXPENSE', amount: 500 });
  const s2 = stepDay(s1);

  assert.deepEqual(s0, snap);
  assert.equal(s1.cash, 49500);
  assert.equal(s2.day, 1);
  assert.equal(s1.day, 0);
});
