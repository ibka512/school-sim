import { createInitialState, getPolicy } from './engine/state.js';
import { applyAction, stepDay } from './engine/sim.js';
import { analyzeDayTimetable, calcNightShiftExtraCost } from './engine/formulas.js';
import { getT2Events, triggerEventById } from './engine/events.js';
import { mountTopbar } from './ui/topbar.js';
import { mountTimetable } from './ui/timetable.js';
import { mountDanmaku } from './ui/danmaku.js';
import { mountModals } from './ui/modals.js';
import { mountCampusCanvas } from './map/campus-canvas.js';

const SAVE_KEY = 'school-sim-web:autosave:v1';
const SPEED_SECONDS_PER_DAY = { 0: Infinity, 1: 60, 2: 30, 4: 15 };
const TAB_IDS = ['timetable', 'facilities', 'canteen', 'security', 'docs'];

const PLACEHOLDER_INFO = {
  facilities: {
    title: '厕所与宿舍拆建抽屉 · 施工中（T3）',
    body: '将提供 2.5 倍建筑特写抽屉、冲水箱/隔板/洗手池与宿舍隔墙单件拆卖（残值变现 + 缺失部件 100% 原价补建 + 1 天施工粉尘）。',
  },
  canteen: {
    title: '核心 8 原料食堂配方盘 · 施工中（T4）',
    body: '将提供馒头/米饭/咸菜/大锅素菜/炸鸡腿/纯冰块/奶茶/维生素片宫格，结算 ¥600 差额账本、弃餐衰减与 Day 22–24 秋老虎反转。',
  },
  security: {
    title: '手机策略与安检门锚点 · 施工中（T5）',
    body: '将提供 P0/P2/P4 三档手机管控与两步高亮门洞锚点放置 SEC1 金属安检门，实装课间排队拥堵公式。',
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

function saveState(st) {
  try {
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(st));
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
  let clockMinutes = 390; // 06:30
  let speed = 1;
  let speedBeforeModal = null;
  let activeTab = 'timetable';
  let timetableView = null;

  const topbarEl = document.getElementById('topbar');
  const canvasEl = document.getElementById('campus-canvas');
  const danmakuEl = document.getElementById('danmaku');
  const panelEl = document.getElementById('panel-content');
  const modalRootEl = document.getElementById('modal-root');
  const tabBtns = Array.from(document.querySelectorAll('.tab-btn'));

  const t2Events = getT2Events();

  const modals = mountModals(modalRootEl, {
    onQueueChange(isOpen) {
      if (isOpen) {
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
      if (activeTab === 'docs') renderPanel();
    },
    onConfirmRestart() {
      try {
        window.localStorage.removeItem(SAVE_KEY);
      } catch {
        // Ignore storage errors.
      }
      state = createInitialState(42);
      clockMinutes = 390;
      speed = 1;
      speedBeforeModal = null;
      saveState(state);
      renderPanel();
      syncTopbar();
    },
  });

  const topbar = mountTopbar(topbarEl, {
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
  });

  const danmaku = mountDanmaku(danmakuEl, {
    events: t2Events,
    onJumpTab(tabId) {
      switchTab(tabId);
    },
  });

  const campus = mountCampusCanvas(canvasEl, {
    getState: () => state,
    getClockMinutes: () => clockMinutes,
    onBuildingClick(building) {
      switchTab(building.tab);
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

  function handleAction(action) {
    state = applyAction(state, action);
    saveState(state);
    if (timetableView && activeTab === 'timetable') {
      timetableView.refresh();
    }
    syncTopbar();
  }

  function renderDocsPanel() {
    const history = [...(state.triggeredEvents ?? [])].reverse();
    panelEl.innerHTML = `
      <div class="doc-list">
        <div class="placeholder-panel">
          <h2>县一中联考揭榜与视察 · 施工中（T6–T7）</h2>
          <p>宿敌县一中月度双校四柱揭榜与救火公文将在 T6 上线，简化被动突击视察与 PNG 成绩单将在 T7 上线。</p>
        </div>
        ${
          history.length === 0
            ? `<div class="doc-entry"><div class="doc-entry-meta">暂无已触发的红头公文记录。试着推进几天，或在课表里狂排数学/午夜课程。</div></div>`
            : history
                .map(
                  (ev) => `
                <article class="doc-entry">
                  <div class="doc-entry-title">${ev.id} · ${ev.name}</div>
                  <div class="doc-entry-meta num">第 ${Math.max(1, ev.day)} 天 · ${ev.category} · 资金 ${ev.effects.cash} · 满意度 ${ev.effects.satisfaction}</div>
                  <p class="doc-entry-copy">${ev.sampleCopy}</p>
                </article>
              `
                )
                .join('')
        }
      </div>
    `;
  }

  function renderPanel() {
    if (timetableView) {
      timetableView.destroy();
      timetableView = null;
    }
    if (activeTab === 'timetable') {
      timetableView = mountTimetable(panelEl, {
        getState: () => state,
        onAction: handleAction,
      });
    } else if (activeTab === 'docs') {
      renderDocsPanel();
    } else {
      const info = PLACEHOLDER_INFO[activeTab] ?? PLACEHOLDER_INFO.facilities;
      panelEl.innerHTML = `
        <div class="placeholder-panel">
          <h2>${info.title}</h2>
          <p>${info.body}</p>
        </div>
      `;
    }
  }

  function switchTab(tabId) {
    const resolved = TAB_IDS.includes(tabId) ? tabId : 'timetable';
    activeTab = resolved;
    for (const btn of tabBtns) {
      const active = btn.dataset.tab === resolved;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    }
    renderPanel();
  }

  for (const btn of tabBtns) {
    btn.addEventListener('click', () => {
      switchTab(btn.dataset.tab);
    });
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
    if (activeTab === 'docs') renderPanel();
    if (timetableView && activeTab === 'timetable') timetableView.refresh();
    syncTopbar();
  }

  // Re-open any unsignaled pending events from saved state
  if (state.pendingEvents?.length > 0) {
    for (const ev of state.pendingEvents) {
      modals.enqueueEvent(ev);
    }
  }

  // Initial render
  renderPanel();
  syncTopbar();

  // Main animation & clock loop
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

    campus.render(dtSec, ts / 1000);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  // Automation debug API (not displayed in UI)
  window.__game = {
    getState() {
      return structuredClone(state);
    },
    setCell(day, hour, subject) {
      handleAction({ type: 'SET_TIMETABLE_CELL', day, hour, subject });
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
      if (activeTab === 'docs') renderPanel();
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
      switchTab(alias[name] ?? name);
      return activeTab;
    },
    getModalText() {
      return modals.getText();
    },
    getDanmaku() {
      return danmaku.getItems();
    },
  };
}

bootstrap();
