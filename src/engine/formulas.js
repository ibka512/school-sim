import balance from '../../config/balance.json' with { type: 'json' };

const MODULE_KEYS = ['curriculum', 'classroom', 'dormitory', 'toilet', 'schedule'];

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function calcShortagePenalty(moduleScores, cfg = balance.constants) {
  const minScore = Math.min(...MODULE_KEYS.map((key) => moduleScores[key]));
  return Math.min(cfg.shortageCap, cfg.shortageSlope * Math.max(0, cfg.shortageThreshold - minScore));
}

export function calcSchoolSatisfaction(byArchetype, archetypes = balance.archetypes) {
  return archetypes.reduce((sum, arch) => sum + arch.share * byArchetype[arch.id], 0);
}

export function calcTargetSatisfactions(
  moduleScores,
  extraModifier = 0,
  archetypes = balance.archetypes,
  shortageCfg = balance.constants
) {
  const shortagePenalty = calcShortagePenalty(moduleScores, shortageCfg);
  const byArchetype = {};

  for (const arch of archetypes) {
    const weighted = MODULE_KEYS.reduce(
      (sum, key) => sum + arch.weights[key] * moduleScores[key],
      0
    );
    byArchetype[arch.id] = clamp(weighted - shortagePenalty + extraModifier, 0, 100);
  }

  return {
    byArchetype,
    schoolTarget: calcSchoolSatisfaction(byArchetype, archetypes),
    shortagePenalty,
  };
}

export function applyAsymmetricInertia(
  prevSat,
  targetSat,
  inertiaCfg = balance.constants.asymmetricInertia
) {
  if (targetSat < prevSat) {
    return inertiaCfg.downOldWeight * prevSat + inertiaCfg.downTargetWeight * targetSat;
  }
  return inertiaCfg.upOldWeight * prevSat + inertiaCfg.upTargetWeight * targetSat;
}

export function stepSatisfaction(
  prevByArchetype,
  moduleScores,
  extraModifier = 0,
  config = balance
) {
  const { byArchetype: targets, schoolTarget, shortagePenalty } = calcTargetSatisfactions(
    moduleScores,
    extraModifier,
    config.archetypes,
    config.constants
  );

  const byArchetype = {};
  for (const arch of config.archetypes) {
    byArchetype[arch.id] = clamp(
      applyAsymmetricInertia(
        prevByArchetype[arch.id],
        targets[arch.id],
        config.constants.asymmetricInertia
      ),
      0,
      100
    );
  }

  return {
    byArchetype,
    schoolSat: calcSchoolSatisfaction(byArchetype, config.archetypes),
    targets,
    schoolTarget,
    shortagePenalty,
  };
}

export function getSatisfactionTier(schoolSat) {
  if (schoolSat < 20) return { id: 'TIER1', academicsMult: 0.7, consumeBonus: 0 };
  if (schoolSat < 40) return { id: 'TIER2', academicsMult: 0.85, consumeBonus: 0 };
  if (schoolSat < 70) return { id: 'TIER3', academicsMult: 1.0, consumeBonus: 0 };
  if (schoolSat < 85) return { id: 'TIER4', academicsMult: 1.08, consumeBonus: 50 };
  return { id: 'TIER5', academicsMult: 1.15, consumeBonus: 50 };
}

// GDD §6.3 pooled soft cap: prevents unbounded multiplicative stacking.
export function calcAcademicsMultiplier({
  teacherMult = 1,
  classroomMult = 1,
  stateDeltas = [],
  fatigue = 0,
  churn = 0,
  cap = balance.constants.academicsPoolCap,
} = {}) {
  const statePool = Math.max(0.2, 1 + stateDeltas.reduce((sum, d) => sum + d, 0));
  let mult = Math.min(cap, teacherMult * classroomMult * statePool);
  if (fatigue > 75) mult *= 0.75;
  if (churn >= balance.constants.churnTrigger) mult *= balance.constants.churnAcademicsMult;
  return mult;
}

export function applyAcademicsHighScoreScaling(
  rawDelta,
  currentAcademics,
  penalties = balance.constants.academicsHighScorePenalty
) {
  if (rawDelta <= 0) return rawDelta;
  if (currentAcademics >= 85) return rawDelta / penalties.band85to95;
  if (currentAcademics >= 75) return rawDelta / penalties.band75to85;
  return rawDelta;
}

export function calcExamScore(currentAcademics, recent15History = []) {
  if (!recent15History.length) return currentAcademics;
  const slice = recent15History.slice(-15);
  const avg = slice.reduce((sum, v) => sum + v, 0) / slice.length;
  return 0.5 * currentAcademics + 0.5 * avg;
}

// TODO(T4): Integrate custom 8-ingredient recipe diff, 3-day no-hot-dish decay, and vitamin 0.4x rule.
export function calcCanteenShare(appetite, cfg = balance.constants.canteen) {
  if (appetite >= 0) return cfg.baseNetShareCny;
  const factor = clamp(1 + appetite / cfg.dropAppetiteDivisor, cfg.dropClampMin, cfg.dropClampMax);
  return cfg.baseNetShareCny * factor;
}

// TODO(T5): Wire SEC1 gate anchor placement and dynamic student rush waves.
// Concurrency relief 0.83 matches GDD §4.7 worked example E: (60*4 + 10*18) * 0.83 ≈ 348.6s ≈ 5.8m.
export function calcQueueTimeMinutes({
  people = 60,
  gates = 1,
  alarmCount = 10,
  scanSec = 4,
  recheckSec = 18,
  concurrencyFactor = 0.83,
} = {}) {
  const safeGates = Math.max(1, gates);
  const rawSeconds = (people / safeGates) * scanSec + alarmCount * recheckSec;
  return (rawSeconds * concurrencyFactor) / 60;
}

// TODO(T7): Wire Day 10/40 simplified inspection stations and INS01/INS02 props.
export function calcInspectionExposeRate(
  { baseRisk = 0, displayScore = 0, realScore = 0, schoolSat = 50, isFocus = false } = {},
  cfg = balance.constants.inspection
) {
  const gap = Math.max(0, displayScore - realScore);
  const lowSatPenalty = cfg.lowSatSlope * Math.max(0, cfg.lowSatAnchor - schoolSat);
  const focusBonus = isFocus ? cfg.focusBonus : 0;
  const highSatRelief = schoolSat >= cfg.highSatAnchor ? cfg.highSatRelief : 0;
  const raw = baseRisk + cfg.gapSlope * gap + lowSatPenalty + focusBonus - highSatRelief;
  return clamp(raw, cfg.exposeClampMin, cfg.exposeClampMax);
}

// --- T2: 24h timetable rules, marginal decay, night-shift cost, Shift_bio ---
export const SUBJECT_IDS = ['math', 'chinese', 'english', 'pe', 'art', 'study', 'sleep', 'empty'];

export const CLASS_SUBJECT_SET = new Set(['math', 'chinese', 'english', 'pe', 'art', 'study']);

// GDD §4.2: 1-3 -> 1.00, 4 -> 0.70, 5 -> 0.30, 6+ -> 0.05
export function calcSubjectMarginalGain(count) {
  const safeCount = Math.max(0, Math.floor(count));
  if (safeCount === 0) return { totalEffective: 0, lastMultiplier: 0 };

  let total = 0;
  let last = 1;
  for (let i = 1; i <= safeCount; i++) {
    if (i <= 3) last = 1.0;
    else if (i === 4) last = 0.7;
    else if (i === 5) last = 0.3;
    else last = 0.05;
    total += last;
  }
  return { totalEffective: total, lastMultiplier: last };
}

function calcSleepCenterShiftHours(daySlots) {
  const sleepHours = [];
  for (let h = 0; h < 24; h++) {
    if (daySlots[h] === 'sleep') sleepHours.push(h);
  }
  if (sleepHours.length === 0) return 12;

  // Circular mean on 24h clock; standard sleep 22,23,0,1,2,3,4,5 has center at 2.0h.
  let sinSum = 0;
  let cosSum = 0;
  for (const h of sleepHours) {
    const angle = ((h + 0.5) / 24) * Math.PI * 2;
    sinSum += Math.sin(angle);
    cosSum += Math.cos(angle);
  }
  if (Math.abs(sinSum) < 1e-6 && Math.abs(cosSum) < 1e-6) return 0;

  let centerHour = (Math.atan2(sinSum, cosSum) / (Math.PI * 2)) * 24 - 0.5;
  if (centerHour < 0) centerHour += 24;

  // Standard center for [22,23,0,1,2,3,4,5] with +0.5 midpoint is 2.0h.
  let diff = Math.abs(centerHour - 2.0);
  if (diff > 12) diff = 24 - diff;
  return clamp(Math.round(diff * 10) / 10, 0, 12);
}

export function analyzeDayTimetable(daySlots) {
  const counts = {};
  for (const id of SUBJECT_IDS) counts[id] = 0;

  const slots = Array.isArray(daySlots) && daySlots.length === 24 ? daySlots : Array(24).fill('empty');
  let midnightClassCount = 0;
  let midnightMathCount = 0;
  let earlyMorningClassCount = 0;

  for (let h = 0; h < 24; h++) {
    const raw = slots[h];
    const sub = SUBJECT_IDS.includes(raw) ? raw : 'empty';
    counts[sub] += 1;
    if (CLASS_SUBJECT_SET.has(sub)) {
      if (h < 6) {
        midnightClassCount += 1;
        if (sub === 'math') midnightMathCount += 1;
      }
      if (h >= 5 && h <= 7) {
        earlyMorningClassCount += 1;
      }
    }
  }

  let totalClasses = 0;
  let maxSameSubjectCount = 0;
  let effectiveClassScore = 0;
  for (const sub of CLASS_SUBJECT_SET) {
    const c = counts[sub];
    totalClasses += c;
    if (c > maxSameSubjectCount) maxSameSubjectCount = c;
    effectiveClassScore += calcSubjectMarginalGain(c).totalEffective;
  }

  const sleepHours = counts.sleep;
  const shiftBioHours = calcSleepCenterShiftHours(slots);
  const diminishingLoss = Math.max(0, totalClasses - effectiveClassScore);

  return {
    counts,
    totalClasses,
    mathCount: counts.math,
    maxSameSubjectCount,
    hasSingleSubjectOverload: maxSameSubjectCount >= 8,
    midnightClassCount,
    midnightMathCount,
    earlyMorningClassCount,
    sleepHours,
    shiftBioHours,
    effectiveClassScore,
    diminishingLoss,
  };
}

// GDD §4.2 & §6.5 C: 00:00-06:00 classes trigger 1.8x night-shift pay (+80% extra) + ¥85 lighting at 6 classes.
export function calcNightShiftExtraCost(midnightClassCount, baseTeacherDailyCost = 850, scale = 1) {
  const count = Math.max(0, Math.floor(midnightClassCount));
  if (count <= 0) {
    return { teacherExtra: 0, lightingExtra: 0, totalExtra: 0 };
  }
  const ratio = Math.min(1, count / 6);
  const teacherExtra = Math.round(baseTeacherDailyCost * scale * 0.8 * ratio);
  const lightingExtra = Math.round(85 * scale * ratio);
  return {
    teacherExtra,
    lightingExtra,
    totalExtra: teacherExtra + lightingExtra,
  };
}
