import { DEFAULT_CONFIG, getPolicy } from './state.js';
import {
  clamp,
  stepSatisfaction,
  getSatisfactionTier,
  calcAcademicsMultiplier,
  applyAcademicsHighScoreScaling,
  calcExamScore,
  SUBJECT_IDS,
  analyzeDayTimetable,
  calcNightShiftExtraCost,
} from './formulas.js';
import { evaluateT2Events } from './events.js';

const MODULE_PREFIX = {
  curriculum: 'T',
  classroom: 'C',
  dormitory: 'D',
  toilet: 'W',
  schedule: 'S',
};

const POLICY_KEYS = new Set([
  'subjectMix',
  'density',
  'dormCheck',
  'toiletClean',
  'weekend',
  'phone',
  'mildRevenue',
]);

function parseAcademicsEffect(raw) {
  if (typeof raw !== 'string' || raw === '0') return { mult: 1, delta: 0 };
  const multMatch = raw.match(/^x(\d+(?:\.\d+)?)/);
  if (multMatch) return { mult: Number(multMatch[1]), delta: 0 };
  const deltaMatch = raw.match(/^([+-]?\d+(?:\.\d+)?)\/天$/);
  if (deltaMatch) return { mult: 1, delta: Number(deltaMatch[1]) };
  // Weekly bonuses like "+1.5/周(周末计入)" are split across 2 weekend days.
  const weekMatch = raw.match(/^([+-]?\d+(?:\.\d+)?)\/周/);
  if (weekMatch) return { mult: 1, delta: Number(weekMatch[1]) / 2 };
  return { mult: 1, delta: 0 };
}

function getRequiredPolicy(id) {
  const item = getPolicy(id);
  if (!item) throw new Error(`Unknown policy/module id: ${id}`);
  return item;
}

export function applyAction(state, action, config = DEFAULT_CONFIG) {
  const next = structuredClone(state);
  const churnStep = config.balance.constants.churnPerEdit;

  switch (action.type) {
    case 'UPGRADE_MODULE': {
      const { module, tierId } = action;
      if (!(module in MODULE_PREFIX)) {
        throw new Error(`Unknown module: ${module}`);
      }
      const item = getRequiredPolicy(tierId);
      const cost = item.upgradeCostCny;
      // TODO(T3): Add missing-base-part 100% original-price rebuild surcharge.
      next.cash -= cost;
      next.pendingDay.capex += cost;
      next.modules[module] = tierId;
      return next;
    }

    case 'SET_POLICY': {
      const { key, value } = action;
      if (!POLICY_KEYS.has(key)) {
        throw new Error(`Unknown policy key: ${key}`);
      }
      if (key !== 'mildRevenue') getRequiredPolicy(value);
      if (next.policies[key] !== value) {
        next.policies[key] = value;
        next.churn += churnStep;
      }
      return next;
    }

    case 'TOGGLE_MILD_REVENUE': {
      const enabled = Boolean(action.enabled);
      if (next.policies.mildRevenue !== enabled) {
        next.policies.mildRevenue = enabled;
        next.churn += churnStep;
      }
      return next;
    }

    case 'ADJUST_CASH': {
      const amount = Number(action.amount) || 0;
      next.cash += amount;
      if (amount < 0) {
        if (action.category === 'capex') {
          next.pendingDay.capex += -amount;
        } else {
          next.pendingDay.eventExpense += -amount;
        }
      } else if (amount > 0) {
        next.pendingDay.cashDelta += amount;
      }
      return next;
    }

    case 'ONE_TIME_EXPENSE': {
      const cost = Math.abs(Number(action.amount) || 0);
      next.cash -= cost;
      next.pendingDay.eventExpense += cost;
      return next;
    }

    case 'APPLY_EVENT': {
      const cashDelta = Number(action.cash) || 0;
      next.cash += cashDelta;
      if (cashDelta < 0) {
        next.pendingDay.eventExpense += -cashDelta;
      } else if (cashDelta > 0) {
        next.pendingDay.cashDelta += cashDelta;
      }

      if (action.academics) {
        next.stats.academics = clamp(next.stats.academics + action.academics, 0, 100);
      }
      if (action.supervisor) {
        next.stats.supervisor = clamp(next.stats.supervisor + action.supervisor, 0, 100);
      }
      if (action.satisfaction) {
        next.activeEffects.push({
          id: action.id ?? 'EVENT',
          satisfaction: action.satisfaction,
          remainingDays: Math.max(1, action.durationDays ?? 1),
        });
      }
      if (action.majorIncident) {
        next.flags.majorIncident = true;
      }
      return next;
    }

    case 'SET_TIMETABLE_CELL': {
      const dayIdx = Number(action.day);
      const hour = Number(action.hour);
      const subject = action.subject;
      if (!Number.isInteger(dayIdx) || dayIdx < 0 || dayIdx > 6) {
        throw new Error(`Invalid timetable day index: ${action.day}`);
      }
      if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
        throw new Error(`Invalid timetable hour: ${action.hour}`);
      }
      if (!SUBJECT_IDS.includes(subject)) {
        throw new Error(`Unknown timetable subject: ${subject}`);
      }
      if (next.timetable[dayIdx][hour] !== subject) {
        next.timetable[dayIdx][hour] = subject;
        next.timetableEdited = true;
        if (action.addChurn) {
          next.churn += churnStep;
        }
      }
      return next;
    }

    case 'COPY_TIMETABLE_DAY': {
      const fromDay = Number(action.fromDay);
      if (!Number.isInteger(fromDay) || fromDay < 0 || fromDay > 6) {
        throw new Error(`Invalid source day index: ${action.fromDay}`);
      }
      const source = [...next.timetable[fromDay]];
      const targets = Array.isArray(action.targetDays)
        ? action.targetDays
        : [0, 1, 2, 3, 4, 5, 6];
      let changed = false;
      for (const t of targets) {
        const idx = Number(t);
        if (!Number.isInteger(idx) || idx < 0 || idx > 6 || idx === fromDay) continue;
        next.timetable[idx] = [...source];
        changed = true;
      }
      if (changed) {
        next.timetableEdited = true;
        if (action.addChurn !== false) {
          next.churn += churnStep;
        }
      }
      return next;
    }

    case 'CLEAR_TIMETABLE_DAY': {
      const dayIdx = Number(action.day);
      if (!Number.isInteger(dayIdx) || dayIdx < 0 || dayIdx > 6) {
        throw new Error(`Invalid timetable day index: ${action.day}`);
      }
      next.timetable[dayIdx] = Array(24).fill('empty');
      next.timetableEdited = true;
      if (action.addChurn !== false) {
        next.churn += churnStep;
      }
      return next;
    }

    case 'SET_ROUTINE': {
      const wakeHour = clamp(Math.round(Number(action.wakeHour ?? next.routine.wakeHour)), 4, 10);
      const lightsOutRaw = Number(action.lightsOutHour ?? next.routine.lightsOutHour);
      const lightsOutHour = ((Math.round(lightsOutRaw) % 24) + 24) % 24;
      const napHours = clamp(Math.round(Number(action.napHours ?? next.routine.napHours)), 0, 2);
      next.routine = { wakeHour, lightsOutHour, napHours };

      const targetDays =
        action.day === null || action.day === undefined
          ? [0, 1, 2, 3, 4, 5, 6]
          : [Number(action.day)];

      for (const d of targetDays) {
        if (!Number.isInteger(d) || d < 0 || d > 6) continue;
        const row = [...next.timetable[d]];
        for (let h = 0; h < 24; h++) {
          const isSleep =
            lightsOutHour > wakeHour
              ? h >= lightsOutHour || h < wakeHour
              : h >= lightsOutHour && h < wakeHour;
          if (isSleep) {
            row[h] = 'sleep';
          } else if (row[h] === 'sleep') {
            row[h] = 'empty';
          }
        }
        // Apply midday rest starting at 12:00.
        for (let i = 0; i < 2; i++) {
          const h = 12 + i;
          if (i < napHours) {
            row[h] = 'empty';
          }
        }
        next.timetable[d] = row;
      }
      next.timetableEdited = true;
      next.churn += churnStep;
      return next;
    }

    case 'SET_CANTEEN_NO_HOT_DISH': {
      const enabled = Boolean(action.enabled);
      if (next.canteenNoHotDish !== enabled) {
        next.canteenNoHotDish = enabled;
        next.churn += churnStep;
      }
      return next;
    }

    case 'DISMISS_PENDING_EVENT': {
      if (action.eventId) {
        const idx = next.pendingEvents.findIndex((e) => e.id === action.eventId);
        if (idx >= 0) next.pendingEvents.splice(idx, 1);
      } else {
        next.pendingEvents.shift();
      }
      return next;
    }

    default:
      throw new Error(`Unknown action type: ${action.type}`);
  }
}

// TODO(T6): Hook rival County No.1 High School comparison and RES02 half-bonus rule.
export function settleMonthlyExam(state) {
  const examScore = calcExamScore(state.stats.academics, state.academicsHistory);
  let bonusIncome = 0;
  if (!state.flags.majorIncident) {
    if (examScore >= 75) bonusIncome = 15000;
    else if (examScore >= 65) bonusIncome = 8000;
  }
  return { examScore, bonusIncome };
}

export function stepDay(state, options = {}) {
  const config = options.config ?? DEFAULT_CONFIG;
  const c = config.balance.constants;
  const next = structuredClone(state);

  next.day += 1;
  const day = next.day;
  const isWeekend = day % 7 === 6 || day % 7 === 0;
  const weekdayIdx = (day - 1) % 7;
  const todaySlots = next.timetable?.[weekdayIdx] ?? null;
  const ttStats = analyzeDayTimetable(todaySlots);

  const hw = {
    curriculum: getRequiredPolicy(next.modules.curriculum),
    classroom: getRequiredPolicy(next.modules.classroom),
    dormitory: getRequiredPolicy(next.modules.dormitory),
    toilet: getRequiredPolicy(next.modules.toilet),
    schedule: getRequiredPolicy(next.modules.schedule),
  };
  const pol = {
    subjectMix: getRequiredPolicy(next.policies.subjectMix),
    density: getRequiredPolicy(next.policies.density),
    dormCheck: getRequiredPolicy(next.policies.dormCheck),
    toiletClean: getRequiredPolicy(next.policies.toiletClean),
    weekend: getRequiredPolicy(next.policies.weekend),
    phone: getRequiredPolicy(next.policies.phone),
  };

  // Effective 5 module scores with active policy deltas.
  const moduleScores = {
    curriculum: clamp(hw.curriculum.moduleScore + pol.subjectMix.moduleScore + pol.density.moduleScore, 0, 100),
    classroom: clamp(hw.classroom.moduleScore, 0, 100),
    dormitory: clamp(hw.dormitory.moduleScore + pol.dormCheck.moduleScore, 0, 100),
    toilet: clamp(hw.toilet.moduleScore + pol.toiletClean.moduleScore, 0, 100),
    schedule: clamp(hw.schedule.moduleScore + (isWeekend ? pol.weekend.moduleScore : 0), 0, 100),
  };

  // WK satisfactionDirect applies on weekends only (matching Day 1–2 & Day 19/20 baseline).
  const activePolicies = [
    hw.curriculum,
    hw.classroom,
    hw.dormitory,
    hw.toilet,
    hw.schedule,
    pol.subjectMix,
    pol.density,
    pol.dormCheck,
    pol.toiletClean,
    pol.phone,
    ...(isWeekend ? [pol.weekend] : []),
  ];

  const policySatDirect = activePolicies.reduce(
    (sum, item) => sum + (item.effects.satisfactionDirect || 0),
    0
  );
  const eventSatDelta = next.activeEffects.reduce((sum, ef) => sum + (ef.satisfaction || 0), 0);
  const mildRevenuePenalty = next.policies.mildRevenue ? -3 : 0;
  const churnPenalty = next.churn >= c.churnTrigger ? c.churnSatPenalty : 0;
  const extraModifier = policySatDirect + eventSatDelta + mildRevenuePenalty + churnPenalty;

  const satResult = stepSatisfaction(
    next.satisfaction.byArchetype,
    moduleScores,
    extraModifier,
    config.balance
  );
  next.satisfaction = {
    school: satResult.schoolSat,
    byArchetype: satResult.byArchetype,
    lastTarget: satResult.schoolTarget,
    lastShortagePenalty: satResult.shortagePenalty,
  };

  const tier = getSatisfactionTier(satResult.schoolSat);

  // Core status bars (stress/fatigue, discipline, health) and hidden needs (N01–N07).
  const stressDelta = activePolicies.reduce((s, p) => s + (p.effects.stressDeltaDay || 0), 0);
  const discDelta = activePolicies.reduce((s, p) => s + (p.effects.disciplineDeltaDay || 0), 0);
  const healthDelta = activePolicies.reduce((s, p) => s + (p.effects.healthDeltaDay || 0), 0);

  next.stats.fatigue = clamp(
    next.stats.fatigue + stressDelta + (ttStats.midnightClassCount > 0 ? ttStats.midnightClassCount * 2 : 0),
    0,
    100
  );
  next.stats.teacherFatigue = clamp(
    (next.stats.teacherFatigue ?? 20) + (ttStats.hasSingleSubjectOverload ? 25 : -10),
    0,
    100
  );
  next.stats.discipline = clamp(next.stats.discipline + discDelta, 0, 100);
  next.stats.health = clamp(next.stats.health + healthDelta, 0, 100);

  // TODO(T3–T5): Wire canteen nutrition/irritation and SEC1 queue into N01–N07.
  next.hiddenNeeds.N01 = clamp(100 - moduleScores.toilet, 0, 100);
  next.hiddenNeeds.N04 = clamp(moduleScores.dormitory * 0.5 + moduleScores.toilet * 0.5 + 30, 0, 100);
  next.hiddenNeeds.N05 = clamp(next.hiddenNeeds.N05 + (pol.phone.id === 'P0' ? 20 : pol.phone.id === 'P4' ? -12 : 0), 0, 100);
  next.hiddenNeeds.N06 = clamp(ttStats.shiftBioHours, 0, 12);
  next.hiddenNeeds.N07 = clamp(next.hiddenNeeds.N07 + healthDelta, 0, 100);

  // Academics progression using pooled soft-cap multiplier and high-score difficulty scaling.
  const teacherEff = parseAcademicsEffect(hw.curriculum.effects.academicsMultOrDelta);
  const classroomEff = parseAcademicsEffect(hw.classroom.effects.academicsMultOrDelta);
  const statePolicies = [
    hw.dormitory,
    hw.toilet,
    hw.schedule,
    pol.density,
    pol.phone,
  ];
  const stateDeltas = [tier.academicsMult - 1];
  for (const p of statePolicies) {
    const eff = parseAcademicsEffect(p.effects.academicsMultOrDelta);
    stateDeltas.push(eff.mult - 1);
  }
  const addDeltas =
    parseAcademicsEffect(pol.subjectMix.effects.academicsMultOrDelta).delta +
    (isWeekend ? parseAcademicsEffect(pol.weekend.effects.academicsMultOrDelta).delta : 0);

  const mult = calcAcademicsMultiplier({
    teacherMult: teacherEff.mult,
    classroomMult: classroomEff.mult,
    stateDeltas,
    fatigue: next.stats.fatigue,
    churn: next.churn,
    cap: c.academicsPoolCap,
  });
  let effectiveMult = mult;
  // Apply timetable diminishing returns and Shift_bio penalty only when triggered (preserves T1 baseline).
  if (ttStats.shiftBioHours >= 4) {
    effectiveMult *= 0.55;
  }
  if (ttStats.diminishingLoss > 0 && ttStats.totalClasses > 0) {
    const ratio = clamp(ttStats.effectiveClassScore / ttStats.totalClasses, 0.2, 1);
    effectiveMult *= ratio;
  }
  const baseDelta = 0.5 * (effectiveMult - 0.55);
  const scaledDelta = applyAcademicsHighScoreScaling(baseDelta + addDeltas, next.stats.academics);
  next.stats.academics = clamp(next.stats.academics + scaledDelta, 0, 100);
  next.academicsHistory = [...next.academicsHistory.slice(-14), next.stats.academics];

  // Daily income & expense (scale 4 core modules by students / 100).
  const scale = next.students / 100;
  // TODO(T4): Replace fixed 400 with calcCanteenShare + (600 - recipeCost) diff.
  const schoolIncome =
    600 * scale +
    c.canteen.baseNetShareCny +
    tier.consumeBonus +
    (next.policies.mildRevenue ? 200 : 0);

  const nightCost = calcNightShiftExtraCost(
    ttStats.midnightClassCount,
    hw.curriculum.dailyCostCny,
    scale
  );

  const dailyExpense =
    (hw.curriculum.dailyCostCny +
      hw.classroom.dailyCostCny +
      hw.dormitory.dailyCostCny +
      hw.toilet.dailyCostCny) *
      scale +
    hw.schedule.dailyCostCny +
    pol.density.dailyCostCny +
    pol.dormCheck.dailyCostCny +
    pol.toiletClean.dailyCostCny +
    (isWeekend ? pol.weekend.dailyCostCny : 0) +
    nightCost.totalExtra;

  const grantIncome = day % c.grantCycleDays === 0 ? next.students * next.grantPerStudentPerDay * c.grantCycleDays : 0;

  // TODO(T7): Hook Day 10/40 simplified passive inspection here.
  const examHandler = options.onMonthlyExam ?? settleMonthlyExam;
  const bonusIncome = day % 30 === 0 ? examHandler(next, config).bonusIncome : 0;

  next.cash += schoolIncome + grantIncome + bonusIncome - dailyExpense;

  const { capex, eventExpense, cashDelta } = next.pendingDay;
  const net = schoolIncome + grantIncome + bonusIncome + cashDelta - dailyExpense - capex - eventExpense;

  next.totals.schoolIncome += schoolIncome;
  next.totals.grantIncome += grantIncome;
  next.totals.bonusIncome += bonusIncome;
  next.totals.dailyExpense += dailyExpense;
  next.totals.capex += capex;
  next.totals.eventExpense += eventExpense;

  next.history.push({
    day,
    schoolIncome,
    grantIncome,
    bonusIncome,
    dailyExpense,
    capex,
    eventExpense,
    net,
    endBalance: next.cash,
    schoolSatisfaction: next.satisfaction.school,
    academics: next.stats.academics,
  });

  next.pendingDay = { capex: 0, eventExpense: 0, cashDelta: 0 };

  // Decay active event durations and churn.
  next.activeEffects = next.activeEffects
    .map((ef) => ({ ...ef, remainingDays: ef.remainingDays - 1 }))
    .filter((ef) => ef.remainingDays > 0);
  next.churn = Math.max(0, next.churn - c.churnDecayPerDay);

  // Update 7-day rolling window and streaks for T2 event checks.
  if (next.eventTracker) {
    next.eventTracker.toiletL1Streak =
      next.modules.toilet === 'W1' ? (next.eventTracker.toiletL1Streak ?? 0) + 1 : 0;
    next.eventTracker.dormL1RunDays =
      next.modules.dormitory === 'D1' ? (next.eventTracker.dormL1RunDays ?? 0) + 1 : 0;
    const windowEntry = {
      day,
      mathCount: ttStats.mathCount,
      maxSameSubjectCount: ttStats.maxSameSubjectCount,
      midnightClassCount: ttStats.midnightClassCount,
      midnightMathCount: ttStats.midnightMathCount,
      earlyMorningClassCount: ttStats.earlyMorningClassCount,
      mildRevenue: next.policies.mildRevenue,
      noHotDish: Boolean(next.canteenNoHotDish),
    };
    next.eventTracker.window7 = [...(next.eventTracker.window7 ?? []).slice(-6), windowEntry];
  }

  // Evaluate and enqueue T2 events only when explicitly enabled (keeps T1 baseline exact).
  if (options.enableEvents) {
    const fired = evaluateT2Events(next);
    for (const ev of fired) {
      const cashDelta = Number(ev.effects.cash) || 0;
      next.cash += cashDelta;
      if (cashDelta < 0) {
        next.pendingDay.eventExpense += -cashDelta;
      } else if (cashDelta > 0) {
        next.pendingDay.cashDelta += cashDelta;
      }
      if (ev.effects.academics) {
        next.stats.academics = clamp(next.stats.academics + ev.effects.academics, 0, 100);
      }
      if (ev.effects.supervisor) {
        next.stats.supervisor = clamp(next.stats.supervisor + ev.effects.supervisor, 0, 100);
      }
      if (ev.effects.satisfaction) {
        next.activeEffects.push({
          id: ev.id,
          satisfaction: ev.effects.satisfaction,
          remainingDays: Math.max(1, ev.effects.durationDays ?? 1),
        });
      }
      next.pendingEvents.push(ev);
      next.triggeredEvents.push(ev);
    }
  }

  // Redline flags (pure simulation: never throws on failure conditions).
  next.flags.negativeCashDays = next.cash < 0 ? next.flags.negativeCashDays + 1 : 0;
  if (next.cash < c.bankruptcyThresholdCny || next.flags.negativeCashDays >= 3) {
    next.flags.bankrupt = true;
  }
  next.flags.lowSatDays =
    next.satisfaction.school < c.lowSatisfactionThreshold ? next.flags.lowSatDays + 1 : 0;
  if (next.flags.lowSatDays >= c.lowSatisfactionWarnDays) {
    next.flags.fired = true;
  }

  return next;
}

export function runScenario(initialState, actionsByDay, days, options = {}) {
  let state = initialState;
  for (let day = 1; day <= days; day++) {
    const actions = actionsByDay[day] ?? [];
    for (const action of actions) {
      state = applyAction(state, action, options.config);
    }
    state = stepDay(state, options);
  }
  return state;
}
