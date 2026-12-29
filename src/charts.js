/**
 * Crisp, dependency-free responsive SVG charts with desktop hover & mobile tap tooltips.
 */

import {
  formatCompactVolume,
  formatMetricValue,
  formatNumber,
  formatSetLabel,
  formatShortDate,
  getMuscleColor,
} from './analytics.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function niceMax(value) {
  if (!value || value <= 0) return 10;
  const exp = Math.floor(Math.log10(value));
  const base = Math.pow(10, exp);
  const norm = value / base;
  let nice;
  if (norm <= 1.2) nice = 1.2;
  else if (norm <= 1.5) nice = 1.5;
  else if (norm <= 2) nice = 2;
  else if (norm <= 2.5) nice = 2.5;
  else if (norm <= 3) nice = 3;
  else if (norm <= 4) nice = 4;
  else if (norm <= 5) nice = 5;
  else if (norm <= 6) nice = 6;
  else if (norm <= 8) nice = 8;
  else nice = 10;
  return nice * base;
}

function setupTooltip(container) {
  let tooltip = container.querySelector('.chart-tooltip');
  if (!tooltip) {
    tooltip = document.createElement('div');
    tooltip.className = 'chart-tooltip';
    container.appendChild(tooltip);
  }

  function show(html, clientX, clientY) {
    tooltip.innerHTML = html;
    tooltip.classList.add('visible');

    const rect = container.getBoundingClientRect();
    const ttRect = tooltip.getBoundingClientRect();
    let left = clientX - rect.left + 12;
    let top = clientY - rect.top - ttRect.height - 12;

    if (left + ttRect.width > rect.width - 8) {
      left = clientX - rect.left - ttRect.width - 12;
    }
    if (left < 8) left = 8;
    if (top < 8) {
      top = clientY - rect.top + 16;
    }

    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  }

  function hide() {
    tooltip.classList.remove('visible');
  }

  return { show, hide };
}

/**
 * 1. Weekly Total Volume Bar + 4-Week Trend Line Chart
 */
export function renderWeeklyVolumeChart(container, weeks, { metric = 'tonnage', unit = 'kg' }) {
  if (!weeks || weeks.length === 0) {
    container.innerHTML = `<div class="empty-state">No workout weeks in this timeframe.</div>`;
    return;
  }

  const W = 720;
  const H = 290;
  const pad = { top: 20, right: 18, bottom: 38, left: 56 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const getVal = (w) => (metric === 'sets' ? w.sets : w.tonnage);
  const getRoll = (w) => (metric === 'sets' ? w.rollingSets : w.rollingTonnage);

  const maxRaw = Math.max(...weeks.map((w) => Math.max(getVal(w), getRoll(w))), 1);
  const maxY = niceMax(maxRaw * 1.08);
  const ticks = 4;

  const stepX = plotW / weeks.length;
  const barW = Math.min(44, Math.max(12, stepX * 0.56));

  let gridSvg = '';
  for (let i = 0; i <= ticks; i++) {
    const val = (maxY / ticks) * i;
    const y = pad.top + plotH - (val / maxY) * plotH;
    gridSvg += `
      <line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" class="grid-line" />
      <text x="${pad.left - 10}" y="${y + 4}" text-anchor="end" class="axis-label">
        ${escapeHtml(formatCompactVolume(val, metric, unit))}
      </text>
    `;
  }

  let barsSvg = '';
  const linePoints = [];
  const labelEvery = weeks.length > 10 ? Math.ceil(weeks.length / 8) : 1;

  weeks.forEach((w, i) => {
    const cx = pad.left + stepX * i + stepX / 2;
    const val = getVal(w);
    const h = (val / maxY) * plotH;
    const y = pad.top + plotH - h;
    const rollY = pad.top + plotH - (getRoll(w) / maxY) * plotH;
    linePoints.push(`${cx.toFixed(1)},${rollY.toFixed(1)}`);

    barsSvg += `
      <g class="chart-hit-group" data-idx="${i}">
        <rect x="${pad.left + stepX * i}" y="${pad.top}" width="${stepX}" height="${plotH}" fill="transparent" class="hit-area" />
        <rect x="${cx - barW / 2}" y="${y}" width="${barW}" height="${Math.max(0, h)}" rx="5" class="vol-bar" />
        <circle cx="${cx}" cy="${rollY}" r="3.5" class="trend-dot" />
        ${
          i % labelEvery === 0 || i === weeks.length - 1
            ? `<text x="${cx}" y="${H - 12}" text-anchor="middle" class="axis-label">${escapeHtml(w.shortLabel)}</text>`
            : ''
        }
      </g>
    `;
  });

  const trendPath = linePoints.length > 1 ? `M ${linePoints.join(' L ')}` : '';

  container.innerHTML = `
    <div class="svg-chart-wrap">
      <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="Weekly training volume">
        <defs>
          <linearGradient id="volBarGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.95" />
            <stop offset="100%" stop-color="#6366f1" stop-opacity="0.55" />
          </linearGradient>
        </defs>
        ${gridSvg}
        ${barsSvg}
        ${trendPath ? `<path d="${trendPath}" class="trend-line" />` : ''}
      </svg>
    </div>
  `;

  const tooltip = setupTooltip(container);
  container.querySelectorAll('.chart-hit-group').forEach((g) => {
    const idx = Number(g.dataset.idx);
    const w = weeks[idx];
    const showFor = (evt) => {
      const point = evt.touches ? evt.touches[0] : evt;
      const html = `
        <div class="tt-title">Week of ${escapeHtml(w.rangeLabel)}</div>
        <div class="tt-row"><span>Tonnage</span><strong>${formatNumber(Math.round(w.tonnage))} ${escapeHtml(unit)}</strong></div>
        <div class="tt-row"><span>Working Sets</span><strong>${formatNumber(w.sets)} sets</strong></div>
        <div class="tt-row"><span>Sessions</span><strong>${w.sessions}</strong></div>
        <div class="tt-row muted"><span>4-wk avg</span><span>${escapeHtml(formatMetricValue(getRoll(w), metric, unit))}</span></div>
      `;
      tooltip.show(html, point.clientX, point.clientY);
    };
    g.addEventListener('mouseenter', showFor);
    g.addEventListener('mousemove', showFor);
    g.addEventListener('touchstart', showFor, { passive: true });
    g.addEventListener('mouseleave', tooltip.hide);
  });
  container.addEventListener('mouseleave', tooltip.hide);
}

/**
 * 2. Muscle Group Volume Over Time (Stacked Bars or Multi-Line)
 */
export function renderMuscleGroupOverTimeChart(
  container,
  weeks,
  selectedMuscles,
  { metric = 'tonnage', unit = 'kg', mode = 'stacked' }
) {
  if (!weeks || weeks.length === 0 || !selectedMuscles || selectedMuscles.length === 0) {
    container.innerHTML = `<div class="empty-state">Select at least one muscle group to display volume over time.</div>`;
    return;
  }

  const W = 760;
  const H = 330;
  const pad = { top: 20, right: 20, bottom: 38, left: 56 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const getWeekMuscleVal = (w, mg) => {
    const map = metric === 'sets' ? w.musclesSets : w.musclesTonnage;
    return map?.[mg] || 0;
  };

  let maxRaw = 1;
  if (mode === 'stacked') {
    for (const w of weeks) {
      const sum = selectedMuscles.reduce((acc, mg) => acc + getWeekMuscleVal(w, mg), 0);
      if (sum > maxRaw) maxRaw = sum;
    }
  } else {
    for (const w of weeks) {
      for (const mg of selectedMuscles) {
        const v = getWeekMuscleVal(w, mg);
        if (v > maxRaw) maxRaw = v;
      }
    }
  }
  const maxY = niceMax(maxRaw * 1.08);
  const ticks = 4;

  let gridSvg = '';
  for (let i = 0; i <= ticks; i++) {
    const val = (maxY / ticks) * i;
    const y = pad.top + plotH - (val / maxY) * plotH;
    gridSvg += `
      <line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" class="grid-line" />
      <text x="${pad.left - 10}" y="${y + 4}" text-anchor="end" class="axis-label">
        ${escapeHtml(formatCompactVolume(val, metric, unit))}
      </text>
    `;
  }

  const stepX = plotW / weeks.length;
  const barW = Math.min(46, Math.max(14, stepX * 0.58));
  const labelEvery = weeks.length > 10 ? Math.ceil(weeks.length / 8) : 1;

  let bodySvg = '';

  if (mode === 'stacked') {
    weeks.forEach((w, i) => {
      const cx = pad.left + stepX * i + stepX / 2;
      let yCursor = pad.top + plotH;
      let rects = '';

      selectedMuscles.forEach((mg) => {
        const val = getWeekMuscleVal(w, mg);
        if (val <= 0) return;
        const h = (val / maxY) * plotH;
        yCursor -= h;
        rects += `<rect x="${cx - barW / 2}" y="${yCursor.toFixed(2)}" width="${barW}" height="${Math.max(1, h - 0.8).toFixed(2)}" rx="2" fill="${getMuscleColor(mg)}" class="stack-seg" />`;
      });

      bodySvg += `
        <g class="chart-hit-group" data-idx="${i}">
          <rect x="${pad.left + stepX * i}" y="${pad.top}" width="${stepX}" height="${plotH}" fill="transparent" class="hit-area" />
          ${rects}
          ${
            i % labelEvery === 0 || i === weeks.length - 1
              ? `<text x="${cx}" y="${H - 12}" text-anchor="middle" class="axis-label">${escapeHtml(w.shortLabel)}</text>`
              : ''
          }
        </g>
      `;
    });
  } else {
    // Multi-line mode
    let linesSvg = '';
    selectedMuscles.forEach((mg) => {
      const color = getMuscleColor(mg);
      const pts = weeks.map((w, i) => {
        const cx = pad.left + stepX * i + stepX / 2;
        const y = pad.top + plotH - (getWeekMuscleVal(w, mg) / maxY) * plotH;
        return { cx, y, val: getWeekMuscleVal(w, mg) };
      });
      const pathD = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.cx.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      linesSvg += `<path d="${pathD}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" class="mg-line" />`;
      pts.forEach((p) => {
        linesSvg += `<circle cx="${p.cx.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.4" fill="${color}" stroke="var(--surface)" stroke-width="1.5" />`;
      });
    });

    let hitsSvg = '';
    weeks.forEach((w, i) => {
      const cx = pad.left + stepX * i + stepX / 2;
      hitsSvg += `
        <g class="chart-hit-group" data-idx="${i}">
          <rect x="${pad.left + stepX * i}" y="${pad.top}" width="${stepX}" height="${plotH}" fill="transparent" class="hit-area" />
          <line x1="${cx}" y1="${pad.top}" x2="${cx}" y2="${pad.top + plotH}" class="hover-guide" />
          ${
            i % labelEvery === 0 || i === weeks.length - 1
              ? `<text x="${cx}" y="${H - 12}" text-anchor="middle" class="axis-label">${escapeHtml(w.shortLabel)}</text>`
              : ''
          }
        </g>
      `;
    });

    bodySvg = linesSvg + hitsSvg;
  }

  container.innerHTML = `
    <div class="svg-chart-wrap">
      <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="Muscle group volume over time">
        ${gridSvg}
        ${bodySvg}
      </svg>
    </div>
  `;

  const tooltip = setupTooltip(container);
  container.querySelectorAll('.chart-hit-group').forEach((g) => {
    const idx = Number(g.dataset.idx);
    const w = weeks[idx];
    const showFor = (evt) => {
      const point = evt.touches ? evt.touches[0] : evt;
      const rows = selectedMuscles
        .map((mg) => ({ mg, val: getWeekMuscleVal(w, mg) }))
        .filter((r) => r.val > 0)
        .sort((a, b) => b.val - a.val);

      const total = rows.reduce((a, r) => a + r.val, 0);
      const rowsHtml = rows.length
        ? rows
            .map(
              (r) => `
              <div class="tt-row">
                <span class="tt-swatch-label">
                  <span class="swatch" style="background:${getMuscleColor(r.mg)}"></span>
                  ${escapeHtml(r.mg)}
                </span>
                <strong>${escapeHtml(formatMetricValue(r.val, metric, unit))}</strong>
              </div>`
            )
            .join('')
        : `<div class="tt-row muted"><span>No volume logged</span></div>`;

      const html = `
        <div class="tt-title">Week of ${escapeHtml(w.rangeLabel)}</div>
        ${rowsHtml}
        ${
          rows.length > 1
            ? `<div class="tt-row tt-total"><span>Selected Total</span><strong>${escapeHtml(formatMetricValue(total, metric, unit))}</strong></div>`
            : ''
        }
      `;
      tooltip.show(html, point.clientX, point.clientY);
    };
    g.addEventListener('mouseenter', showFor);
    g.addEventListener('mousemove', showFor);
    g.addEventListener('touchstart', showFor, { passive: true });
    g.addEventListener('mouseleave', tooltip.hide);
  });
  container.addEventListener('mouseleave', tooltip.hide);
}

/**
 * 3. Muscle Group Distribution Horizontal Bar Chart
 */
export function renderMuscleDistributionChart(container, muscleTotals, { metric = 'tonnage', unit = 'kg' }) {
  const getVal = (m) => (metric === 'sets' ? m.sets : m.tonnage);
  const sorted = [...muscleTotals]
    .filter((m) => getVal(m) > 0)
    .sort((a, b) => getVal(b) - getVal(a));

  if (sorted.length === 0) {
    container.innerHTML = `<div class="empty-state">No muscle volume logged in this period.</div>`;
    return;
  }

  const maxVal = getVal(sorted[0]) || 1;
  const sumVal = sorted.reduce((a, m) => a + getVal(m), 0) || 1;

  container.innerHTML = `
    <div class="hbar-list">
      ${sorted
        .map((m) => {
          const val = getVal(m);
          const pctOfMax = (val / maxVal) * 100;
          const share = Math.round((val / sumVal) * 100);
          return `
            <div class="hbar-row">
              <div class="hbar-meta">
                <span class="hbar-name">
                  <span class="swatch" style="background:${m.color}"></span>
                  ${escapeHtml(m.muscle)}
                </span>
                <span class="hbar-val">
                  <strong>${escapeHtml(formatMetricValue(val, metric, unit))}</strong>
                  <span class="hbar-share">${share}%</span>
                </span>
              </div>
              <div class="hbar-track">
                <div class="hbar-fill" style="width:${pctOfMax.toFixed(1)}%; background:${m.color}"></div>
              </div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

/**
 * 4. Combined Exercise Progress Chart:
 *    - Left Y-axis: Exercise volume (solid foreground bar) nested inside complete primary muscle-group
 *      volume for that corresponding workout day (translucent background bar).
 *      (Automatically falls back to Working Sets for pure bodyweight exercises with 0 kg tonnage.)
 *    - Right Y-axis: Relative Strength / Bodyweight ratio (emerald solid line).
 *    - Overlay band: Weekly Average Bodyweight (amber dashed line with direct kg annotations).
 */
export function renderExerciseProgressChart(
  container,
  sessions,
  {
    unit = 'kg',
    primaryMuscle = 'Muscle',
    ratioMode = 'est1rm', // est1rm | topWeight | volume
    showExercise = true,
    showMuscleDay = true,
    showRatio = true,
    showWeight = true,
  } = {}
) {
  if (!sessions || sessions.length === 0) {
    container.innerHTML = `<div class="empty-state">No sessions logged for this exercise yet.</div>`;
    return;
  }

  const containerW = Math.max(300, Math.floor(container.clientWidth || 720));
  const isMobile = window.innerWidth <= 720 || containerW < 520;
  const count = sessions.length;

  // On mobile: render at true 1:1 CSS pixels with ~4.5 sessions visible across the width
  // so the chart is tall, bold, and effortless to read, and horizontally scrollable for older sessions.
  const pad = isMobile
    ? { top: 28, right: 48, bottom: 48, left: 46 }
    : { top: 28, right: 64, bottom: 48, left: 58 };

  const visiblePlotW = Math.max(200, containerW - pad.left - pad.right);
  const targetColsVisible = isMobile ? 4.5 : Math.min(10, Math.max(5, count));
  const minColW = isMobile ? visiblePlotW / targetColsVisible : Math.max(68, visiblePlotW / 10);
  const neededPlotW = Math.max(visiblePlotW, count * minColW);

  const W = Math.round(pad.left + neededPlotW + pad.right);
  const H = isMobile ? 330 : 380;
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const isScrollable = W > containerW + 4;

  const isBodyweightOnly = sessions.every((s) => s.tonnage <= 0);
  const muscleColor = getMuscleColor(primaryMuscle);

  const getExVol = (s) => (isBodyweightOnly ? s.setCount : s.tonnage);
  const getMuscleVol = (s) => (isBodyweightOnly ? s.muscleDaySets : s.muscleDayTonnage);
  const getRatio = (s) => {
    if (ratioMode === 'topWeight') return s.topWeightToWeightRatio;
    if (ratioMode === 'volume') return s.volumeToWeightRatio;
    return s.strengthToWeightRatio;
  };
  const ratioLabel =
    ratioMode === 'topWeight'
      ? 'Top Wt / BW'
      : ratioMode === 'volume'
      ? 'Vol / BW'
      : 'Est. 1RM / BW';

  // Left axis (Volume or Sets)
  const leftVals = [];
  sessions.forEach((s) => {
    if (showExercise) leftVals.push(getExVol(s));
    if (showMuscleDay) leftVals.push(getMuscleVol(s));
  });
  const maxLeft = niceMax(Math.max(...leftVals, 1) * 1.12);

  // Right axis (Relative Strength Ratio)
  const ratioVals = sessions.map(getRatio).filter((v) => v !== null && Number.isFinite(v) && v > 0);
  const hasRatio = showRatio && ratioVals.length > 0;
  const minRatioRaw = hasRatio ? Math.min(...ratioVals) : 0;
  const maxRatioRaw = hasRatio ? Math.max(...ratioVals) : 1;
  const minRatio = hasRatio ? Math.max(0, Math.floor(minRatioRaw * 0.82 * 10) / 10) : 0;
  const maxRatio = hasRatio
    ? Math.max(minRatio + 0.2, Math.ceil(maxRatioRaw * 1.12 * 10) / 10)
    : 1;
  const spanRatio = Math.max(0.1, maxRatio - minRatio);

  // Bodyweight overlay scale (dedicated visual band spanning 18%..82% of plot height so small kg changes remain readable)
  const bwVals = sessions.map((s) => s.weeklyAvgWeight).filter((v) => v !== null && Number.isFinite(v) && v > 0);
  const hasWeight = showWeight && bwVals.length > 0;
  const minBw = hasWeight ? Math.min(...bwVals) : 0;
  const maxBw = hasWeight ? Math.max(...bwVals) : 1;
  const bwPad = Math.max(0.8, (maxBw - minBw) * 0.25);
  const bwLow = minBw - bwPad;
  const bwHigh = maxBw + bwPad;
  const bwSpan = Math.max(1, bwHigh - bwLow);

  const ticks = 4;
  let gridSvg = '';
  for (let i = 0; i <= ticks; i++) {
    const frac = i / ticks;
    const y = pad.top + plotH - frac * plotH;
    const leftVal = maxLeft * frac;
    gridSvg += `
      <line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" class="grid-line" />
      <text x="${pad.left - 10}" y="${y + 4}" text-anchor="end" class="axis-label">
        ${escapeHtml(formatCompactVolume(leftVal, isBodyweightOnly ? 'sets' : 'tonnage', unit))}
      </text>
    `;
    if (hasRatio) {
      const rVal = minRatio + spanRatio * frac;
      const rText = ratioMode === 'volume' ? `${rVal.toFixed(1)}×` : `${rVal.toFixed(2)}×`;
      gridSvg += `
        <text x="${W - pad.right + 10}" y="${y + 4}" text-anchor="start" class="axis-label axis-ratio">
          ${escapeHtml(rText)}
        </text>
      `;
    }
  }

  // Axis headers
  gridSvg += `
    <text x="${pad.left}" y="14" text-anchor="start" class="axis-title">
      ${isBodyweightOnly ? 'Working Sets' : `Volume (${escapeHtml(unit)})`}
    </text>
  `;
  if (hasRatio) {
    gridSvg += `
      <text x="${W - pad.right}" y="14" text-anchor="end" class="axis-title axis-ratio">
        ${escapeHtml(ratioLabel)}
      </text>
    `;
  }

  const stepX = plotW / count;
  const outerBarW = isMobile
    ? Math.min(44, Math.max(24, stepX * 0.64))
    : Math.min(50, Math.max(20, stepX * 0.6));
  const innerBarW = Math.min(30, Math.max(14, outerBarW * 0.6));
  const labelEvery = isScrollable ? 1 : count > 9 ? Math.ceil(count / 7) : 1;

  let barsSvg = '';
  const ratioPts = [];
  const bwPts = [];

  sessions.forEach((s, i) => {
    const cx = pad.left + stepX * i + stepX / 2;

    if (showMuscleDay) {
      const mv = getMuscleVol(s);
      const mh = (mv / maxLeft) * plotH;
      const my = pad.top + plotH - mh;
      barsSvg += `
        <rect x="${(cx - outerBarW / 2).toFixed(1)}" y="${my.toFixed(1)}"
              width="${outerBarW.toFixed(1)}" height="${Math.max(0, mh).toFixed(1)}"
              rx="5" fill="${muscleColor}" fill-opacity="0.22" stroke="${muscleColor}" stroke-opacity="0.55" stroke-width="1.2" class="muscle-day-bar" />
      `;
    }

    if (showExercise) {
      const ev = getExVol(s);
      const eh = (ev / maxLeft) * plotH;
      const ey = pad.top + plotH - eh;
      const wBar = showMuscleDay ? innerBarW : outerBarW * 0.78;
      barsSvg += `
        <rect x="${(cx - wBar / 2).toFixed(1)}" y="${ey.toFixed(1)}"
              width="${wBar.toFixed(1)}" height="${Math.max(0, eh).toFixed(1)}"
              rx="4" class="ex-vol-bar" />
      `;
      if (isMobile && ev > 0 && eh >= 18) {
        barsSvg += `
          <text x="${cx.toFixed(1)}" y="${(ey + 13).toFixed(1)}" text-anchor="middle" class="bar-val-tag">
            ${escapeHtml(formatCompactVolume(ev, isBodyweightOnly ? 'sets' : 'tonnage', unit))}
          </text>
        `;
      }
    }

    const rVal = getRatio(s);
    if (hasRatio && rVal !== null && Number.isFinite(rVal) && rVal > 0) {
      const ry = pad.top + plotH - ((rVal - minRatio) / spanRatio) * plotH;
      ratioPts.push({ cx, y: ry, val: rVal, s });
    }

    if (hasWeight && s.weeklyAvgWeight !== null && s.weeklyAvgWeight > 0) {
      const norm = (s.weeklyAvgWeight - bwLow) / bwSpan;
      const wy = pad.top + plotH * (0.82 - norm * 0.62);
      bwPts.push({ cx, y: wy, val: s.weeklyAvgWeight, s });
    }
  });

  // Bodyweight dashed curve
  let bwSvg = '';
  if (hasWeight && bwPts.length > 0) {
    if (bwPts.length > 1) {
      const bwPath = bwPts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.cx.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      bwSvg += `<path d="${bwPath}" fill="none" stroke="#f59e0b" stroke-width="2" stroke-dasharray="5 4" stroke-linecap="round" stroke-linejoin="round" opacity="0.9" />`;
    }
    bwPts.forEach((p, idx) => {
      bwSvg += `<circle cx="${p.cx.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.2" fill="#f59e0b" stroke="var(--surface)" stroke-width="1.3" />`;
      // Annotate start and end bodyweight values directly on the chart
      if (idx === 0 || idx === bwPts.length - 1) {
        const anchor = idx === 0 ? 'start' : 'end';
        const dx = idx === 0 ? 5 : -5;
        bwSvg += `<text x="${(p.cx + dx).toFixed(1)}" y="${(p.y - 7).toFixed(1)}" text-anchor="${anchor}" class="bw-tag">${p.val.toFixed(1)} ${escapeHtml(unit)}</text>`;
      }
    });
  }

  // Relative Strength Ratio curve
  let ratioSvg = '';
  if (hasRatio && ratioPts.length > 0) {
    if (ratioPts.length > 1) {
      const rPath = ratioPts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.cx.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      ratioSvg += `<path d="${rPath}" fill="none" stroke="#34d399" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />`;
    }
    ratioPts.forEach((p) => {
      const hasNote = Boolean(p.s.comment);
      if (hasNote) {
        ratioSvg += `<circle cx="${p.cx.toFixed(1)}" cy="${p.y.toFixed(1)}" r="8" class="note-halo" />`;
      }
      ratioSvg += `<circle cx="${p.cx.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.3" class="ex-dot" />`;
    });
  }

  // Interactive hit columns + X labels
  let hitsSvg = '';
  sessions.forEach((s, i) => {
    const cx = pad.left + stepX * i + stepX / 2;
    const showLbl = i % labelEvery === 0 || i === count - 1;
    const hasNote = Boolean(s.comment);
    hitsSvg += `
      <g class="chart-hit-group" data-idx="${i}">
        <rect x="${(pad.left + stepX * i).toFixed(1)}" y="${pad.top}" width="${stepX.toFixed(1)}" height="${plotH}" fill="transparent" class="hit-area" />
        <line x1="${cx.toFixed(1)}" y1="${pad.top}" x2="${cx.toFixed(1)}" y2="${pad.top + plotH}" class="hover-guide" />
        ${
          showLbl
            ? `<text x="${cx.toFixed(1)}" y="${H - 20}" text-anchor="middle" class="axis-label">${escapeHtml(formatShortDate(s.date))}</text>
               <text x="${cx.toFixed(1)}" y="${H - 7}" text-anchor="middle" class="axis-sublabel">${escapeHtml(s.weekKey.split('-')[1] || '')}${hasNote ? ' •' : ''}</text>`
            : ''
        }
      </g>
    `;
  });

  container.innerHTML = `
    <div class="svg-chart-wrap ${isScrollable ? 'scrollable' : ''}">
      <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="width:${W}px; height:${H}px; max-width:none;" class="chart-svg" role="img" aria-label="Exercise progress, muscle day volume, bodyweight, and strength ratio">
        <defs>
          <linearGradient id="exVolBarGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.95" />
            <stop offset="100%" stop-color="#3b82f6" stop-opacity="0.72" />
          </linearGradient>
        </defs>
        ${gridSvg}
        ${barsSvg}
        ${bwSvg}
        ${ratioSvg}
        ${hitsSvg}
      </svg>
    </div>
    ${isScrollable ? `<div class="scroll-hint">← Swipe chart to view earlier sessions (${count} total)</div>` : ''}
  `;

  // Auto-scroll to the rightmost (latest) sessions when horizontally scrollable
  const scrollWrap = container.querySelector('.svg-chart-wrap.scrollable');
  if (scrollWrap) {
    scrollWrap.scrollLeft = scrollWrap.scrollWidth;
  }

  const tooltip = setupTooltip(container);
  container.querySelectorAll('.chart-hit-group').forEach((g) => {
    const idx = Number(g.dataset.idx);
    const s = sessions[idx];
    const showFor = (evt) => {
      const point = evt.touches ? evt.touches[0] : evt;
      const setsStr = s.sets.map(formatSetLabel).join(', ');
      const exVol = getExVol(s);
      const mVol = getMuscleVol(s);
      const sharePct = mVol > 0 ? Math.round((exVol / mVol) * 100) : 100;
      const rVal = getRatio(s);

      const html = `
        <div class="tt-title">${escapeHtml(formatShortDate(s.date))} (${escapeHtml(s.weekKey)})${s.workoutTitle ? ` · ${escapeHtml(s.workoutTitle)}` : ''}${s.gym ? ` · ${escapeHtml(s.gym)}` : ''}</div>
        <div class="tt-row"><span>Sets</span><strong>${escapeHtml(setsStr)}</strong></div>
        <div class="tt-row">
          <span class="tt-swatch-label"><span class="swatch" style="background:#38bdf8"></span>Exercise ${isBodyweightOnly ? 'Sets' : 'Volume'}</span>
          <strong>${isBodyweightOnly ? `${s.setCount} sets` : `${formatNumber(Math.round(s.tonnage))} ${escapeHtml(unit)}`}</strong>
        </div>
        <div class="tt-row">
          <span class="tt-swatch-label"><span class="swatch" style="background:${muscleColor}"></span>${escapeHtml(primaryMuscle)} Day Total</span>
          <strong>${isBodyweightOnly ? `${s.muscleDaySets} sets` : `${formatNumber(Math.round(s.muscleDayTonnage))} ${escapeHtml(unit)}`} (${sharePct}%)</strong>
        </div>
        ${
          s.est1RM > 0
            ? `<div class="tt-row muted"><span>Est. 1RM / Top Wt</span><span>${formatNumber(s.est1RM, 1)} / ${formatNumber(s.topWeight, 1)} ${escapeHtml(unit)}</span></div>`
            : ''
        }
        ${
          s.weeklyAvgWeight
            ? `<div class="tt-row">
                <span class="tt-swatch-label"><span class="swatch" style="background:#f59e0b"></span>Weekly Avg Weight</span>
                <strong>${s.weeklyAvgWeight.toFixed(1)} ${escapeHtml(unit)}${s.weeklyWeightEstimated ? ' (est.)' : ''}</strong>
              </div>`
            : ''
        }
        ${
          rVal
            ? `<div class="tt-row">
                <span class="tt-swatch-label"><span class="swatch" style="background:#34d399"></span>${escapeHtml(ratioLabel)}</span>
                <strong>${ratioMode === 'volume' ? rVal.toFixed(1) : rVal.toFixed(2)}× BW</strong>
              </div>`
            : ''
        }
        ${s.totalPartials > 0 ? `<div class="tt-row muted"><span>Partials</span><span>+${s.totalPartials}</span></div>` : ''}
        ${s.comment ? `<div class="tt-note">“${escapeHtml(s.comment)}”</div>` : ''}
      `;
      tooltip.show(html, point.clientX, point.clientY);
    };
    g.addEventListener('mouseenter', showFor);
    g.addEventListener('mousemove', showFor);
    g.addEventListener('touchstart', showFor, { passive: true });
    g.addEventListener('mouseleave', tooltip.hide);
  });
  container.addEventListener('mouseleave', tooltip.hide);
}
