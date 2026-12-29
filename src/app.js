import {
  computeAnalytics,
  formatCompactVolume,
  formatFullDate,
  formatMetricValue,
  formatNumber,
  formatSetLabel,
  getMuscleColor,
} from './analytics.js';
import {
  escapeHtml,
  renderExerciseProgressChart,
  renderMuscleDistributionChart,
  renderMuscleGroupOverTimeChart,
  renderWeeklyVolumeChart,
} from './charts.js';

const LOCAL_WORKOUTS_KEY = 'training-buddy:workouts-override';
const LOCAL_BW_KEY = 'training-buddy:bodyweight-override';
const THEME_KEY = 'training-buddy:theme';

const state = {
  tab: 'exercises', // exercises (main) | overview (total tonnage) | muscles | log
  metric: 'tonnage', // tonnage | sets
  timeframeWeeks: 12, // 4 | 8 | 12 | 0 (all)
  muscleChartMode: 'stacked', // stacked | lines
  selectedMuscles: null, // null => all active muscles
  selectedExerciseId: null,
  exerciseRatioMode: 'est1rm', // est1rm | topWeight | volume
  exShowExercise: true,
  exShowMuscleDay: true,
  exShowRatio: true,
  exShowWeight: true,
  exerciseSearch: '',
  logSearch: '',
  showDataTools: false,
  catalog: null,
  repoWorkouts: null,
  workoutsData: null,
  repoBodyweight: null,
  bodyweightData: null,
  usingOverride: false,
  usingBwOverride: false,
  deferredInstallPrompt: null,
};

function initTheme() {
  const saved = localStorage.getItem(THEME_KEY) || 'dark';
  document.documentElement.setAttribute('data-theme', saved);
  updateThemeButton(saved);
}

function updateThemeButton(theme) {
  const btn = document.getElementById('theme-toggle');
  if (btn) btn.textContent = theme === 'dark' ? '☀️ Light' : '🌙 Dark';
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem(THEME_KEY, next);
  updateThemeButton(next);
}

async function loadData() {
  const [catalogRes, workoutsRes, bwRes] = await Promise.all([
    fetch('./data/exercises.json', { cache: 'no-cache' }),
    fetch('./data/workouts.json', { cache: 'no-cache' }),
    fetch('./data/bodyweight.json', { cache: 'no-cache' }).catch(() => null),
  ]);

  if (!catalogRes.ok || !workoutsRes.ok) {
    throw new Error('Could not load data files from ./data/');
  }

  state.catalog = await catalogRes.json();
  state.repoWorkouts = await workoutsRes.json();
  state.repoBodyweight = bwRes && bwRes.ok ? await bwRes.json() : { unit: 'kg', entries: [] };

  const savedOverride = localStorage.getItem(LOCAL_WORKOUTS_KEY);
  if (savedOverride) {
    try {
      const parsed = JSON.parse(savedOverride);
      if (parsed && Array.isArray(parsed.workouts)) {
        state.workoutsData = parsed;
        state.usingOverride = true;
      }
    } catch {
      localStorage.removeItem(LOCAL_WORKOUTS_KEY);
    }
  }
  if (!state.usingOverride) {
    state.workoutsData = state.repoWorkouts;
  }

  const savedBw = localStorage.getItem(LOCAL_BW_KEY);
  if (savedBw) {
    try {
      const parsedBw = JSON.parse(savedBw);
      if (parsedBw && Array.isArray(parsedBw.entries)) {
        state.bodyweightData = parsedBw;
        state.usingBwOverride = true;
      }
    } catch {
      localStorage.removeItem(LOCAL_BW_KEY);
    }
  }
  if (!state.usingBwOverride) {
    state.bodyweightData = state.repoBodyweight;
  }
}

function getAnalytics() {
  return computeAnalytics(state.workoutsData, state.catalog, {
    timeframeWeeks: state.timeframeWeeks,
    bodyweightData: state.bodyweightData,
  });
}

function setTab(tab) {
  state.tab = tab;
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  render();
}

function renderBanner() {
  const banners = [];
  if (state.usingOverride || state.usingBwOverride) {
    banners.push(`
      <div class="banner override">
        <span>Previewing <strong>local browser data</strong>. Push changes to <code>data/</code> in git to sync across devices.</span>
        <button class="icon-btn" id="reset-override-btn">Reset to repo data</button>
      </div>
    `);
  }
  if (state.tab === 'exercises' && state.bodyweightData?.sampleData && !state.usingBwOverride) {
    banners.push(`
      <div class="banner">
        <span>Bodyweight &amp; Strength/BW ratio currently use <strong>sample weights</strong> in <code>data/bodyweight.json</code>. Connect Withings API or import your Withings <code>weight.csv</code> in <strong>Log → Import / Export</strong>.</span>
      </div>
    `);
  }
  return banners.join('');
}

function renderGlobalControls() {
  const tfOptions = [
    { val: 4, label: '4W' },
    { val: 8, label: '8W' },
    { val: 12, label: '12W' },
    { val: 0, label: 'All' },
  ];

  return `
    <div class="controls-bar">
      <div class="control-group">
        <div class="segmented" role="group" aria-label="Volume metric">
          <button class="seg-btn ${state.metric === 'tonnage' ? 'active' : ''}" data-metric="tonnage">Tonnage (${escapeHtml(state.workoutsData?.unit || 'kg')})</button>
          <button class="seg-btn ${state.metric === 'sets' ? 'active' : ''}" data-metric="sets">Working Sets</button>
        </div>
      </div>
      <div class="control-group">
        <div class="segmented" role="group" aria-label="Timeframe">
          ${tfOptions
            .map(
              (o) =>
                `<button class="seg-btn ${state.timeframeWeeks === o.val ? 'active' : ''}" data-tf="${o.val}">${o.label}</button>`
            )
            .join('')}
        </div>
      </div>
    </div>
  `;
}

function renderDelta(current, prev) {
  if (prev === null || prev === undefined || prev === 0) return 'vs prior week';
  const pct = ((current - prev) / prev) * 100;
  const sign = pct >= 0 ? '+' : '';
  const cls = pct >= 0 ? 'delta-up' : 'delta-down';
  return `<span class="${cls}">${sign}${pct.toFixed(1)}%</span> vs prior week`;
}

function renderOverview(analytics) {
  const { summary, weeks, muscleTotals, unit } = analytics;
  const isSets = state.metric === 'sets';

  const curVal = isSets ? summary.currentWeekSets : summary.currentWeekTonnage;
  const prevVal = isSets ? summary.prevWeekSets : summary.prevWeekTonnage;
  const avgVal = isSets ? summary.avgWeeklySets : summary.avgWeeklyTonnage;
  const totalVal = isSets ? summary.totalSets : summary.totalTonnage;

  return `
    ${renderGlobalControls()}
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Latest Week (${escapeHtml(summary.latestWeekLabel || '—')})</div>
        <div class="kpi-value">${escapeHtml(formatMetricValue(curVal, state.metric, unit))}</div>
        <div class="kpi-sub">${renderDelta(curVal, prevVal)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">4-Week Average</div>
        <div class="kpi-value">${escapeHtml(formatMetricValue(avgVal, state.metric, unit))}</div>
        <div class="kpi-sub">Per week (rolling)</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Sessions Logged</div>
        <div class="kpi-value">${summary.totalSessions}</div>
        <div class="kpi-sub">${summary.currentWeekSessions} in latest week</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Period Total</div>
        <div class="kpi-value">${escapeHtml(formatMetricValue(totalVal, state.metric, unit))}</div>
        <div class="kpi-sub">${weeks.length} week${weeks.length === 1 ? '' : 's'} shown</div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Weekly Volume</h2>
            <p class="card-subtitle">Total ${isSets ? 'working sets' : `tonnage (${unit})`} per ISO week with 4-week rolling average</p>
          </div>
          <div class="legend-inline">
            <span class="legend-item"><span class="swatch" style="background:#38bdf8"></span>Weekly</span>
            <span class="legend-item"><span class="swatch" style="background:#f59e0b"></span>4-wk avg</span>
          </div>
        </div>
        <div id="weekly-volume-chart" class="chart-container"></div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Muscle Group Split</h2>
            <p class="card-subtitle">Share of total ${isSets ? 'working sets' : `tonnage (${unit})`}</p>
          </div>
        </div>
        <div id="muscle-dist-chart" class="chart-container"></div>
      </div>
    </div>
  `;
}

function renderMusclesView(analytics) {
  const { weeks, activeMuscleGroups, unit } = analytics;
  if (!state.selectedMuscles) {
    state.selectedMuscles = [...activeMuscleGroups];
  } else {
    state.selectedMuscles = state.selectedMuscles.filter((m) => activeMuscleGroups.includes(m));
    if (state.selectedMuscles.length === 0 && activeMuscleGroups.length > 0) {
      state.selectedMuscles = [...activeMuscleGroups];
    }
  }

  const getVal = (w, mg) => (state.metric === 'sets' ? w.musclesSets[mg] || 0 : w.musclesTonnage[mg] || 0);

  // Max cell value for subtle heatmap shading
  let maxCell = 1;
  for (const mg of activeMuscleGroups) {
    for (const w of weeks) {
      const v = getVal(w, mg);
      if (v > maxCell) maxCell = v;
    }
  }

  return `
    ${renderGlobalControls()}
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Volume by Muscle Group Over Time</h2>
          <p class="card-subtitle">
            ${state.metric === 'sets' ? 'Working sets' : `Tonnage (${unit})`} per week
          </p>
        </div>
        <div class="segmented" role="group" aria-label="Chart mode">
          <button class="seg-btn ${state.muscleChartMode === 'stacked' ? 'active' : ''}" data-mg-mode="stacked">Stacked Bars</button>
          <button class="seg-btn ${state.muscleChartMode === 'lines' ? 'active' : ''}" data-mg-mode="lines">Trend Lines</button>
        </div>
      </div>

      <div class="pill-bar">
        ${activeMuscleGroups
          .map((mg) => {
            const active = state.selectedMuscles.includes(mg);
            const color = getMuscleColor(mg);
            return `
              <button class="muscle-pill ${active ? 'active' : ''}" data-toggle-mg="${escapeHtml(mg)}" style="--pill-color:${color}">
                <span class="swatch" style="background:${color}"></span>
                ${escapeHtml(mg)}
              </button>
            `;
          })
          .join('')}
        <button class="muscle-pill util" id="mg-select-all">All</button>
        <button class="muscle-pill util" id="mg-top-4">Top 4</button>
      </div>

      <div id="muscle-overtime-chart" class="chart-container"></div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Weekly Muscle Group Matrix</h2>
          <p class="card-subtitle">${state.metric === 'sets' ? 'Sets' : `Tonnage (${unit})`} per muscle group by week</p>
        </div>
      </div>
      <div class="table-wrap">
        <table class="matrix-table">
          <thead>
            <tr>
              <th>Muscle Group</th>
              ${weeks.map((w) => `<th>${escapeHtml(w.shortLabel)}</th>`).join('')}
              <th>Avg / wk</th>
            </tr>
          </thead>
          <tbody>
            ${activeMuscleGroups
              .map((mg) => {
                const color = getMuscleColor(mg);
                const vals = weeks.map((w) => getVal(w, mg));
                const avg = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
                return `
                  <tr>
                    <td>
                      <span class="tt-swatch-label">
                        <span class="swatch" style="background:${color}"></span>
                        ${escapeHtml(mg)}
                      </span>
                    </td>
                    ${vals
                      .map((v) => {
                        const intensity = v > 0 ? 0.08 + (v / maxCell) * 0.28 : 0;
                        const bg = v > 0 ? `background: color-mix(in srgb, ${color} ${Math.round(intensity * 100)}%, transparent)` : '';
                        return `<td style="${bg}">${v > 0 ? escapeHtml(formatCompactVolume(v, state.metric, unit)) : '—'}</td>`;
                      })
                      .join('')}
                    <td><strong>${avg > 0 ? escapeHtml(formatCompactVolume(avg, state.metric, unit)) : '—'}</strong></td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderExercisesView(analytics) {
  const { exercises, unit } = analytics;
  const query = state.exerciseSearch.trim().toLowerCase();
  const filtered = query
    ? exercises.filter(
        (ex) =>
          ex.name.toLowerCase().includes(query) ||
          ex.primaryMuscles.some((m) => m.toLowerCase().includes(query))
      )
    : exercises;

  if (!state.selectedExerciseId || !exercises.some((e) => e.id === state.selectedExerciseId)) {
    state.selectedExerciseId = exercises[0]?.id || null;
  }

  const current = exercises.find((e) => e.id === state.selectedExerciseId);

  let detailHtml = `<div class="card"><div class="empty-state">No exercises logged yet.</div></div>`;
  if (current) {
    const primaryMuscle = current.primaryMuscles[0] || 'Other';
    const muscleColor = getMuscleColor(primaryMuscle);
    const best1RM = Math.max(...current.sessions.map((s) => s.est1RM), 0);
    const topWeight = Math.max(...current.sessions.map((s) => s.topWeight), 0);
    const latest = current.sessions[current.sessions.length - 1];
    const getRatio = (s) => {
      if (state.exerciseRatioMode === 'topWeight') return s.topWeightToWeightRatio;
      if (state.exerciseRatioMode === 'volume') return s.volumeToWeightRatio;
      return s.strengthToWeightRatio;
    };
    const ratioValues = current.sessions.map(getRatio).filter((v) => v !== null && v > 0);
    const latestRatio = getRatio(latest);
    const bestRatio = ratioValues.length > 0 ? Math.max(...ratioValues) : null;
    const daySharePct =
      latest.muscleDayTonnage > 0
        ? Math.round((latest.tonnage / latest.muscleDayTonnage) * 100)
        : 100;
    const ratioFmt = (v) =>
      v === null || v === undefined
        ? '—'
        : `${state.exerciseRatioMode === 'volume' ? v.toFixed(1) : v.toFixed(2)}× BW`;

    detailHtml = `
      <div>
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">${escapeHtml(current.name)}</h2>
              <p class="card-subtitle">
                ${escapeHtml(current.primaryMuscles.join(', '))}
                ${current.equipment ? ` · ${escapeHtml(current.equipment)}` : ''}
                · ${current.sessions.length} session${current.sessions.length === 1 ? '' : 's'}
              </p>
            </div>
            <div class="segmented" role="group" aria-label="Relative strength ratio metric">
              <button class="seg-btn ${state.exerciseRatioMode === 'est1rm' ? 'active' : ''}" data-ratio-mode="est1rm">1RM / BW</button>
              <button class="seg-btn ${state.exerciseRatioMode === 'topWeight' ? 'active' : ''}" data-ratio-mode="topWeight">Top Wt / BW</button>
              <button class="seg-btn ${state.exerciseRatioMode === 'volume' ? 'active' : ''}" data-ratio-mode="volume">Vol / BW</button>
            </div>
          </div>

          <div class="pill-bar">
            <button class="muscle-pill ${state.exShowExercise ? 'active' : ''}" data-ex-series="exShowExercise" style="--pill-color:#38bdf8">
              <span class="swatch" style="background:#38bdf8"></span>Exercise Volume
            </button>
            <button class="muscle-pill ${state.exShowMuscleDay ? 'active' : ''}" data-ex-series="exShowMuscleDay" style="--pill-color:${muscleColor}">
              <span class="swatch" style="background:${muscleColor}"></span>${escapeHtml(primaryMuscle)} Day Total
            </button>
            <button class="muscle-pill ${state.exShowRatio ? 'active' : ''}" data-ex-series="exShowRatio" style="--pill-color:#34d399">
              <span class="swatch" style="background:#34d399"></span>Strength / BW Ratio
            </button>
            <button class="muscle-pill ${state.exShowWeight ? 'active' : ''}" data-ex-series="exShowWeight" style="--pill-color:#f59e0b">
              <span class="swatch" style="background:#f59e0b"></span>Weekly Avg Weight
            </button>
          </div>

          <div id="exercise-progress-chart" class="chart-container"></div>
          <p class="card-subtitle" style="margin-top:8px; margin-bottom:16px">Tap or hover any session to inspect sets, full ${escapeHtml(primaryMuscle)} day volume, weekly average weight, and comments (amber ring).</p>

          <div class="kpi-grid" style="margin-bottom:0">
            <div class="kpi-card">
              <div class="kpi-label">Latest Strength / BW</div>
              <div class="kpi-value">${escapeHtml(ratioFmt(latestRatio))}</div>
              <div class="kpi-sub">${bestRatio ? `Best: ${escapeHtml(ratioFmt(bestRatio))}` : 'Bodyweight exercise'}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Latest Exercise Vol</div>
              <div class="kpi-value">${latest.tonnage > 0 ? `${formatNumber(Math.round(latest.tonnage))} ${escapeHtml(unit)}` : `${latest.setCount} sets`}</div>
              <div class="kpi-sub">${latest.tonnage > 0 ? `${daySharePct}% of ${escapeHtml(primaryMuscle)} day (${formatNumber(Math.round(latest.muscleDayTonnage))} ${escapeHtml(unit)})` : `${latest.muscleDaySets} ${escapeHtml(primaryMuscle)} sets that day`}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Weekly Avg Weight</div>
              <div class="kpi-value">${latest.weeklyAvgWeight ? `${latest.weeklyAvgWeight.toFixed(1)} ${escapeHtml(unit)}` : '—'}</div>
              <div class="kpi-sub">${escapeHtml(latest.weekKey)}${state.bodyweightData?.sampleData && !state.usingBwOverride ? ' (sample)' : ''}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Best Est. 1RM</div>
              <div class="kpi-value">${best1RM > 0 ? `${formatNumber(best1RM, 1)} ${escapeHtml(unit)}` : 'BW'}</div>
              <div class="kpi-sub">${topWeight > 0 ? `Top weight: ${formatNumber(topWeight, 1)} ${escapeHtml(unit)}` : `${escapeHtml(formatFullDate(latest.date))}`}</div>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Session History</h3>
            <span class="card-subtitle">Reps × Weight (${escapeHtml(unit)})</span>
          </div>
          ${[...current.sessions]
            .reverse()
            .map(
              (s) => `
              <div class="history-row">
                <div class="history-head">
                  <strong>
                    ${escapeHtml(formatFullDate(s.date))}${s.workoutTitle ? ` · ${escapeHtml(s.workoutTitle)}` : ''}
                    ${s.gym ? `<span class="badge" style="margin-left:6px">${escapeHtml(s.gym)}</span>` : ''}
                  </strong>
                  <span class="card-subtitle tabular">
                    ${s.setCount} sets${s.totalPartials > 0 ? ` (+${s.totalPartials} partial)` : ''} · ${formatNumber(Math.round(s.tonnage))} ${escapeHtml(unit)}
                    ${s.muscleDayTonnage > 0 ? ` / ${formatNumber(Math.round(s.muscleDayTonnage))} ${escapeHtml(unit)} ${escapeHtml(primaryMuscle)}` : ''}
                    ${s.strengthToWeightRatio ? ` · ${s.strengthToWeightRatio.toFixed(2)}× BW` : ''}
                  </span>
                </div>
                <div class="set-chips">
                  ${s.sets
                    .map((st) => `<span class="set-chip">${escapeHtml(formatSetLabel(st))}</span>`)
                    .join('')}
                </div>
                ${s.comment ? `<div class="comment-callout">${escapeHtml(s.comment)}</div>` : ''}
              </div>
            `
            )
            .join('')}
        </div>
      </div>
    `;
  }

  return `
    <div class="mobile-exercise-picker">
      <label class="picker-label" for="mobile-ex-select">Exercise</label>
      <select id="mobile-ex-select" class="mobile-select">
        ${exercises
          .map(
            (ex) =>
              `<option value="${escapeHtml(ex.id)}" ${ex.id === state.selectedExerciseId ? 'selected' : ''}>${escapeHtml(ex.name)} (${escapeHtml(ex.primaryMuscles.join(', '))} · ${ex.sessions.length}×)</option>`
          )
          .join('')}
      </select>
    </div>
    <div class="exercise-layout">
      <div class="exercise-sidebar">
        <input type="search" id="exercise-search" class="search-input" placeholder="Search exercises or muscles..." value="${escapeHtml(state.exerciseSearch)}" />
        <div class="exercise-list">
          ${filtered
            .map(
              (ex) => `
              <button class="exercise-item ${ex.id === state.selectedExerciseId ? 'active' : ''}" data-select-ex="${escapeHtml(ex.id)}">
                <span class="exercise-item-name">${escapeHtml(ex.name)}</span>
                <span class="exercise-item-meta">
                  <span>${escapeHtml(ex.primaryMuscles.join(', '))}</span>
                  <span>${ex.sessions.length}×</span>
                </span>
              </button>
            `
            )
            .join('')}
        </div>
      </div>
      ${detailHtml}
    </div>
  `;
}

function renderLogView(analytics) {
  const { workouts, unit } = analytics;
  const q = state.logSearch.trim().toLowerCase();

  const filtered = [...workouts]
    .reverse()
    .filter((w) => {
      if (!q) return true;
      if ((w.title || '').toLowerCase().includes(q)) return true;
      if ((w.gym || '').toLowerCase().includes(q)) return true;
      if ((w.comment || '').toLowerCase().includes(q)) return true;
      if ((w.date || '').includes(q)) return true;
      return w.exercises.some(
        (ex) =>
          ex.resolvedName.toLowerCase().includes(q) ||
          (ex.comment || '').toLowerCase().includes(q) ||
          ex.primaryMuscles.some((m) => m.toLowerCase().includes(q))
      );
    });

  return `
    <div class="controls-bar">
      <input type="search" id="log-search" class="search-input" style="max-width:360px" placeholder="Filter by exercise, muscle, date, or comment..." value="${escapeHtml(state.logSearch)}" />
      <div class="control-group">
        <button class="icon-btn" id="toggle-data-tools">${state.showDataTools ? 'Hide' : 'Import / Export JSON'}</button>
        <button class="icon-btn" id="download-json-btn">⬇ Download JSON</button>
      </div>
    </div>

    ${
      state.showDataTools
        ? `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">JSON Data Tools (Chat-to-Git & Local Preview)</h2>
            <p class="card-subtitle">Load a local <code>workouts.json</code> file or paste JSON generated from your notebook photos to preview immediately in your browser.</p>
          </div>
          ${state.usingOverride || state.usingBwOverride ? `<button class="icon-btn" id="reset-override-btn-2">Reset to repo data</button>` : ''}
        </div>
        <div class="data-tools-grid">
          <div>
            <p class="card-subtitle" style="margin-bottom:8px"><strong>Option 1:</strong> Upload <code>workouts.json</code></p>
            <input type="file" id="json-file-input" accept="application/json,.json" />
            <div id="file-import-status" class="status-msg"></div>
            <p class="card-subtitle" style="margin-top:16px; margin-bottom:8px"><strong>Bodyweight (Withings):</strong> Upload <code>weight.csv</code> or <code>bodyweight.json</code></p>
            <input type="file" id="bw-file-input" accept=".csv,application/json,.json" />
            <div id="bw-import-status" class="status-msg"></div>
          </div>
          <div>
            <p class="card-subtitle" style="margin-bottom:8px"><strong>Option 2:</strong> Paste a single workout object or full <code>workouts.json</code></p>
            <textarea id="json-paste-area" class="json-textarea" placeholder='{"date":"2026-12-30","title":"Upper B","exercises":[{"name":"Bench Press","comment":"Felt strong","sets":[{"reps":10,"weight":85}]}]}'></textarea>
            <div style="margin-top:8px; display:flex; gap:8px;">
              <button class="icon-btn primary" id="apply-paste-btn">Apply JSON</button>
            </div>
            <div id="paste-import-status" class="status-msg"></div>
          </div>
        </div>
      </div>
    `
        : ''
    }

    ${
      filtered.length === 0
        ? `<div class="card"><div class="empty-state">No workouts match “${escapeHtml(state.logSearch)}”.</div></div>`
        : filtered
            .map(
              (w) => `
          <article class="workout-card">
            <div class="workout-head">
              <div>
                <div class="workout-title">
                  ${escapeHtml(w.title || 'Workout')}
                  ${w.gym ? `<span class="badge" style="margin-left:6px; vertical-align:middle">${escapeHtml(w.gym)}</span>` : ''}
                </div>
                <div class="workout-date">${escapeHtml(formatFullDate(w.date))} · ${escapeHtml(w.weekKey)}</div>
              </div>
              <div class="workout-stats">
                <span><strong>${w.exercises.length}</strong> exercises</span>
                <span><strong>${w.sets}</strong> sets${w.partials > 0 ? ` (+${w.partials}p)` : ''}</span>
                <span><strong>${formatNumber(Math.round(w.tonnage))}</strong> ${escapeHtml(unit)}</span>
              </div>
            </div>
            ${w.comment ? `<div class="comment-callout" style="margin-top:0; margin-bottom:10px">${escapeHtml(w.comment)}</div>` : ''}
            ${w.exercises
              .map(
                (ex) => `
              <div class="workout-ex-row">
                <div class="workout-ex-head">
                  <strong>${escapeHtml(ex.resolvedName)}</strong>
                  <span class="badge">
                    <span class="swatch" style="background:${getMuscleColor(ex.primaryMuscles[0])}"></span>
                    ${escapeHtml(ex.primaryMuscles.join(', '))}
                  </span>
                </div>
                <div class="set-chips">
                  ${(ex.sets || [])
                    .map((s) => `<span class="set-chip">${escapeHtml(formatSetLabel(s))}</span>`)
                    .join('')}
                </div>
                ${ex.comment ? `<div class="comment-callout">${escapeHtml(ex.comment)}</div>` : ''}
              </div>
            `
              )
              .join('')}
          </article>
        `
            )
            .join('')
    }
  `;
}

function applyImportedJson(rawText, statusEl) {
  try {
    const parsed = JSON.parse(rawText);
    let nextData;
    if (Array.isArray(parsed?.workouts)) {
      nextData = parsed;
    } else if (parsed && parsed.date && Array.isArray(parsed.exercises)) {
      // Allow pasting a single workout object to append
      const existing = state.workoutsData?.workouts || [];
      nextData = {
        ...(state.workoutsData || { unit: 'kg' }),
        sampleData: false,
        workouts: [...existing, { id: parsed.id || `${parsed.date}-${Date.now()}`, ...parsed }],
      };
    } else {
      throw new Error('Expected either { "workouts": [...] } or a single workout with "date" and "exercises".');
    }

    localStorage.setItem(LOCAL_WORKOUTS_KEY, JSON.stringify(nextData));
    state.workoutsData = nextData;
    state.usingOverride = true;
    render();
  } catch (err) {
    if (statusEl) {
      statusEl.className = 'status-msg err';
      statusEl.textContent = err.message;
    }
  }
}

function applyImportedBodyweight(rawText, fileName, statusEl) {
  try {
    let entries = [];
    if (fileName.toLowerCase().endsWith('.json') || rawText.trim().startsWith('{')) {
      const parsed = JSON.parse(rawText);
      if (!Array.isArray(parsed?.entries)) {
        throw new Error('Expected { "entries": [{ "date": "YYYY-MM-DD", "weight": 82.0 }] }.');
      }
      entries = parsed.entries;
    } else {
      // Parse Withings weight.csv (Date,Weight (kg),...)
      const lines = rawText.split(/\r?\n/).filter((l) => l.trim());
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(',').map((c) => c.replace(/^"|"$/g, '').trim());
        const dateMatch = cols[0]?.match(/(\d{4}-\d{2}-\d{2})/);
        const weight = parseFloat((cols[1] || '').replace(',', '.'));
        if (dateMatch && Number.isFinite(weight) && weight > 20 && weight < 300) {
          entries.push({ date: dateMatch[1], weight });
        }
      }
      if (entries.length === 0) {
        throw new Error('Could not find valid YYYY-MM-DD date + weight rows in CSV.');
      }
    }
    const nextBw = { unit: 'kg', source: 'withings-import', sampleData: false, entries };
    localStorage.setItem(LOCAL_BW_KEY, JSON.stringify(nextBw));
    state.bodyweightData = nextBw;
    state.usingBwOverride = true;
    render();
  } catch (err) {
    if (statusEl) {
      statusEl.className = 'status-msg err';
      statusEl.textContent = err.message;
    }
  }
}

function resetOverride() {
  localStorage.removeItem(LOCAL_WORKOUTS_KEY);
  localStorage.removeItem(LOCAL_BW_KEY);
  state.workoutsData = state.repoWorkouts;
  state.bodyweightData = state.repoBodyweight;
  state.usingOverride = false;
  state.usingBwOverride = false;
  render();
}

function downloadJson() {
  const blob = new Blob([JSON.stringify(state.workoutsData, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'workouts.json';
  a.click();
  URL.revokeObjectURL(url);
}

function bindEvents(analytics) {
  document.querySelectorAll('[data-metric]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.metric = btn.dataset.metric;
      render();
    });
  });

  document.querySelectorAll('[data-tf]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.timeframeWeeks = Number(btn.dataset.tf);
      render();
    });
  });

  document.getElementById('reset-override-btn')?.addEventListener('click', resetOverride);
  document.getElementById('reset-override-btn-2')?.addEventListener('click', resetOverride);

  // Muscle view events
  document.querySelectorAll('[data-mg-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.muscleChartMode = btn.dataset.mgMode;
      render();
    });
  });

  document.querySelectorAll('[data-toggle-mg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mg = btn.dataset.toggleMg;
      const list = new Set(state.selectedMuscles || analytics.activeMuscleGroups);
      if (list.has(mg)) {
        if (list.size > 1) list.delete(mg);
      } else {
        list.add(mg);
      }
      state.selectedMuscles = analytics.activeMuscleGroups.filter((m) => list.has(m));
      render();
    });
  });

  document.getElementById('mg-select-all')?.addEventListener('click', () => {
    state.selectedMuscles = [...analytics.activeMuscleGroups];
    render();
  });

  document.getElementById('mg-top-4')?.addEventListener('click', () => {
    const getVal = (m) => (state.metric === 'sets' ? m.sets : m.tonnage);
    const top = [...analytics.muscleTotals]
      .sort((a, b) => getVal(b) - getVal(a))
      .slice(0, 4)
      .map((m) => m.muscle);
    state.selectedMuscles = top;
    render();
  });

  // Exercises view events
  const exSearch = document.getElementById('exercise-search');
  if (exSearch) {
    exSearch.addEventListener('input', (e) => {
      const pos = e.target.selectionStart;
      state.exerciseSearch = e.target.value;
      render();
      const nextInput = document.getElementById('exercise-search');
      if (nextInput) {
        nextInput.focus();
        nextInput.setSelectionRange(pos, pos);
      }
    });
  }

  document.getElementById('mobile-ex-select')?.addEventListener('change', (e) => {
    state.selectedExerciseId = e.target.value;
    render();
  });

  document.querySelectorAll('[data-select-ex]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedExerciseId = btn.dataset.selectEx;
      render();
    });
  });

  document.querySelectorAll('[data-ratio-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.exerciseRatioMode = btn.dataset.ratioMode;
      render();
    });
  });

  document.querySelectorAll('[data-ex-series]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.exSeries;
      state[key] = !state[key];
      render();
    });
  });

  // Log view events
  const logSearch = document.getElementById('log-search');
  if (logSearch) {
    logSearch.addEventListener('input', (e) => {
      const pos = e.target.selectionStart;
      state.logSearch = e.target.value;
      render();
      const nextInput = document.getElementById('log-search');
      if (nextInput) {
        nextInput.focus();
        nextInput.setSelectionRange(pos, pos);
      }
    });
  }

  document.getElementById('toggle-data-tools')?.addEventListener('click', () => {
    state.showDataTools = !state.showDataTools;
    render();
  });

  document.getElementById('download-json-btn')?.addEventListener('click', downloadJson);

  document.getElementById('json-file-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    applyImportedJson(text, document.getElementById('file-import-status'));
  });

  document.getElementById('bw-file-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    applyImportedBodyweight(text, file.name, document.getElementById('bw-import-status'));
  });

  document.getElementById('apply-paste-btn')?.addEventListener('click', () => {
    const text = document.getElementById('json-paste-area')?.value || '';
    applyImportedJson(text, document.getElementById('paste-import-status'));
  });
}

function render() {
  const main = document.getElementById('app-main');
  const analytics = getAnalytics();

  let content = '';
  if (state.tab === 'overview') content = renderOverview(analytics);
  else if (state.tab === 'muscles') content = renderMusclesView(analytics);
  else if (state.tab === 'exercises') content = renderExercisesView(analytics);
  else content = renderLogView(analytics);

  main.innerHTML = `${renderBanner()}${content}`;

  // Hydrate SVG charts
  if (state.tab === 'overview') {
    const volEl = document.getElementById('weekly-volume-chart');
    const distEl = document.getElementById('muscle-dist-chart');
    if (volEl) renderWeeklyVolumeChart(volEl, analytics.weeks, { metric: state.metric, unit: analytics.unit });
    if (distEl) renderMuscleDistributionChart(distEl, analytics.muscleTotals, { metric: state.metric, unit: analytics.unit });
  } else if (state.tab === 'muscles') {
    const mgEl = document.getElementById('muscle-overtime-chart');
    if (mgEl) {
      renderMuscleGroupOverTimeChart(mgEl, analytics.weeks, state.selectedMuscles, {
        metric: state.metric,
        unit: analytics.unit,
        mode: state.muscleChartMode,
      });
    }
  } else if (state.tab === 'exercises') {
    const exEl = document.getElementById('exercise-progress-chart');
    const current = analytics.exercises.find((e) => e.id === state.selectedExerciseId);
    if (exEl && current) {
      renderExerciseProgressChart(exEl, current.sessions, {
        unit: analytics.unit,
        primaryMuscle: current.primaryMuscles[0] || 'Muscle',
        ratioMode: state.exerciseRatioMode,
        showExercise: state.exShowExercise,
        showMuscleDay: state.exShowMuscleDay,
        showRatio: state.exShowRatio,
        showWeight: state.exShowWeight,
      });
    }
  }

  bindEvents(analytics);
}

function setupPWA() {
  if ('serviceWorker' in navigator) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!refreshing) {
        refreshing = true;
        window.location.reload();
      }
    });
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('./sw.js')
        .then((reg) => reg.update().catch(() => {}))
        .catch(() => {});
    });
  }

  const installBtn = document.getElementById('install-btn');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    if (installBtn) installBtn.hidden = false;
  });

  installBtn?.addEventListener('click', async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    await state.deferredInstallPrompt.userChoice;
    state.deferredInstallPrompt = null;
    installBtn.hidden = true;
  });
}

async function boot() {
  initTheme();
  setupPWA();

  document.getElementById('theme-toggle')?.addEventListener('click', toggleTheme);
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => setTab(btn.dataset.tab));
  });

  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (state.workoutsData) render();
    }, 150);
  });

  try {
    await loadData();
    render();
  } catch (err) {
    document.getElementById('app-main').innerHTML = `
      <div class="card">
        <h2 class="card-title">Could not load workout data</h2>
        <p class="card-subtitle">${escapeHtml(err.message)}</p>
        <p class="card-subtitle" style="margin-top:8px">Make sure you're serving this folder over HTTP (for example <code>python -m http.server 8000</code>) rather than opening <code>index.html</code> via <code>file://</code>.</p>
      </div>
    `;
  }
}

boot();
