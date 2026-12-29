/**
 * Pure analytics engine for Training Buddy.
 * Computes ISO week aggregations, tonnage, working sets, muscle-group breakdowns,
 * and per-exercise progression. Exercise/workout comments are preserved for display
 * and intentionally excluded from all numerical calculations.
 */

export const MUSCLE_COLORS = {
  Chest: '#38bdf8',      // sky
  Back: '#818cf8',       // indigo
  Shoulders: '#f59e0b',  // amber
  Quads: '#34d399',      // emerald
  Hamstrings: '#f472b6', // pink
  Glutes: '#a78bfa',     // violet
  Adductors: '#fb923c',  // orange
  Abductors: '#c084fc',  // purple
  Biceps: '#fb7185',     // rose
  Triceps: '#2dd4bf',    // teal
  Calves: '#facc15',     // yellow
  Core: '#94a3b8',       // slate
  Other: '#64748b',
};

export function getMuscleColor(muscle) {
  return MUSCLE_COLORS[muscle] || '#64748b';
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function parseDateUTC(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

export function formatShortDate(dateStr) {
  const d = parseDateUTC(dateStr);
  return `${SHORT_MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function formatFullDate(dateStr) {
  const d = parseDateUTC(dateStr);
  return `${SHORT_MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

/**
 * Returns ISO week metadata (Monday-start) for a YYYY-MM-DD date string.
 */
export function getIsoWeekInfo(dateStr) {
  const date = parseDateUTC(dateStr);
  const dayNum = date.getUTCDay() || 7; // 1 = Mon .. 7 = Sun

  // Monday of this ISO week
  const monday = new Date(date.getTime());
  monday.setUTCDate(date.getUTCDate() - (dayNum - 1));

  // Thursday determines ISO year and week number
  const thursday = new Date(monday.getTime());
  thursday.setUTCDate(monday.getUTCDate() + 3);

  const isoYear = thursday.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const weekNo = Math.ceil(((thursday - yearStart) / 86400000 + 1) / 7);

  const key = `${isoYear}-W${String(weekNo).padStart(2, '0')}`;
  const mondayStr = monday.toISOString().slice(0, 10);
  const sunday = new Date(monday.getTime());
  sunday.setUTCDate(monday.getUTCDate() + 6);
  const sundayStr = sunday.toISOString().slice(0, 10);

  return {
    key,
    isoYear,
    weekNo,
    mondayStr,
    sundayStr,
    shortLabel: `${SHORT_MONTHS[monday.getUTCMonth()]} ${monday.getUTCDate()}`,
    rangeLabel: `${formatShortDate(mondayStr)} – ${formatShortDate(sundayStr)}`,
  };
}

/**
 * Generates an ordered, continuous list of ISO week infos from startMondayStr to endMondayStr.
 */
function buildContinuousWeeks(firstDateStr, lastDateStr) {
  const first = getIsoWeekInfo(firstDateStr);
  const last = getIsoWeekInfo(lastDateStr);
  const weeks = [];
  const cursor = parseDateUTC(first.mondayStr);
  const end = parseDateUTC(last.mondayStr);

  while (cursor <= end) {
    const info = getIsoWeekInfo(cursor.toISOString().slice(0, 10));
    weeks.push(info);
    cursor.setUTCDate(cursor.getUTCDate() + 7);
  }
  return weeks;
}

/**
 * Builds fast lookup tables for matching workout entries to the exercise catalog.
 */
export function buildExerciseIndex(catalog) {
  const byId = new Map();
  const byName = new Map();
  const list = catalog?.exercises || [];

  for (const ex of list) {
    byId.set(ex.id, ex);
    byName.set(ex.name.trim().toLowerCase(), ex);
    for (const alias of ex.aliases || []) {
      byName.set(alias.trim().toLowerCase(), ex);
    }
  }

  function resolve(entry) {
    if (entry.exerciseId && byId.has(entry.exerciseId)) {
      return byId.get(entry.exerciseId);
    }
    const key = String(entry.name || '').trim().toLowerCase();
    if (byName.has(key)) {
      return byName.get(key);
    }
    // Fallback for unmapped exercises so custom JSON never breaks the UI
    return {
      id: entry.exerciseId || key.replace(/[^a-z0-9]+/g, '-') || 'unknown',
      name: entry.name || entry.exerciseId || 'Unknown Exercise',
      primaryMuscles: ['Other'],
      secondaryMuscles: [],
      equipment: 'Other',
    };
  }

  return { byId, byName, resolve, muscleGroups: catalog?.muscleGroups || Object.keys(MUSCLE_COLORS) };
}

export function formatSetLabel(set) {
  const fmtPart = (p) => {
    const reps = Number(p?.reps) || 0;
    const partials = Number(p?.partials) || 0;
    const weight = Number(p?.weight) || 0;
    const repStr = partials > 0 ? `${reps}+${partials}` : `${reps}`;
    const weightStr = weight > 0 ? `${weight}` : 'BW';
    return `${repStr}×${weightStr}`;
  };
  let out = fmtPart(set);
  if (Array.isArray(set?.dropSets) && set.dropSets.length > 0) {
    out += ' + ' + set.dropSets.map(fmtPart).join(' + ');
  }
  return out;
}

export function calcSetTonnage(set) {
  // Full reps count toward tonnage; partial reps are tracked separately.
  let total = (Number(set?.reps) || 0) * (Number(set?.weight) || 0);
  if (Array.isArray(set?.dropSets)) {
    for (const d of set.dropSets) {
      total += (Number(d?.reps) || 0) * (Number(d?.weight) || 0);
    }
  }
  return total;
}

export function calcEpley1RM(reps, weight) {
  const r = Number(reps) || 0;
  const w = Number(weight) || 0;
  if (w <= 0 || r <= 0) return 0;
  if (r === 1) return w;
  return w * (1 + r / 30);
}

export function calcExerciseMetrics(entry) {
  const sets = Array.isArray(entry.sets) ? entry.sets : [];
  let tonnage = 0;
  let totalReps = 0;
  let totalPartials = 0;
  let topWeight = 0;
  let bestEst1RM = 0;
  let bestSet = null;

  for (const s of sets) {
    const reps = Number(s?.reps) || 0;
    const partials = Number(s?.partials) || 0;
    const weight = Number(s?.weight) || 0;
    tonnage += calcSetTonnage(s);
    totalReps += reps;
    totalPartials += partials;
    if (weight > topWeight) topWeight = weight;
    const est = calcEpley1RM(reps, weight);
    if (est > bestEst1RM) {
      bestEst1RM = est;
      bestSet = { reps, weight };
    }
    if (Array.isArray(s?.dropSets)) {
      for (const d of s.dropSets) {
        totalReps += Number(d?.reps) || 0;
        totalPartials += Number(d?.partials) || 0;
        const dw = Number(d?.weight) || 0;
        if (dw > topWeight) topWeight = dw;
      }
    }
  }

  return {
    setCount: sets.length, // Drop sets count as 1 working set
    totalReps,
    totalPartials,
    tonnage,
    topWeight,
    bestEst1RM,
    bestSet,
  };
}

/**
 * Computes weekly average bodyweights (ISO week Monday-start) from dated weigh-in entries.
 * Returns a Map<weekKey, { avg, count, min, max, entries }> plus sorted weeks for fallback lookup.
 */
export function computeWeeklyBodyweight(bodyweightData) {
  const entries = Array.isArray(bodyweightData?.entries) ? bodyweightData.entries : [];
  const byWeek = new Map();

  for (const e of entries) {
    const w = Number(e?.weight);
    if (!e?.date || !Number.isFinite(w) || w <= 0) continue;
    const wk = getIsoWeekInfo(e.date);
    if (!byWeek.has(wk.key)) {
      byWeek.set(wk.key, { key: wk.key, mondayStr: wk.mondayStr, weights: [] });
    }
    byWeek.get(wk.key).weights.push(w);
  }

  const weeklyMap = new Map();
  const sortedWeeks = [...byWeek.values()].sort((a, b) => a.mondayStr.localeCompare(b.mondayStr));
  for (const item of sortedWeeks) {
    const sum = item.weights.reduce((a, b) => a + b, 0);
    weeklyMap.set(item.key, {
      key: item.key,
      mondayStr: item.mondayStr,
      avg: sum / item.weights.length,
      count: item.weights.length,
      min: Math.min(...item.weights),
      max: Math.max(...item.weights),
    });
  }

  function getForWeek(weekKey, fallbackDateStr) {
    if (weeklyMap.has(weekKey)) {
      return { ...weeklyMap.get(weekKey), estimated: false };
    }
    if (sortedWeeks.length === 0) return null;
    // Fallback to nearest recorded week (prefer prior week if equidistant)
    const targetMs = parseDateUTC(fallbackDateStr).getTime();
    let best = null;
    let bestDiff = Infinity;
    for (const wk of sortedWeeks) {
      const diff = Math.abs(parseDateUTC(wk.mondayStr).getTime() - targetMs);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = wk;
      }
    }
    if (!best) return null;
    return { ...weeklyMap.get(best.key), estimated: true };
  }

  const latest = sortedWeeks.length > 0 ? weeklyMap.get(sortedWeeks[sortedWeeks.length - 1].key) : null;
  return { weeklyMap, getForWeek, latest, entryCount: entries.length };
}

/**
 * Computes normalized weekly aggregations, muscle-group breakdowns,
 * and per-exercise progress with corresponding day muscle volume & weekly bodyweight ratios.
 */
export function computeAnalytics(workoutsData, catalog, options = {}) {
  const { timeframeWeeks = 0, bodyweightData = null } = options;
  const bwIndex = computeWeeklyBodyweight(bodyweightData);
  const index = buildExerciseIndex(catalog);
  const rawWorkouts = Array.isArray(workoutsData?.workouts) ? workoutsData.workouts : [];
  const unit = workoutsData?.unit || 'kg';

  // Sort chronologically
  const sortedWorkouts = [...rawWorkouts].sort((a, b) => String(a.date).localeCompare(String(b.date)));

  if (sortedWorkouts.length === 0) {
    return {
      unit,
      weeks: [],
      allWeeks: [],
      muscleTotals: [],
      activeMuscleGroups: [],
      workouts: [],
      exercises: [],
      summary: {
        currentWeekTonnage: 0,
        prevWeekTonnage: 0,
        currentWeekSets: 0,
        prevWeekSets: 0,
        avgWeeklyTonnage: 0,
        avgWeeklySets: 0,
        totalSessions: 0,
        totalSets: 0,
        totalTonnage: 0,
        currentWeekSessions: 0,
      },
    };
  }

  const continuous = buildContinuousWeeks(
    sortedWorkouts[0].date,
    sortedWorkouts[sortedWorkouts.length - 1].date
  );

  const weekMap = new Map();
  for (const info of continuous) {
    weekMap.set(info.key, {
      ...info,
      sessions: 0,
      tonnage: 0,
      sets: 0,
      reps: 0,
      musclesTonnage: {},
      musclesSets: {},
      workouts: [],
    });
  }

  const seenMuscles = new Set();

  // Enrich workouts & populate weekly buckets
  const enrichedWorkouts = sortedWorkouts.map((w) => {
    const weekInfo = getIsoWeekInfo(w.date);
    const bucket = weekMap.get(weekInfo.key);
    let workoutTonnage = 0;
    let workoutSets = 0;
    let workoutReps = 0;
    let workoutPartials = 0;
    const dayMuscleTonnage = {};
    const dayMuscleSets = {};

    const enrichedExercises = (w.exercises || []).map((ex) => {
      const def = index.resolve(ex);
      const m = calcExerciseMetrics(ex);
      workoutTonnage += m.tonnage;
      workoutSets += m.setCount;
      workoutReps += m.totalReps;
      workoutPartials += m.totalPartials;

      // Attribute volume to primary muscle groups only
      const primaries = def.primaryMuscles?.length ? def.primaryMuscles : ['Other'];
      const primaryShare = 1 / primaries.length;

      for (const mg of primaries) {
        seenMuscles.add(mg);
        bucket.musclesTonnage[mg] = (bucket.musclesTonnage[mg] || 0) + m.tonnage * primaryShare;
        bucket.musclesSets[mg] = (bucket.musclesSets[mg] || 0) + m.setCount * primaryShare;
        dayMuscleTonnage[mg] = (dayMuscleTonnage[mg] || 0) + m.tonnage * primaryShare;
        dayMuscleSets[mg] = (dayMuscleSets[mg] || 0) + m.setCount * primaryShare;
      }

      return {
        ...ex,
        resolvedId: def.id,
        resolvedName: def.name,
        primaryMuscles: primaries,
        secondaryMuscles: def.secondaryMuscles || [],
        equipment: def.equipment || '',
        metrics: m,
      };
    });

    bucket.sessions += 1;
    bucket.tonnage += workoutTonnage;
    bucket.sets += workoutSets;
    bucket.reps += workoutReps;

    const enriched = {
      ...w,
      weekKey: weekInfo.key,
      weekShortLabel: weekInfo.shortLabel,
      tonnage: workoutTonnage,
      sets: workoutSets,
      reps: workoutReps,
      partials: workoutPartials,
      dayMuscleTonnage,
      dayMuscleSets,
      exercises: enrichedExercises,
    };
    bucket.workouts.push(enriched);
    return enriched;
  });

  const allWeeks = continuous.map((info) => weekMap.get(info.key));
  const weeks = timeframeWeeks > 0 ? allWeeks.slice(-timeframeWeeks) : allWeeks;

  // Compute 4-week rolling average on the visible weeks (using full history for accuracy)
  allWeeks.forEach((wk, idx) => {
    const start = Math.max(0, idx - 3);
    const slice = allWeeks.slice(start, idx + 1);
    wk.rollingTonnage = slice.reduce((acc, s) => acc + s.tonnage, 0) / slice.length;
    wk.rollingSets = slice.reduce((acc, s) => acc + s.sets, 0) / slice.length;
  });

  // Order muscle groups cleanly according to catalog order + any extras
  const catalogOrder = index.muscleGroups;
  const activeMuscleGroups = [
    ...catalogOrder.filter((m) => seenMuscles.has(m)),
    ...[...seenMuscles].filter((m) => !catalogOrder.includes(m)),
  ];

  // Aggregate muscle group totals across the selected timeframe
  const muscleTotalsMap = new Map();
  for (const mg of activeMuscleGroups) {
    muscleTotalsMap.set(mg, { muscle: mg, tonnage: 0, sets: 0, color: getMuscleColor(mg) });
  }
  for (const wk of weeks) {
    for (const mg of activeMuscleGroups) {
      const entry = muscleTotalsMap.get(mg);
      entry.tonnage += wk.musclesTonnage[mg] || 0;
      entry.sets += wk.musclesSets[mg] || 0;
    }
  }
  const muscleTotals = [...muscleTotalsMap.values()].filter((m) => m.sets > 0 || m.tonnage > 0);

  // Build per-exercise history across ALL workouts, including same-day primary muscle volume
  // and weekly average bodyweight / relative strength ratios.
  const exerciseHistoryMap = new Map();
  for (const w of enrichedWorkouts) {
    const bw = bwIndex.getForWeek(w.weekKey, w.date);
    const weeklyAvgWeight = bw ? bw.avg : null;

    for (const ex of w.exercises) {
      if (!exerciseHistoryMap.has(ex.resolvedId)) {
        exerciseHistoryMap.set(ex.resolvedId, {
          id: ex.resolvedId,
          name: ex.resolvedName,
          primaryMuscles: ex.primaryMuscles,
          secondaryMuscles: ex.secondaryMuscles,
          equipment: ex.equipment,
          sessions: [],
        });
      }

      const primaryMuscle = ex.primaryMuscles[0] || 'Other';
      const muscleDayTonnage = w.dayMuscleTonnage[primaryMuscle] || ex.metrics.tonnage;
      const muscleDaySets = w.dayMuscleSets[primaryMuscle] || ex.metrics.setCount;
      const est1RM = ex.metrics.bestEst1RM;
      const topWeight = ex.metrics.topWeight;

      exerciseHistoryMap.get(ex.resolvedId).sessions.push({
        workoutId: w.id,
        date: w.date,
        weekKey: w.weekKey,
        weekShortLabel: w.weekShortLabel,
        workoutTitle: w.title || '',
        gym: w.gym || '',
        comment: ex.comment || '',
        sets: ex.sets || [],
        tonnage: ex.metrics.tonnage,
        setCount: ex.metrics.setCount,
        totalReps: ex.metrics.totalReps,
        totalPartials: ex.metrics.totalPartials,
        topWeight,
        est1RM,
        bestSet: ex.metrics.bestSet,
        primaryMuscle,
        muscleDayTonnage,
        muscleDaySets,
        weeklyAvgWeight,
        weeklyWeightEstimated: bw ? bw.estimated : false,
        strengthToWeightRatio: weeklyAvgWeight && est1RM > 0 ? est1RM / weeklyAvgWeight : null,
        topWeightToWeightRatio: weeklyAvgWeight && topWeight > 0 ? topWeight / weeklyAvgWeight : null,
        volumeToWeightRatio: weeklyAvgWeight && ex.metrics.tonnage > 0 ? ex.metrics.tonnage / weeklyAvgWeight : null,
      });
    }
  }

  const exercises = [...exerciseHistoryMap.values()].sort(
    (a, b) => b.sessions.length - a.sessions.length || a.name.localeCompare(b.name)
  );

  // Summary KPIs
  const latestWeek = weeks[weeks.length - 1] || { tonnage: 0, sets: 0, sessions: 0 };
  const prevWeek = weeks.length >= 2 ? weeks[weeks.length - 2] : null;
  const recent4 = allWeeks.slice(-4);
  const avgWeeklyTonnage = recent4.reduce((a, w) => a + w.tonnage, 0) / Math.max(1, recent4.length);
  const avgWeeklySets = recent4.reduce((a, w) => a + w.sets, 0) / Math.max(1, recent4.length);
  const totalSessions = weeks.reduce((a, w) => a + w.sessions, 0);
  const totalSets = weeks.reduce((a, w) => a + w.sets, 0);
  const totalTonnage = weeks.reduce((a, w) => a + w.tonnage, 0);

  return {
    unit,
    weeks,
    allWeeks,
    muscleTotals,
    activeMuscleGroups,
    workouts: enrichedWorkouts,
    exercises,
    bodyweight: {
      latest: bwIndex.latest,
      entryCount: bwIndex.entryCount,
      sampleData: Boolean(bodyweightData?.sampleData),
      source: bodyweightData?.source || 'none',
    },
    summary: {
      latestWeekLabel: latestWeek.shortLabel || '',
      currentWeekTonnage: latestWeek.tonnage,
      prevWeekTonnage: prevWeek ? prevWeek.tonnage : null,
      currentWeekSets: latestWeek.sets,
      prevWeekSets: prevWeek ? prevWeek.sets : null,
      currentWeekSessions: latestWeek.sessions,
      avgWeeklyTonnage,
      avgWeeklySets,
      totalSessions,
      totalSets,
      totalTonnage,
    },
  };
}

export function formatNumber(val, decimals = 0) {
  if (!Number.isFinite(val)) return '0';
  return val.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatCompactVolume(val, metric, unit = 'kg') {
  if (metric === 'sets') {
    const rounded = Math.round(val * 10) / 10;
    return `${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)}`;
  }
  if (val >= 1000) {
    return `${(val / 1000).toFixed(val >= 10000 ? 1 : 2).replace(/\.0$/, '')}k`;
  }
  return `${Math.round(val)}`;
}

export function formatMetricValue(val, metric, unit = 'kg') {
  if (metric === 'sets') {
    const rounded = Math.round(val * 10) / 10;
    return `${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)} sets`;
  }
  return `${formatNumber(Math.round(val))} ${unit}`;
}
