import { analyzeDayTimetable, calcNightShiftExtraCost } from '../engine/formulas.js';
import { getPolicy } from '../engine/state.js';
import {
  MINUTES_PER_DAY,
  MAJOR_TICK_MINUTES,
  MIN_CARD_DURATION,
  DAYS_COUNT,
  DAY_LABELS,
  DAY_SHORT_LABELS,
  CARD_TEMPLATES,
  CARD_TEMPLATE_MAP,
  COURSE_TEMPLATES,
  REST_TEMPLATES,
  formatMinutes,
  formatDurationLabel,
  formatCompactDurationLabel,
  computeAutoScrollDelta,
  getMajorTicks,
  shouldShowMinorTicks,
  minutesToY,
  yToMinutes,
  xToDay,
  dayToXRange,
  snapDurationMinutes,
  addCard,
  moveCard,
  resizeCard,
  removeCard,
  updateCardType,
  findOverlappingCardIds,
  copyDayCardsToDays,
  copyDayCardsToWeek,
  clearDayCards,
  clearAllCards,
} from './schedule-grid-model.js';

const DEFAULT_WEEK_PX_PER_MIN = 0.62; // ~893px total height; 45m major tick ≈ 27.9px
const DEFAULT_DAY_PX_PER_MIN = 2.4; // ~3456px total height; shows 1m minor ticks
const MIN_PX_PER_MIN = 0.45;
const MAX_PX_PER_MIN = 4.0;
const DRAG_CLICK_THRESHOLD_PX = 6;
const AUTO_SCROLL_EDGE_PX = 28;
const AUTO_SCROLL_STEP_PX = 10;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function mountScheduleGrid(container, { getState, getCards, onCardsChange, sheet, onBackToCampus }) {
  let viewMode = 'week'; // 'week' | 'day'
  let activeDay = 0;
  let pxPerMin = DEFAULT_WEEK_PX_PER_MIN;
  let lastWeekZoom = DEFAULT_WEEK_PX_PER_MIN;
  let lastDayZoom = DEFAULT_DAY_PX_PER_MIN;
  let pickedTargets = new Set([1, 2, 3, 4]);
  let initialScrollDone = false;
  let pendingInitialScroll = false;
  let pulseTimer = null;

  // Pointer drag / resize state
  let dragState = null;
  // Pinch zoom state
  const activePointers = new Map();
  let pinchState = null;

  // Floating drag ghost and live tooltip appended to body to avoid overflow clipping
  const ghostEl = document.createElement('div');
  ghostEl.className = 'drag-ghost';
  ghostEl.setAttribute('aria-hidden', 'true');
  document.body.appendChild(ghostEl);

  const liveBadgeEl = document.createElement('div');
  liveBadgeEl.className = 'xy-live-badge num';
  liveBadgeEl.setAttribute('aria-hidden', 'true');
  document.body.appendChild(liveBadgeEl);

  container.innerHTML = `
    <div class="xy-workspace" data-el="workspace">
      <div class="xy-toolbar">
        <button type="button" class="xy-back-btn" data-act="backCampus" aria-label="返回校园地图">‹ 校园</button>
        <div class="xy-seg" role="tablist" aria-label="视图切换">
          <button type="button" role="tab" class="xy-seg-btn is-active" data-mode="week" aria-selected="true">七天总览</button>
          <button type="button" role="tab" class="xy-seg-btn" data-mode="day" aria-selected="false">单日放大</button>
        </div>
        <div class="xy-status-pill num" data-el="statusPill"></div>
        <div class="xy-zoom-ctrl" role="group" aria-label="纵轴刻度缩放">
          <button type="button" class="xy-zoom-btn" data-zoom="out" aria-label="缩小纵轴刻度">−</button>
          <span class="xy-zoom-label num" data-el="zoomLabel">45分</span>
          <button type="button" class="xy-zoom-btn" data-zoom="in" aria-label="放大纵轴刻度">+</button>
        </div>
      </div>

      <div class="xy-tray" aria-label="事件卡片库（长按拖动到下方坐标表）">
        <div class="xy-tray-row xy-tray-row--courses">
          ${COURSE_TEMPLATES.map(
            (t) => `
              <button
                type="button"
                class="xy-tpl-card ${t.cls}"
                data-tpl="${t.id}"
                aria-label="拖动${t.label}卡到坐标表，默认${formatDurationLabel(t.defaultDuration)}"
              >
                <span class="xy-tpl-name">${t.label}</span>
              </button>
            `
          ).join('')}
        </div>
        <div class="xy-tray-row xy-tray-row--rest">
          ${REST_TEMPLATES.map(
            (t) => `
              <button
                type="button"
                class="xy-tpl-card ${t.cls} is-rest"
                data-tpl="${t.id}"
                aria-label="拖动${t.label}卡到坐标表，默认${formatDurationLabel(t.defaultDuration)}"
              >
                <span class="xy-tpl-name">${t.label}</span>
              </button>
            `
          ).join('')}
          <div class="xy-tray-hint">拖入排课 · 拉底边改时长</div>
        </div>
      </div>

      <div class="xy-day-tabs" data-el="dayTabs" hidden aria-label="选择放大日期">
        ${DAY_SHORT_LABELS.map(
          (lbl, d) => `
            <button
              type="button"
              class="xy-day-tab ${d === activeDay ? 'is-active' : ''}"
              data-select-day="${d}"
              aria-pressed="${d === activeDay}"
              aria-label="${DAY_LABELS[d]}"
            >${lbl}</button>
          `
        ).join('')}
      </div>

      <div class="xy-grid-wrap" data-el="gridWrap">
        <div class="xy-grid-header" data-el="gridHeader"></div>
        <div class="xy-grid-scroll" data-el="gridScroll">
          <div class="xy-grid-canvas" data-el="gridCanvas">
            <div class="xy-ruler" data-el="ruler" aria-hidden="true"></div>
            <div class="xy-plot" data-el="plot">
              <div class="xy-night-band" data-el="nightBand" aria-hidden="true">
                <span class="xy-night-tag">凌晨夜班 ×1.8</span>
              </div>
              <div class="xy-grid-lines" data-el="gridLines" aria-hidden="true"></div>
              <div class="xy-drop-preview" data-el="dropPreview" hidden aria-hidden="true"></div>
              <div class="xy-cards-layer" data-el="cardsLayer"></div>
            </div>
          </div>
        </div>
      </div>

      <div class="xy-bottom-actions" role="group" aria-label="整周与清空操作">
        <button type="button" class="xy-act-btn" data-act="copyWeek">复制整周</button>
        <button type="button" class="xy-act-btn" data-act="copyDays">复制指定天</button>
        <button type="button" class="xy-act-btn is-danger" data-act="clear">清空</button>
      </div>
    </div>
  `;

  const workspaceEl = container.querySelector('[data-el="workspace"]');
  const modeBtns = Array.from(container.querySelectorAll('[data-mode]'));
  const statusPillEl = container.querySelector('[data-el="statusPill"]');
  const zoomLabelEl = container.querySelector('[data-el="zoomLabel"]');
  const zoomBtns = Array.from(container.querySelectorAll('[data-zoom]'));
  const dayTabsEl = container.querySelector('[data-el="dayTabs"]');
  const dayTabBtns = Array.from(container.querySelectorAll('[data-select-day]'));
  const gridHeaderEl = container.querySelector('[data-el="gridHeader"]');
  const gridScrollEl = container.querySelector('[data-el="gridScroll"]');
  const gridCanvasEl = container.querySelector('[data-el="gridCanvas"]');
  const rulerEl = container.querySelector('[data-el="ruler"]');
  const plotEl = container.querySelector('[data-el="plot"]');
  const nightBandEl = container.querySelector('[data-el="nightBand"]');
  const gridLinesEl = container.querySelector('[data-el="gridLines"]');
  const dropPreviewEl = container.querySelector('[data-el="dropPreview"]');
  const cardsLayerEl = container.querySelector('[data-el="cardsLayer"]');

  function hideDragOverlays() {
    ghostEl.classList.remove('is-visible', 'is-delete');
    liveBadgeEl.classList.remove('is-visible', 'is-delete');
    dropPreviewEl.hidden = true;
  }

  function showGhost(label, cls, x, y, isDelete = false) {
    ghostEl.className = `drag-ghost ${cls} is-visible${isDelete ? ' is-delete' : ''}`;
    ghostEl.textContent = isDelete ? `松手删除` : label;
    ghostEl.style.transform = `translate3d(${Math.round(x - 34)}px, ${Math.round(y - 26)}px, 0)`;
  }

  function showLiveBadge(text, x, y, isDelete = false) {
    liveBadgeEl.textContent = text;
    liveBadgeEl.classList.toggle('is-visible', true);
    liveBadgeEl.classList.toggle('is-delete', isDelete);
    const clampedX = clamp(x, 86, window.innerWidth - 86);
    const clampedY = clamp(y - 54, 18, window.innerHeight - 36);
    liveBadgeEl.style.transform = `translate3d(${Math.round(clampedX)}px, ${Math.round(clampedY)}px, 0) translateX(-50%)`;
  }

  function updateStatusSummary() {
    const state = getState();
    const cards = getCards();
    const overlaps = findOverlappingCardIds(cards);
    const daySlots = state.timetable[activeDay] ?? Array(24).fill('empty');
    const stats = analyzeDayTimetable(daySlots);
    const teacherDaily = getPolicy(state.modules.curriculum)?.dailyCostCny ?? 850;
    const night = calcNightShiftExtraCost(stats.midnightClassCount, teacherDaily, state.students / 100);

    const dayName = DAY_LABELS[activeDay];
    let text = `${dayName} 数${stats.mathCount}·课${stats.totalClasses}`;
    let danger = false;
    if (stats.midnightClassCount > 0) {
      text = `夜班+¥${night.totalExtra}`;
      danger = true;
    } else if (stats.hasSingleSubjectOverload) {
      text = `${dayName} 单科≥8节`;
      danger = true;
    } else if (overlaps.size > 0) {
      text = `重叠${Math.ceil(overlaps.size / 2)}处·照常`;
      danger = true;
    }
    statusPillEl.textContent = text;
    statusPillEl.classList.toggle('is-danger', danger);
  }

  function renderHeader() {
    if (viewMode === 'day') {
      gridHeaderEl.hidden = true;
      gridHeaderEl.className = 'xy-grid-header is-day-mode';
      gridHeaderEl.innerHTML = '';
      return;
    }

    gridHeaderEl.hidden = false;
    gridHeaderEl.className = 'xy-grid-header';
    gridHeaderEl.innerHTML = `
      <div class="xy-axis-corner">时刻</div>
      <div class="xy-header-days">
        ${DAY_SHORT_LABELS.map(
          (lbl, d) => `
            <button
              type="button"
              class="xy-head-day-btn ${d === activeDay ? 'is-active' : ''}"
              data-head-day="${d}"
              aria-label="选中${DAY_LABELS[d]}"
            >${lbl}</button>
          `
        ).join('')}
      </div>
    `;
    gridHeaderEl.querySelectorAll('[data-head-day]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeDay = Number(btn.dataset.headDay);
        renderAll({ preserveScroll: true });
      });
    });
  }

  function renderRulerAndLines() {
    const totalH = Math.round(MINUTES_PER_DAY * pxPerMin);
    const minorVisible = shouldShowMinorTicks(pxPerMin);
    const tickMode = minorVisible ? '1m' : '45m';

    gridCanvasEl.style.height = `${totalH}px`;
    gridCanvasEl.dataset.tickMode = tickMode;
    gridCanvasEl.dataset.pxPerMin = pxPerMin.toFixed(2);
    zoomLabelEl.textContent = minorVisible ? '1分' : '45分';

    nightBandEl.style.top = '0px';
    nightBandEl.style.height = `${Math.round(minutesToY(360, pxPerMin))}px`;

    // Minor 1-minute ticks via repeating linear-gradient when zoomed in
    if (minorVisible) {
      const m1 = pxPerMin.toFixed(3);
      const m5 = (pxPerMin * 5).toFixed(3);
      const m15 = (pxPerMin * 15).toFixed(3);
      rulerEl.style.backgroundImage = [
        `repeating-linear-gradient(to bottom, rgba(35,35,32,0.18) 0, rgba(35,35,32,0.18) 1px, transparent 1px, transparent ${m1}px)`,
        `repeating-linear-gradient(to bottom, rgba(35,35,32,0.34) 0, rgba(35,35,32,0.34) 1px, transparent 1px, transparent ${m5}px)`,
        `repeating-linear-gradient(to bottom, rgba(35,35,32,0.52) 0, rgba(35,35,32,0.52) 1px, transparent 1px, transparent ${m15}px)`,
      ].join(', ');
      rulerEl.style.backgroundSize = '6px 100%, 10px 100%, 14px 100%';
      rulerEl.style.backgroundPosition = 'right 0, right 0, right 0';
      rulerEl.style.backgroundRepeat = 'no-repeat';
    } else {
      rulerEl.style.backgroundImage = 'none';
    }

    // Major 45-minute ticks (32 intervals across 24h)
    const majors = getMajorTicks();
    const labelEvery = minorVisible ? 1 : pxPerMin >= 1.1 ? 2 : 4;
    const rulerFragments = [];
    const lineFragments = [];

    majors.forEach((m, idx) => {
      const y = Math.round(minutesToY(m, pxPerMin));
      const isHour3 = m % 180 === 0;
      const isLast = idx === majors.length - 1;
      const showLabel = idx % labelEvery === 0 && !isLast;
      const yStyle = isLast ? `${totalH - 1}px` : `${y}px`;
      const lblTop = isLast ? 'top:-12px;' : '';

      rulerFragments.push(
        `<div class="xy-major-tick ${isHour3 ? 'is-strong' : ''}" style="top:${yStyle}" data-min="${m}">${
          showLabel ? `<span class="xy-tick-label num" style="${lblTop}">${formatMinutes(m)}</span>` : ''
        }</div>`
      );
      lineFragments.push(
        `<div class="xy-h-line ${isHour3 ? 'is-strong' : ''}" style="top:${yStyle}"></div>`
      );
    });

    // Vertical X-axis day lines
    if (viewMode === 'week') {
      for (let d = 0; d < DAYS_COUNT; d++) {
        const pct = (d / DAYS_COUNT) * 100;
        const activeCls = d === activeDay ? ' is-active-col' : '';
        lineFragments.push(
          `<div class="xy-v-line${activeCls}" style="left:${pct.toFixed(4)}%;width:${(100 / DAYS_COUNT).toFixed(4)}%"></div>`
        );
      }
    } else {
      lineFragments.push('<div class="xy-v-line is-active-col" style="left:0;width:100%"></div>');
    }

    rulerEl.innerHTML = rulerFragments.join('');
    gridLinesEl.innerHTML = lineFragments.join('');
  }

  // Sticky card label needs offset below the scroll container top edge; ensure
  // cardsLayer is positioned inside xy-plot whose parent scrolls.
  function renderCards() {
    const allCards = getCards();
    const overlaps = findOverlappingCardIds(allCards);
    const visible = viewMode === 'day' ? allCards.filter((c) => c.day === activeDay) : allCards;

    cardsLayerEl.innerHTML = visible
      .map((card) => {
        const tpl = CARD_TEMPLATE_MAP.get(card.type) ?? CARD_TEMPLATE_MAP.get('study');
        const top = minutesToY(card.startMin, pxPerMin);
        const rawH = card.durationMin * pxPerMin;
        const height = Math.max(22, rawH);
        const isOverlap = overlaps.has(card.id);
        const isCompact = height < 36;
        const isShort = height < 44;
        const isTall = height >= 88;
        const isTight = viewMode === 'week';

        const leftPct = viewMode === 'day' ? 1 : (card.day / DAYS_COUNT) * 100 + 0.25;
        const widthPct = viewMode === 'day' ? 98 : 100 / DAYS_COUNT - 0.5;
        const timeRange = `${formatMinutes(card.startMin)}–${formatMinutes(card.startMin + card.durationMin)}`;
        const durLabel = formatDurationLabel(card.durationMin);
        const weekDurLabel = formatCompactDurationLabel(card.durationMin);
        const isMidnightClass = card.startMin < 360 && tpl.engineSubject !== 'sleep' && tpl.engineSubject !== 'empty';
        const showMeta = !isCompact && (!isTight || height >= 52);

        return `
          <div
            class="xy-card ${tpl.cls}${isOverlap ? ' is-overlap' : ''}${isCompact ? ' is-compact' : ''}${isShort ? ' is-short' : ''}${isTall ? ' is-tall' : ''}${isTight ? ' is-week-card' : ''}${isMidnightClass ? ' is-night' : ''}"
            data-card-id="${card.id}"
            data-day="${card.day}"
            data-start="${card.startMin}"
            data-dur="${card.durationMin}"
            data-type="${card.type}"
            style="top:${top.toFixed(1)}px;height:${height.toFixed(1)}px;left:${leftPct.toFixed(3)}%;width:${widthPct.toFixed(3)}%;"
            role="button"
            tabindex="0"
            aria-label="${DAY_LABELS[card.day]} ${tpl.label} ${timeRange}（${durLabel}）${isOverlap ? '，存在时间重叠' : ''}"
          >
            <div class="xy-card-body">
              <span class="xy-card-name">${tpl.label}</span>
              ${
                showMeta
                  ? `<span class="xy-card-meta num">${viewMode === 'day' ? `${timeRange} · ${durLabel}` : weekDurLabel}</span>`
                  : ''
              }
            </div>
            <div
              class="xy-resize-handle"
              data-resize-id="${card.id}"
              role="separator"
              aria-label="上下拖动调整${tpl.label}时长"
            >
              <span class="xy-resize-grip" aria-hidden="true"></span>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderAll({ preserveScroll = true } = {}) {
    const prevCenterMin = preserveScroll
      ? (gridScrollEl.scrollTop + gridScrollEl.clientHeight * 0.5) / Math.max(0.0001, pxPerMin)
      : 360;

    for (const btn of modeBtns) {
      const active = btn.dataset.mode === viewMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    }

    dayTabsEl.hidden = viewMode !== 'day';
    for (const btn of dayTabBtns) {
      const d = Number(btn.dataset.selectDay);
      btn.classList.toggle('is-active', d === activeDay);
      btn.setAttribute('aria-pressed', String(d === activeDay));
    }

    renderHeader();
    renderRulerAndLines();
    renderCards();
    updateStatusSummary();

    if (!initialScrollDone) {
      // Position viewport so morning 06:00 is right at the top (00:00-06:00 above by scrolling up)
      gridScrollEl.scrollTop = Math.round(minutesToY(360, pxPerMin));
      initialScrollDone = true;
    } else if (preserveScroll) {
      const targetScroll = prevCenterMin * pxPerMin - gridScrollEl.clientHeight * 0.5;
      gridScrollEl.scrollTop = Math.max(0, Math.round(targetScroll));
    }
  }

  function setZoom(nextPxPerMin, anchorMin = null) {
    const clamped = clamp(Number(nextPxPerMin) || DEFAULT_WEEK_PX_PER_MIN, MIN_PX_PER_MIN, MAX_PX_PER_MIN);
    const centerMin =
      anchorMin !== null
        ? anchorMin
        : (gridScrollEl.scrollTop + gridScrollEl.clientHeight * 0.5) / Math.max(0.0001, pxPerMin);
    pxPerMin = clamped;
    if (viewMode === 'week') lastWeekZoom = clamped;
    else lastDayZoom = clamped;
    renderRulerAndLines();
    renderCards();
    gridScrollEl.scrollTop = Math.max(0, Math.round(centerMin * pxPerMin - gridScrollEl.clientHeight * 0.5));
  }

  function setViewMode(mode, day = activeDay) {
    const nextMode = mode === 'day' ? 'day' : 'week';
    const nextDay = clamp(Math.floor(Number(day) || 0), 0, DAYS_COUNT - 1);
    const centerMin =
      (gridScrollEl.scrollTop + gridScrollEl.clientHeight * 0.4) / Math.max(0.0001, pxPerMin);
    viewMode = nextMode;
    activeDay = nextDay;
    pxPerMin = viewMode === 'day' ? lastDayZoom : lastWeekZoom;
    renderAll({ preserveScroll: false });
    gridScrollEl.scrollTop = Math.max(0, Math.round(centerMin * pxPerMin - gridScrollEl.clientHeight * 0.3));
  }

  function mapClientToGrid(clientX, clientY) {
    const scrollRect = gridScrollEl.getBoundingClientRect();
    const plotRect = plotEl.getBoundingClientRect();
    const inside =
      clientX >= scrollRect.left - 12 &&
      clientX <= scrollRect.right + 12 &&
      clientY >= scrollRect.top - 8 &&
      clientY <= scrollRect.bottom + 8;

    const relX = clientX - plotRect.left;
    const relY = clientY - plotRect.top;
    const day = xToDay(relX, plotRect.width, viewMode, activeDay);
    const startMin = yToMinutes(relY, pxPerMin, 1);
    return { inside, day, startMin, plotRect, scrollRect };
  }

  function autoScrollIfNeeded(clientX, clientY, { allowTopEdge = true, allowBottomEdge = true } = {}) {
    const delta = computeAutoScrollDelta({
      clientX,
      clientY,
      rect: gridScrollEl.getBoundingClientRect(),
      edgePx: AUTO_SCROLL_EDGE_PX,
      stepPx: AUTO_SCROLL_STEP_PX,
      allowTopEdge,
      allowBottomEdge,
    });
    if (delta === 0) return;
    const maxScroll = Math.max(0, gridScrollEl.scrollHeight - gridScrollEl.clientHeight);
    gridScrollEl.scrollTop = clamp(gridScrollEl.scrollTop + delta, 0, maxScroll);
  }

  function showDropPreview(day, startMin, durationMin, cls) {
    const maxStart = Math.max(0, MINUTES_PER_DAY - durationMin);
    const safeStart = clamp(startMin, 0, maxStart);
    const top = minutesToY(safeStart, pxPerMin);
    const height = Math.max(20, durationMin * pxPerMin);
    const leftPct = viewMode === 'day' ? 1 : (day / DAYS_COUNT) * 100 + 0.25;
    const widthPct = viewMode === 'day' ? 98 : 100 / DAYS_COUNT - 0.5;
    dropPreviewEl.hidden = false;
    dropPreviewEl.className = `xy-drop-preview ${cls}`;
    dropPreviewEl.style.top = `${top.toFixed(1)}px`;
    dropPreviewEl.style.height = `${height.toFixed(1)}px`;
    dropPreviewEl.style.left = `${leftPct.toFixed(3)}%`;
    dropPreviewEl.style.width = `${widthPct.toFixed(3)}%`;
  }

  function openCardEditorSheet(cardId) {
    if (!sheet) return;
    const card = getCards().find((c) => c.id === cardId);
    if (!card) return;
    const tpl = CARD_TEMPLATE_MAP.get(card.type) ?? CARD_TEMPLATE_MAP.get('study');
    let curDur = card.durationMin;
    let curStart = card.startMin;

    const buildSummary = () =>
      `${DAY_LABELS[card.day]} ${formatMinutes(curStart)}–${formatMinutes(curStart + curDur)}（${formatDurationLabel(curDur)}）`;

    const bodyHtml = `
      <div class="sheet-block-current num" data-el="editSummary">${buildSummary()}</div>
      <div class="xy-edit-steppers">
        <div class="xy-edit-label">微调时长（1 分钟精度，最短 15 分钟）</div>
        <div class="xy-step-row">
          <button type="button" class="xy-step-btn" data-d="-15">−15分</button>
          <button type="button" class="xy-step-btn" data-d="-1">−1分</button>
          <button type="button" class="xy-step-btn" data-d="1">+1分</button>
          <button type="button" class="xy-step-btn" data-d="15">+15分</button>
        </div>
      </div>
      <div class="xy-edit-label">更换为其他课程 / 休息</div>
      <div class="xy-type-grid">
        ${CARD_TEMPLATES.map(
          (t) => `
            <button
              type="button"
              class="xy-type-btn ${t.cls}${t.id === card.type ? ' is-active' : ''}"
              data-change-type="${t.id}"
            >${t.label}</button>
          `
        ).join('')}
      </div>
      <div class="sheet-action-stack">
        <button type="button" class="btn-seal sheet-primary-btn" data-act="saveDur">保存时长</button>
        <button type="button" class="btn-danger-outline sheet-cancel-btn" data-act="delCard">删除这张卡片</button>
      </div>
    `;

    sheet.open({
      title: `编辑卡片 · ${tpl.label}`,
      subtitle: '也可在坐标表中长按拖动换时段，或拉底边改时长',
      bodyHtml,
      dismissible: true,
      onMount(bodyEl, { close }) {
        const sumEl = bodyEl.querySelector('[data-el="editSummary"]');
        bodyEl.querySelectorAll('[data-d]').forEach((btn) => {
          btn.addEventListener('click', () => {
            curDur = snapDurationMinutes(curDur + Number(btn.dataset.d), curStart);
            sumEl.textContent = buildSummary();
          });
        });
        bodyEl.querySelectorAll('[data-change-type]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const nextType = btn.dataset.changeType;
            let nextCards = updateCardType(getCards(), cardId, nextType);
            nextCards = resizeCard(nextCards, cardId, curDur);
            close();
            onCardsChange(nextCards, { addChurn: false });
          });
        });
        bodyEl.querySelector('[data-act="saveDur"]').addEventListener('click', () => {
          const nextCards = resizeCard(getCards(), cardId, curDur);
          close();
          onCardsChange(nextCards, { addChurn: false });
        });
        bodyEl.querySelector('[data-act="delCard"]').addEventListener('click', () => {
          const nextCards = removeCard(getCards(), cardId);
          close();
          onCardsChange(nextCards, { addChurn: false });
        });
      },
    });
  }

  function openCopyWeekSheet() {
    if (!sheet) return;
    const srcLabel = DAY_LABELS[activeDay];
    sheet.open({
      title: '复制到整周',
      subtitle: `来源：${srcLabel}`,
      bodyHtml: `
        <p class="sheet-copy-lead">把「<strong>${srcLabel}</strong>」的全部卡片覆盖到周一至周日（7 天完全一致）。</p>
        <div class="sheet-action-stack">
          <button type="button" class="btn-seal sheet-primary-btn" data-act="ok">确认复制到整周</button>
          <button type="button" class="btn-plain sheet-cancel-btn" data-act="cancel">取消</button>
        </div>
      `,
      dismissible: true,
      onMount(bodyEl, { close }) {
        bodyEl.querySelector('[data-act="ok"]').addEventListener('click', () => {
          close();
          onCardsChange(copyDayCardsToWeek(getCards(), activeDay), { addChurn: true });
        });
        bodyEl.querySelector('[data-act="cancel"]').addEventListener('click', close);
      },
    });
  }

  function openCopyDaysSheet() {
    if (!sheet) return;
    pickedTargets.delete(activeDay);
    const buildBody = () => `
      <p class="sheet-copy-lead">把「<strong>${DAY_LABELS[activeDay]}</strong>」的卡片复制到：</p>
      <div class="sheet-day-pick-grid">
        ${DAY_LABELS.map((lbl, i) => {
          const isSrc = i === activeDay;
          const active = !isSrc && pickedTargets.has(i);
          return `
            <button
              type="button"
              class="sheet-day-chip ${active ? 'is-selected' : ''}"
              data-pick-day="${i}"
              ${isSrc ? 'disabled' : ''}
            >${lbl}</button>
          `;
        }).join('')}
      </div>
      <div class="sheet-quick-select">
        <button type="button" class="sheet-ghost-btn" data-quick="workdays">全选工作日</button>
        <button type="button" class="sheet-ghost-btn" data-quick="weekend">全选周末</button>
      </div>
      <div class="sheet-action-stack">
        <button type="button" class="btn-seal sheet-primary-btn" data-act="ok">确认复制</button>
        <button type="button" class="btn-plain sheet-cancel-btn" data-act="cancel">取消</button>
      </div>
    `;
    sheet.open({
      title: '复制到指定天',
      subtitle: `来源：${DAY_LABELS[activeDay]}`,
      bodyHtml: buildBody(),
      dismissible: true,
      onMount(bodyEl, { close }) {
        const bind = () => {
          bodyEl.querySelectorAll('[data-pick-day]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const d = Number(btn.dataset.pickDay);
              if (pickedTargets.has(d)) pickedTargets.delete(d);
              else pickedTargets.add(d);
              btn.classList.toggle('is-selected', pickedTargets.has(d));
            });
          });
          bodyEl.querySelector('[data-quick="workdays"]').addEventListener('click', () => {
            pickedTargets = new Set([0, 1, 2, 3, 4].filter((d) => d !== activeDay));
            bodyEl.innerHTML = buildBody();
            bind();
          });
          bodyEl.querySelector('[data-quick="weekend"]').addEventListener('click', () => {
            pickedTargets = new Set([5, 6].filter((d) => d !== activeDay));
            bodyEl.innerHTML = buildBody();
            bind();
          });
          bodyEl.querySelector('[data-act="ok"]').addEventListener('click', () => {
            const targets = [...pickedTargets].filter((d) => d !== activeDay);
            close();
            if (targets.length > 0) {
              onCardsChange(copyDayCardsToDays(getCards(), activeDay, targets), { addChurn: true });
            }
          });
          bodyEl.querySelector('[data-act="cancel"]').addEventListener('click', close);
        };
        bind();
      },
    });
  }

  function openClearSheet() {
    if (!sheet) return;
    const srcLabel = DAY_LABELS[activeDay];
    sheet.open({
      title: '清空作息表',
      subtitle: '清空后仍可随时从上方卡片库拖入新卡片',
      bodyHtml: `
        <div class="sheet-action-stack">
          <button type="button" class="btn-seal sheet-primary-btn" data-act="clearDay">清空${srcLabel}卡片</button>
          <button type="button" class="btn-danger-outline sheet-cancel-btn" data-act="clearAll">清空整周全部卡片</button>
          <button type="button" class="btn-plain sheet-cancel-btn" data-act="cancel">取消</button>
        </div>
      `,
      dismissible: true,
      onMount(bodyEl, { close }) {
        bodyEl.querySelector('[data-act="clearDay"]').addEventListener('click', () => {
          close();
          onCardsChange(clearDayCards(getCards(), activeDay), { addChurn: true });
        });
        bodyEl.querySelector('[data-act="clearAll"]').addEventListener('click', () => {
          close();
          onCardsChange(clearAllCards(), { addChurn: true });
        });
        bodyEl.querySelector('[data-act="cancel"]').addEventListener('click', close);
      },
    });
  }

  // Global pointer handlers for drag / resize
  function onWindowPointerMove(e) {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    e.preventDefault();

    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    const dist = Math.hypot(dx, dy);

    if (dragState.kind === 'template') {
      const sr = gridScrollEl.getBoundingClientRect();
      if (
        e.clientX >= sr.left &&
        e.clientX <= sr.right &&
        e.clientY >= sr.top + AUTO_SCROLL_EDGE_PX &&
        e.clientY <= sr.bottom - AUTO_SCROLL_EDGE_PX
      ) {
        dragState.enteredGridInterior = true;
      }
      autoScrollIfNeeded(e.clientX, e.clientY, {
        allowTopEdge: dragState.enteredGridInterior,
        allowBottomEdge: true,
      });
      const mapped = mapClientToGrid(e.clientX, e.clientY);
      const tpl = CARD_TEMPLATE_MAP.get(dragState.type);
      showGhost(tpl.label, tpl.cls, e.clientX, e.clientY, false);
      if (mapped.inside) {
        const startMin = clamp(mapped.startMin, 0, MINUTES_PER_DAY - dragState.durationMin);
        dragState.targetDay = mapped.day;
        dragState.targetStart = startMin;
        dragState.inside = true;
        showDropPreview(mapped.day, startMin, dragState.durationMin, tpl.cls);
        showLiveBadge(
          `${DAY_LABELS[mapped.day]} ${formatMinutes(startMin)}–${formatMinutes(startMin + dragState.durationMin)} · ${formatDurationLabel(dragState.durationMin)}`,
          e.clientX,
          e.clientY,
          false
        );
      } else {
        dragState.inside = false;
        dropPreviewEl.hidden = true;
        showLiveBadge('拖到下方坐标表松手放置', e.clientX, e.clientY, false);
      }
      return;
    }

    if (dragState.kind === 'move') {
      if (!dragState.started && dist <= DRAG_CLICK_THRESHOLD_PX) return;
      if (!dragState.started) {
        dragState.started = true;
        dragState.cardEl?.classList.add('is-dragging');
      }
      autoScrollIfNeeded(e.clientX, e.clientY);
      const mapped = mapClientToGrid(e.clientX, e.clientY);
      const tpl = CARD_TEMPLATE_MAP.get(dragState.type);
      if (mapped.inside) {
        const desiredStart = mapped.startMin - dragState.grabOffsetMin;
        const startMin = clamp(desiredStart, 0, MINUTES_PER_DAY - dragState.durationMin);
        dragState.targetDay = mapped.day;
        dragState.targetStart = startMin;
        dragState.inside = true;
        showGhost(tpl.label, tpl.cls, e.clientX, e.clientY, false);
        showDropPreview(mapped.day, startMin, dragState.durationMin, tpl.cls);
        showLiveBadge(
          `${DAY_LABELS[mapped.day]} ${formatMinutes(startMin)}–${formatMinutes(startMin + dragState.durationMin)}`,
          e.clientX,
          e.clientY,
          false
        );
      } else {
        dragState.inside = false;
        dropPreviewEl.hidden = true;
        showGhost(tpl.label, tpl.cls, e.clientX, e.clientY, true);
        showLiveBadge('松手删除该卡片', e.clientX, e.clientY, true);
      }
      return;
    }

    if (dragState.kind === 'resize') {
      autoScrollIfNeeded(e.clientX, e.clientY);
      const effectiveDy = (e.clientY - dragState.startY) + (gridScrollEl.scrollTop - dragState.origScrollTop);
      const deltaMin = effectiveDy / Math.max(0.0001, pxPerMin);
      const nextDur = snapDurationMinutes(dragState.origDuration + deltaMin, dragState.origStart, 1);
      dragState.targetDuration = nextDur;
      if (dragState.cardEl) {
        const visualH = Math.max(22, nextDur * pxPerMin);
        dragState.cardEl.style.height = `${visualH.toFixed(1)}px`;
        const metaEl = dragState.cardEl.querySelector('.xy-card-meta');
        if (metaEl) {
          const rangeText = `${formatMinutes(dragState.origStart)}–${formatMinutes(dragState.origStart + nextDur)}`;
          metaEl.textContent = viewMode === 'day'
            ? `${rangeText} · ${formatDurationLabel(nextDur)}`
            : formatCompactDurationLabel(nextDur);
        }
      }
      showLiveBadge(
        `${formatDurationLabel(nextDur)} · ${formatMinutes(dragState.origStart)}–${formatMinutes(dragState.origStart + nextDur)}`,
        e.clientX,
        e.clientY,
        false
      );
    }
  }

  function finishDrag(e, cancelled = false) {
    if (!dragState || (e && e.pointerId !== dragState.pointerId)) return;
    const ds = dragState;
    dragState = null;
    window.removeEventListener('pointermove', onWindowPointerMove);
    window.removeEventListener('pointerup', onWindowPointerUp);
    window.removeEventListener('pointercancel', onWindowPointerCancel);
    hideDragOverlays();

    if (ds.cardEl) {
      ds.cardEl.classList.remove('is-dragging', 'is-resizing');
    }

    if (cancelled) {
      renderCards();
      return;
    }

    if (ds.kind === 'template') {
      if (ds.inside) {
        const nextCards = addCard(getCards(), {
          day: ds.targetDay,
          type: ds.type,
          startMin: ds.targetStart,
          durationMin: ds.durationMin,
        });
        activeDay = ds.targetDay;
        onCardsChange(nextCards, { addChurn: false });
      }
      return;
    }

    if (ds.kind === 'move') {
      if (!ds.started) {
        openCardEditorSheet(ds.cardId);
        return;
      }
      if (!ds.inside) {
        const nextCards = removeCard(getCards(), ds.cardId);
        onCardsChange(nextCards, { addChurn: false });
      } else {
        const nextCards = moveCard(getCards(), ds.cardId, {
          day: ds.targetDay,
          startMin: ds.targetStart,
        });
        activeDay = ds.targetDay;
        onCardsChange(nextCards, { addChurn: false });
      }
      return;
    }

    if (ds.kind === 'resize') {
      const nextCards = resizeCard(getCards(), ds.cardId, ds.targetDuration);
      onCardsChange(nextCards, { addChurn: false });
    }
  }

  function onWindowPointerUp(e) {
    finishDrag(e, false);
  }

  function onWindowPointerCancel(e) {
    finishDrag(e, true);
  }

  function startGlobalDragListeners() {
    window.addEventListener('pointermove', onWindowPointerMove, { passive: false });
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerCancel);
  }

  // Template tray drag start
  container.querySelectorAll('[data-tpl]').forEach((btn) => {
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const type = btn.dataset.tpl;
      const tpl = CARD_TEMPLATE_MAP.get(type);
      if (!tpl) return;
      e.preventDefault();
      try {
        btn.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore synthetic event capture errors
      }
      dragState = {
        kind: 'template',
        pointerId: e.pointerId,
        type,
        durationMin: tpl.defaultDuration,
        startX: e.clientX,
        startY: e.clientY,
        inside: false,
        enteredGridInterior: false,
        targetDay: activeDay,
        targetStart: 480,
      };
      showGhost(tpl.label, tpl.cls, e.clientX, e.clientY, false);
      showLiveBadge(`拖入下表：${tpl.label}（${formatDurationLabel(tpl.defaultDuration)}）`, e.clientX, e.clientY, false);
      startGlobalDragListeners();
    });
  });

  // Delegated card drag / resize inside plot
  cardsLayerEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const handle = e.target.closest('.xy-resize-handle');
    if (handle) {
      const cardId = handle.dataset.resizeId;
      const card = getCards().find((c) => c.id === cardId);
      const cardEl = handle.closest('.xy-card');
      if (!card || !cardEl) return;
      e.preventDefault();
      e.stopPropagation();
      try {
        handle.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore synthetic capture error
      }
      cardEl.classList.add('is-resizing');
      dragState = {
        kind: 'resize',
        pointerId: e.pointerId,
        cardId,
        cardEl,
        startX: e.clientX,
        startY: e.clientY,
        origScrollTop: gridScrollEl.scrollTop,
        origStart: card.startMin,
        origDuration: card.durationMin,
        targetDuration: card.durationMin,
      };
      showLiveBadge(
        `${formatDurationLabel(card.durationMin)} · ${formatMinutes(card.startMin)}–${formatMinutes(card.startMin + card.durationMin)}`,
        e.clientX,
        e.clientY,
        false
      );
      startGlobalDragListeners();
      return;
    }

    const cardEl = e.target.closest('.xy-card');
    if (!cardEl) return;
    const cardId = cardEl.dataset.cardId;
    const card = getCards().find((c) => c.id === cardId);
    if (!card) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      cardEl.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic capture error
    }
    const mapped = mapClientToGrid(e.clientX, e.clientY);
    dragState = {
      kind: 'move',
      pointerId: e.pointerId,
      cardId,
      cardEl,
      type: card.type,
      durationMin: card.durationMin,
      startX: e.clientX,
      startY: e.clientY,
      grabOffsetMin: clamp(mapped.startMin - card.startMin, 0, card.durationMin),
      started: false,
      inside: true,
      targetDay: card.day,
      targetStart: card.startMin,
    };
    startGlobalDragListeners();
  });

  // Two-finger pinch zoom on gridScrollEl (does not interfere with 1-finger scroll)
  function onScrollPointerDown(e) {
    if (e.target.closest('.xy-card') || e.target.closest('.xy-resize-handle')) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 2) {
      const pts = [...activePointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midY = (pts[0].y + pts[1].y) * 0.5;
      const scrollRect = gridScrollEl.getBoundingClientRect();
      const anchorMin = (gridScrollEl.scrollTop + (midY - scrollRect.top)) / Math.max(0.0001, pxPerMin);
      pinchState = { startDist: Math.max(12, dist), startZoom: pxPerMin, anchorMin };
    }
  }

  function onScrollPointerMove(e) {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 2 && pinchState) {
      const pts = [...activePointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const scale = dist / pinchState.startDist;
      setZoom(pinchState.startZoom * scale, pinchState.anchorMin);
    }
  }

  function onScrollPointerEnd(e) {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) pinchState = null;
  }

  gridScrollEl.addEventListener('pointerdown', onScrollPointerDown);
  gridScrollEl.addEventListener('pointermove', onScrollPointerMove);
  gridScrollEl.addEventListener('pointerup', onScrollPointerEnd);
  gridScrollEl.addEventListener('pointercancel', onScrollPointerEnd);

  // Back to campus map
  container.querySelector('[data-act="backCampus"]').addEventListener('click', () => {
    if (typeof onBackToCampus === 'function') onBackToCampus();
  });

  // Mode toggle
  modeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      setViewMode(btn.dataset.mode, activeDay);
    });
  });

  // Day selector tabs in single-day view
  dayTabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeDay = Number(btn.dataset.selectDay);
      renderAll({ preserveScroll: true });
    });
  });

  // Zoom +/- controls
  zoomBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const dir = btn.dataset.zoom;
      if (dir === 'in') {
        const next = pxPerMin < 1.2 ? 1.85 : Math.min(MAX_PX_PER_MIN, pxPerMin + 0.55);
        setZoom(next);
      } else {
        const next = pxPerMin > 1.8 ? 1.15 : Math.max(MIN_PX_PER_MIN, pxPerMin - 0.25);
        setZoom(next);
      }
    });
  });

  // Bottom bulk actions
  container.querySelector('[data-act="copyWeek"]').addEventListener('click', openCopyWeekSheet);
  container.querySelector('[data-act="copyDays"]').addEventListener('click', openCopyDaysSheet);
  container.querySelector('[data-act="clear"]').addEventListener('click', openClearSheet);

  // Grid is hidden on the campus screen at mount, so a real scroll viewport only
  // exists once the timetable screen is shown for the first time.
  pendingInitialScroll = gridScrollEl.clientHeight === 0;
  renderAll({ preserveScroll: false });

  return {
    refresh() {
      renderCards();
      updateStatusSummary();
    },
    onShow() {
      renderAll({ preserveScroll: true });
      if (pendingInitialScroll) {
        pendingInitialScroll = false;
        gridScrollEl.scrollTop = Math.round(minutesToY(360, pxPerMin));
      }
    },
    setViewMode,
    setZoom,
    getViewInfo() {
      return {
        viewMode,
        activeDay,
        pxPerMin,
        tickMode: shouldShowMinorTicks(pxPerMin) ? '1m' : '45m',
        cardCount: getCards().length,
        minCardDuration: MIN_CARD_DURATION,
        majorTickMinutes: MAJOR_TICK_MINUTES,
      };
    },
    pulseFocus() {
      workspaceEl.classList.remove('is-focus-pulse');
      void workspaceEl.offsetWidth;
      workspaceEl.classList.add('is-focus-pulse');
      if (pulseTimer) clearTimeout(pulseTimer);
      pulseTimer = setTimeout(() => {
        workspaceEl.classList.remove('is-focus-pulse');
      }, 620);
    },
    destroy() {
      if (pulseTimer) clearTimeout(pulseTimer);
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerCancel);
      ghostEl.remove();
      liveBadgeEl.remove();
    },
  };
}
