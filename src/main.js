import { createInitialState, getPolicy } from './engine/state.js';
import { applyAction, stepDay } from './engine/sim.js';
import { analyzeDayTimetable, calcNightShiftExtraCost } from './engine/formulas.js';
import { getT2Events, triggerEventById } from './engine/events.js';
import { mountTopbar } from './ui/topbar.js';
import { mountScheduleGrid } from './ui/schedule-grid.js';
import { cardsFromTimetable, cardsToTimetable } from './ui/schedule-grid-model.js';
import { mountDanmaku } from './ui/danmaku.js';
import { mountModals, mountBottomSheet } from './ui/modals.js';
import { mountCampusCanvas } from './map/campus-canvas.js';

const SAVE_KEY = 'school-sim-web:autosave:v1';
const CARDS_SAVE_KEY = 'school-sim-web:cards:v1';
const SPEED_SECONDS_PER_DAY = { 0: Infinity, 1: 60, 2: 30, 4: 15 };

const STAGE_SHEETS = {
  facilities: {
    title: '厕所宿舍 · 下阶段开放（T3）',
    phase: 'T3 开放',
    body: '计划开放 2.5 倍建筑特写抽屉、冲水箱/隔板/洗手池与宿舍隔墙单件拆卖（含残值变现与缺失基础件 100% 原价补建）。当前仍按初始档位运行。',
  },
  canteen: {
    title: '食堂菜单 · 下阶段开放（T4）',
    phase: 'T4 开放',
    body: '计划开放馒头、米饭、咸菜、大锅素菜、炸鸡腿、纯冰块、奶茶、维生素片配方组合与 ¥600 差额账本结算。当前保持默认基础配方运行。',
  },
  security: {
    title: '手机与安检 · 下阶段开放（T5）',
    phase: 'T5 开放',
    body: '计划开放 P0/P2/P4 三档手机政策与两步门洞锚点部署 SEC1 金属安检门及课间排队拥堵模拟。当前保持现有政策运行。',
  },
};

function loadState() {
  try {
    const raw = window.localStorage.getItem(SAVE_KEY);
    if (!raw) return createInitialState(42);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.cash !== 'number' || !Array.isArray(parsed.timetable)) {
      return createInitialState(42);
    }
    return parsed;
  } catch {
    return createInitialState(42);
  }
}

function loadCards(fallbackTimetable) {
  try {
    const raw = window.localStorage.getItem(CARDS_SAVE_KEY);
    if (!raw) return cardsFromTimetable(fallbackTimetable);
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return cardsFromTimetable(fallbackTimetable);
    return parsed;
  } catch {
    return cardsFromTimetable(fallbackTimetable);
  }
}

function saveState(st) {
  try {
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(st));
  } catch {
    // Ignore storage quota or private mode failures.
  }
}

function saveCards(cards) {
  try {
    window.localStorage.setItem(CARDS_SAVE_KEY, JSON.stringify(cards));
  } catch {
    // Ignore storage quota or private mode failures.
  }
}

function estimateDailyNet(state) {
  const hw = {
    curriculum: getPolicy(state.modules.curriculum),
    classroom: getPolicy(state.modules.classroom),
    dormitory: getPolicy(state.modules.dormitory),
    toilet: getPolicy(state.modules.toilet),
    schedule: getPolicy(state.modules.schedule),
  };
  const pol = {
    density: getPolicy(state.policies.density),
    dormCheck: getPolicy(state.policies.dormCheck),
    toiletClean: getPolicy(state.policies.toiletClean),
    weekend: getPolicy(state.policies.weekend),
  };
  const day = state.day + 1;
  const isWeekend = day % 7 === 6 || day % 7 === 0;
  const scale = state.students / 100;
  const consumeBonus = state.satisfaction.school >= 70 ? 50 : 0;
  const income = 600 * scale + 400 + consumeBonus + (state.policies.mildRevenue ? 200 : 0);

  const dayIdx = (day - 1) % 7;
  const ttStats = analyzeDayTimetable(state.timetable[dayIdx]);
  const nightExtra = calcNightShiftExtraCost(
    ttStats.midnightClassCount,
    hw.curriculum.dailyCostCny,
    scale
  ).totalExtra;

  const expense =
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
    nightExtra;

  return income - expense;
}

function bootstrap() {
  let state = loadState();
  let scheduleCards = loadCards(state.timetable);
  let clockMinutes = 390; // 06:30
  let speed = 1;
  let speedBeforeModal = null;
  let hintTimer = null;

  const topbarEl = document.getElementById('topbar');
  const speedBarEl = document.getElementById('speed-bar');
  const canvasEl = document.getElementById('campus-canvas');
  const campusHintEl = document.getElementById('campus-hint');
  const danmakuEl = document.getElementById('danmaku');
  const panelEl = document.getElementById('panel-content');
  const sheetRootEl = document.getElementById('sheet-root');
  const modalRootEl = document.getElementById('modal-root');
  const shellEl = document.getElementById('app-shell');
  let screen = shellEl?.dataset.screen === 'timetable' ? 'timetable' : 'campus';

  const t2Events = getT2Events();
  const sheet = mountBottomSheet(sheetRootEl);

  function flashCampusHint(text) {
    if (!campusHintEl) return;
    campusHintEl.textContent = text;
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = setTimeout(() => {
      campusHintEl.textContent = '点击建筑直达操作';
    }, 2200);
  }

  const modals = mountModals(modalRootEl, {
    onQueueChange(isOpen) {
      if (isOpen) {
        sheet.close();
        if (speedBeforeModal === null) {
          speedBeforeModal = speed;
          speed = 0;
          syncTopbar();
        }
      } else if (speedBeforeModal !== null) {
        speed = speedBeforeModal;
        speedBeforeModal = null;
        syncTopbar();
      }
    },
    onDismissEvent(ev) {
      state = applyAction(state, { type: 'DISMISS_PENDING_EVENT', eventId: ev.id });
      saveState(state);
      syncTopbar();
    },
    onConfirmRestart() {
      try {
        window.localStorage.removeItem(SAVE_KEY);
        window.localStorage.removeItem(CARDS_SAVE_KEY);
      } catch {
        // Ignore storage errors.
      }
      state = createInitialState(42);
      scheduleCards = cardsFromTimetable(state.timetable);
      clockMinutes = 390;
      speed = 1;
      speedBeforeModal = null;
      saveState(state);
      saveCards(scheduleCards);
      scheduleGrid.refresh();
      syncTopbar();
      flashCampusHint('已重开第 1 天 · 作息表已重置');
    },
  });

  function openDocsArchiveSheet() {
    const history = [...(state.triggeredEvents ?? [])].reverse();
    sheet.open({
      title: '红头公文留档',
      subtitle: '县一中联考揭榜与视察将在 T6–T7 开放',
      bodyHtml: `
        <div class="doc-list">
          ${
            history.length === 0
              ? `<div class="doc-empty">暂无已触发的红头公文记录。推进几天或把卡片拖入凌晨 00–06 / 全天排数学可触发突发事项。</div>`
              : history
                  .map(
                    (ev, idx) => `
                  <button type="button" class="doc-entry" data-doc-idx="${idx}">
                    <div class="doc-entry-top">
                      <span class="doc-entry-title">${ev.id} · ${ev.name}</span>
                      <span class="doc-entry-day num">第 ${Math.max(1, ev.day)} 天</span>
                    </div>
                    <div class="doc-entry-meta num">资金 ${ev.effects.cash} · 满意度 ${ev.effects.satisfaction} · ${ev.category}</div>
                  </button>
                `
                  )
                  .join('')
          }
        </div>
      `,
      dismissible: true,
      onMount(bodyEl) {
        bodyEl.querySelectorAll('[data-doc-idx]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const ev = history[Number(btn.dataset.docIdx)];
            if (!ev) return;
            sheet.open({
              title: `${ev.id} · ${ev.name}`,
              subtitle: `第 ${Math.max(1, ev.day)} 天 · ${ev.category} · 已归档`,
              bodyHtml: `
                <p class="sheet-copy-lead">${ev.sampleCopy ?? ''}</p>
                <div class="detail-grid num">
                  <div class="detail-row"><span>资金变动</span><strong>${ev.effects.cash}</strong></div>
                  <div class="detail-row"><span>满意度变动</span><strong>${ev.effects.satisfaction}</strong></div>
                  <div class="detail-row"><span>学业变动</span><strong>${ev.effects.academics}</strong></div>
                  <div class="detail-row"><span>上级评价</span><strong>${ev.effects.supervisor}</strong></div>
                </div>
                <div class="sheet-action-stack">
                  <button type="button" class="btn-plain sheet-cancel-btn" data-act="backDocs">返回公文留档</button>
                </div>
              `,
              dismissible: true,
              onMount(innerEl) {
                innerEl.querySelector('[data-act="backDocs"]').addEventListener('click', () => {
                  openDocsArchiveSheet();
                });
              },
            });
          });
        });
      },
    });
  }

  function openStageSheet(stageKey) {
    const info = STAGE_SHEETS[stageKey] ?? STAGE_SHEETS.facilities;
    let statusRows = '';
    if (stageKey === 'facilities') {
      statusRows = `
        <div class="detail-grid">
          <div class="detail-row"><span>当前厕所</span><strong>${getPolicy(state.modules.toilet)?.name ?? state.modules.toilet}</strong></div>
          <div class="detail-row"><span>当前宿舍</span><strong>${getPolicy(state.modules.dormitory)?.name ?? state.modules.dormitory}</strong></div>
          <div class="detail-row"><span>清洁制度</span><strong>${getPolicy(state.policies.toiletClean)?.name ?? state.policies.toiletClean}</strong></div>
        </div>
      `;
    } else if (stageKey === 'canteen') {
      statusRows = `
        <div class="detail-grid">
          <div class="detail-row"><span>当前食堂</span><strong>默认基础配方</strong></div>
          <div class="detail-row"><span>基准净分成</span><strong class="num">¥400/天</strong></div>
        </div>
      `;
    } else {
      statusRows = `
        <div class="detail-grid">
          <div class="detail-row"><span>手机管控</span><strong>${getPolicy(state.policies.phone)?.name ?? state.policies.phone}</strong></div>
          <div class="detail-row"><span>安检门</span><strong>待部署（T5 开放）</strong></div>
        </div>
      `;
    }

    sheet.open({
      title: info.title,
      subtitle: '建筑直达 · 本功能留待下阶段开放',
      bodyHtml: `
        <p class="sheet-copy-lead">${info.body}</p>
        ${statusRows}
        <div class="sheet-action-stack">
          <button type="button" class="btn-seal sheet-primary-btn" data-act="closeStage">知道了，返回校园</button>
        </div>
      `,
      dismissible: true,
      onMount(bodyEl, { close }) {
        bodyEl.querySelector('[data-act="closeStage"]').addEventListener('click', () => {
          close();
        });
      },
    });
  }

  function handleCardsChange(nextCards, { addChurn = false } = {}) {
    scheduleCards = nextCards;
    saveCards(scheduleCards);

    const mapped = cardsToTimetable(nextCards);
    let nextState = state;
    let changed = false;
    for (let d = 0; d < 7; d++) {
      for (let h = 0; h < 24; h++) {
        if (nextState.timetable[d][h] !== mapped[d][h]) {
          nextState = applyAction(nextState, {
            type: 'SET_TIMETABLE_CELL',
            day: d,
            hour: h,
            subject: mapped[d][h],
            addChurn: false,
          });
          changed = true;
        }
      }
    }
    if (changed && addChurn) {
      nextState.churn += 2;
    }
    state = nextState;
    saveState(state);
    scheduleGrid.refresh();
    syncTopbar();
  }

  function syncCardsFromStateTimetable() {
    scheduleCards = cardsFromTimetable(state.timetable);
    saveCards(scheduleCards);
    scheduleGrid.refresh();
  }

  const topbar = mountTopbar(topbarEl, {
    speedContainer: speedBarEl,
    sheet,
    onSpeedChange(nextSpeed) {
      if (modals.isOpen()) {
        speedBeforeModal = nextSpeed;
      } else {
        speed = nextSpeed;
      }
      syncTopbar();
    },
    onRequestRestart() {
      modals.openRestartConfirm();
    },
    onOpenDocs() {
      openDocsArchiveSheet();
    },
  });

  const scheduleGrid = mountScheduleGrid(panelEl, {
    getState: () => state,
    getCards: () => scheduleCards,
    onCardsChange: handleCardsChange,
    sheet,
    onBackToCampus() {
      setScreen('campus');
    },
  });

  const danmaku = mountDanmaku(danmakuEl, {
    events: t2Events,
    onJumpTab(target) {
      if (target === 'docs') {
        openDocsArchiveSheet();
      } else if (target === 'facilities' || target === 'canteen' || target === 'security') {
        openStageSheet(target);
      } else {
        setScreen('timetable');
      }
    },
  });

  function syncTopbar() {
    topbar.update({
      state,
      clockMinutes,
      speed,
      dailyNetEstimate: estimateDailyNet(state),
    });
  }

  function openBuildingSheet(building) {
    if (building.id === 'teaching') {
      setScreen('timetable');
      return;
    }
    if (building.id === 'field') {
      setScreen('timetable');
      return;
    }
    if (building.id === 'toilet' || building.id === 'dorm') {
      openStageSheet('facilities');
      return;
    }
    if (building.id === 'canteen') {
      openStageSheet('canteen');
      return;
    }
    if (building.id === 'gate') {
      openStageSheet('security');
    }
  }

  const campus = mountCampusCanvas(canvasEl, {
    getState: () => state,
    getClockMinutes: () => clockMinutes,
    onBuildingClick(building) {
      openBuildingSheet(building);
    },
  });

  // Two full-screen views:
  // - campus: pixel campus map fills the space (buildings are the entry points)
  // - timetable: timetable editor fills the space, campus map is hidden
  function setScreen(next, { pulse = true } = {}) {
    const target = next === 'timetable' ? 'timetable' : 'campus';
    if (sheet.isOpen()) sheet.close();
    const changed = screen !== target;
    screen = target;
    if (shellEl) shellEl.dataset.screen = target;
    if (target === 'timetable') {
      scheduleGrid.onShow();
      if (pulse && changed) scheduleGrid.pulseFocus();
    } else if (changed) {
      campus.resize();
    }
    return screen;
  }

  function enqueueNewEvents(beforeCount) {
    const fresh = state.pendingEvents.slice(beforeCount);
    for (const ev of fresh) {
      danmaku.pushUrgent(ev);
      modals.enqueueEvent(ev);
    }
  }

  function runOneDay() {
    const prevPendingLen = state.pendingEvents.length;
    state = stepDay(state, { enableEvents: true });
    saveState(state);
    enqueueNewEvents(prevPendingLen);
    scheduleGrid.refresh();
    syncTopbar();
  }

  // Re-open any unsigned pending events from saved state
  if (state.pendingEvents?.length > 0) {
    for (const ev of state.pendingEvents) {
      modals.enqueueEvent(ev);
    }
  }

  syncTopbar();

  let lastTs = performance.now();
  function tick(ts) {
    const dtSec = Math.min(0.1, (ts - lastTs) / 1000);
    lastTs = ts;

    if (speed > 0 && !modals.isOpen()) {
      const secPerDay = SPEED_SECONDS_PER_DAY[speed] ?? 60;
      clockMinutes += (dtSec / secPerDay) * 1440;
      if (clockMinutes >= 1440) {
        clockMinutes -= 1440;
        runOneDay();
      }
      syncTopbar();
    }

    if (screen === 'campus') campus.render(dtSec, ts / 1000);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  // Automation debug API (retained + extended for XY schedule grid)
  window.__game = {
    getState() {
      return structuredClone(state);
    },
    setCell(day, hour, subject) {
      state = applyAction(state, { type: 'SET_TIMETABLE_CELL', day, hour, subject });
      saveState(state);
      syncCardsFromStateTimetable();
      syncTopbar();
      return state.timetable[day][hour];
    },
    setSpeed(n) {
      const allowed = [0, 1, 2, 4];
      const v = allowed.includes(Number(n)) ? Number(n) : 1;
      if (modals.isOpen()) speedBeforeModal = v;
      else speed = v;
      syncTopbar();
      return v;
    },
    advanceDays(n) {
      const count = Math.max(0, Math.floor(Number(n) || 0));
      for (let i = 0; i < count; i++) {
        runOneDay();
      }
      return state.day;
    },
    triggerEvent(id) {
      const result = triggerEventById(state, id, applyAction);
      state = result.state;
      saveState(state);
      if (result.triggered && result.record) {
        danmaku.pushUrgent(result.record);
        modals.enqueueEvent(result.record);
      }
      syncTopbar();
      return result.triggered;
    },
    pressTab(name) {
      const alias = {
        课表作息: 'timetable',
        课表: 'timetable',
        timetable: 'timetable',
        厕所宿舍: 'facilities',
        facilities: 'facilities',
        食堂: 'canteen',
        canteen: 'canteen',
        手机安检: 'security',
        security: 'security',
        公文: 'docs',
        docs: 'docs',
      };
      const resolved = alias[name] ?? 'timetable';
      if (resolved === 'docs') {
        openDocsArchiveSheet();
      } else if (resolved === 'facilities' || resolved === 'canteen' || resolved === 'security') {
        openStageSheet(resolved);
      } else {
        setScreen('timetable');
      }
      return resolved;
    },
    getModalText() {
      return modals.getText();
    },
    getDanmaku() {
      return danmaku.getItems();
    },
    getScheduleCards() {
      return structuredClone(scheduleCards);
    },
    setGridViewMode(mode, day) {
      scheduleGrid.setViewMode(mode, day);
      return scheduleGrid.getViewInfo();
    },
    getGridInfo() {
      return scheduleGrid.getViewInfo();
    },
    getScreen() {
      return screen;
    },
    setScreen(name) {
      return setScreen(name, { pulse: false });
    },
  };
}

bootstrap();
