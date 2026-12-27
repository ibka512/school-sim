import balance from '../../config/balance.json' with { type: 'json' };
import policies from '../../config/policies.json' with { type: 'json' };

export const DEFAULT_CONFIG = { balance, policies };

function buildPolicyIndex(policiesConfig) {
  const index = new Map();
  for (const group of Object.values(policiesConfig.modules)) {
    for (const item of group) {
      index.set(item.id, item);
    }
  }
  return index;
}

const POLICY_BY_ID = buildPolicyIndex(policies);

export function getPolicy(id) {
  return POLICY_BY_ID.get(id) ?? null;
}

export function createDefaultWeekTimetable() {
  const weekday = [
    'sleep', 'sleep', 'sleep', 'sleep', 'sleep', 'sleep',
    'empty', 'chinese', 'math', 'english', 'chinese', 'pe',
    'empty', 'empty', 'math', 'english', 'art', 'empty',
    'math', 'chinese', 'study', 'study', 'sleep', 'sleep',
  ];
  const weekend = [
    'sleep', 'sleep', 'sleep', 'sleep', 'sleep', 'sleep',
    'empty', 'empty', 'empty', 'study', 'study', 'empty',
    'empty', 'empty', 'pe', 'empty', 'empty', 'empty',
    'empty', 'study', 'study', 'empty', 'sleep', 'sleep',
  ];
  return [
    [...weekday],
    [...weekday],
    [...weekday],
    [...weekday],
    [...weekday],
    [...weekend],
    [...weekend],
  ];
}

export function createInitialState(seed = 1, config = DEFAULT_CONFIG) {
  const c = config.balance.constants;
  const initialCash = c.initialBalanceCny;
  const initialAcademics = 62;

  return {
    seed: seed >>> 0,
    day: 0,
    students: c.initialStudents,
    classes: 2,
    starLevel: 1,
    grantPerStudentPerDay: 12,
    cash: initialCash,
    modules: {
      curriculum: 'T1',
      classroom: 'C1',
      dormitory: 'D1',
      toilet: 'W1',
      schedule: 'S2',
    },
    policies: {
      subjectMix: 'SUB2',
      density: 'DEN2',
      dormCheck: 'CHK2',
      toiletClean: 'CLN1',
      weekend: 'WK1',
      phone: 'P2',
      mildRevenue: false,
    },
    satisfaction: {
      school: 50,
      byArchetype: { ST1: 50, ST2: 50, ST3: 50, ST4: 50 },
      lastTarget: 50,
      lastShortagePenalty: 0,
    },
    stats: {
      fatigue: 20,
      teacherFatigue: 20,
      academics: initialAcademics,
      discipline: 70,
      health: 80,
      supervisor: 60,
    },
    academicsHistory: [initialAcademics],
    churn: 0,
    timetable: createDefaultWeekTimetable(),
    timetableEdited: false,
    routine: {
      wakeHour: 6,
      lightsOutHour: 22,
      napHours: 1,
    },
    canteenNoHotDish: false,
    eventTracker: {
      window7: [],
      toiletL1Streak: 0,
      dormL1RunDays: 0,
      cooldowns: {},
      onceFired: {},
      historyIds: [],
    },
    pendingEvents: [],
    triggeredEvents: [],
    // Baseline values from config/balance.json hiddenNeeds (N01–N07).
    hiddenNeeds: {
      N01: 15,
      N02: 100,
      N03: 60,
      N04: 70,
      N05: 60,
      N06: 0,
      N07: 80,
    },
    activeEffects: [],
    pendingDay: {
      capex: 0,
      eventExpense: 0,
      cashDelta: 0,
    },
    totals: {
      startBalance: initialCash,
      schoolIncome: 0,
      grantIncome: 0,
      bonusIncome: 0,
      dailyExpense: 0,
      capex: 0,
      eventExpense: 0,
    },
    history: [],
    flags: {
      majorIncident: false,
      lowSatDays: 0,
      negativeCashDays: 0,
      bankrupt: false,
      fired: false,
    },
  };
}
