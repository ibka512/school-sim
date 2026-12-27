import { createInitialState, getPolicy } from './engine/state.js';
import { applyAction, stepDay } from './engine/sim.js';
import { analyzeDayTimetable, calcNightShiftExtraCost } from './engine/formulas.js';
import { getT2Events, triggerEventById } from './engine/events.js';
import { mountTopbar } from './ui/topbar.js';
import { mountTimetable } from './ui/timetable.js';
import { mountDanmaku } from './ui/danmaku.js';
import { mountModals, mountBottomSheet } from './ui/modals.js';
import { mountCampusCanvas } from './map/campus-canvas.js';

const SAVE_KEY = 'school-sim-web:autosave:v1';
const SPEED_SECONDS_PER_DAY = { 0: Infinity, 1: 60, 2: 30, 4: 15 };
const TAB_IDS = ['timetable', 'facilities', 'canteen', 'security', 'docs'];

const PLACEHOLDER_META = {
  facilities: {
    phase: 'T3 开放',
    title: '厕所与宿舍拆建',
    body: '后续开放 2.5 倍建筑特写抽屉、冲水箱/隔板/洗手池与宿舍隔墙单件拆卖（含残值变现与缺失部件 100% 原价补建）。',
  },
  canteen: {
    phase: 'T4 开放',
    title: '食堂原料配方盘',
    body: '后续开放馒头、米饭、咸菜、大锅素菜、炸鸡腿、纯冰块、奶茶、维生素片配方组合与 ¥600 差额账本结算。',
  },
  security: {
    phase: 'T5 开放',
    title: '手机管控与安检门',
    body: '后续开放 P0/P2/P4 三档手机政策与两步门洞锚点部署 SEC1 金属安检门及课间排队拥堵模拟。',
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

function fmtHourShort(h) {
  const norm = ((Math.round(h) % 24) + 24) % 24;
  return `${String(norm).padStart(2, '0')}:00`;
}

function bootstrap() {
  let state = loadState();
  let clockMinutes = 390; // 06:30
  let speed = 1;
  let speedBeforeModal = null;
  let activeTab = 'timetable';
  let timetableView = null;

  const topbarEl = document.getElementById('topbar');
  const speedBarEl = document.getElementById('speed-bar');
  const canvasEl = document.getElementById('campus-canvas');
  const danmakuEl = document.getElementById('danmaku');
  const panelEl = document.getElementById('panel-content');
  const sheetRootEl = document.getElementById('sheet-root');
  const modalRootEl = document.getElementById('modal-root');
  const tabBtns = Array.from(document.querySelectorAll('.tab-btn'));

  const t2Events = getT2Events();
  const sheet = mountBottomSheet(sheetRootEl);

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
  });

  const danmaku = mountDanmaku(danmakuEl, {
    events: t2Events,
    onJumpTab(tabId) {
      switchTab(tabId);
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

  function handleBatchActions(actions) {
    if (!Array.isArray(actions) || actions.length === 0) return;
    let next = state;
    for (const action of actions) {
      next = applyAction(next, action);
    }
    state = next;
    saveState(state);
    if (timetableView && activeTab === 'timetable') {
      timetableView.refresh();
    }
    syncTopbar();
  }

  function ensureTimetableView() {
    if (activeTab !== 'timetable') {
      switchTab('timetable');
    }
    return timetableView;
  }

  function openBuildingSheet(building) {
    const dayIdx = state.day % 7;
    const daySlots = state.timetable[dayIdx] ?? Array(24).fill('empty');
    const stats = analyzeDayTimetable(daySlots);

    if (building.id === 'teaching') {
      sheet.open({
        title: '教学楼 · 快捷排课',
        subtitle: `当前第 ${state.day + 1} 天 · 数学 ${stats.mathCount} 节 · 总课时 ${stats.totalClasses} 节`,
        bodyHtml: `
          <div class="detail-grid num">
            <div class="detail-row"><span>师资档位</span><strong>${getPolicy(state.modules.curriculum)?.name ?? state.modules.curriculum}</strong></div>
            <div class="detail-row"><span>凌晨夜班</span><strong>${stats.midnightClassCount} 节</strong></div>
          </div>
          <div class="sheet-action-stack">
            <button type="button" class="btn-seal sheet-primary-btn" data-act="morning">一键排上午 06–12</button>
            <button type="button" class="btn-plain sheet-cancel-btn" data-act="evening">一键排晚间 18–24</button>
            <button type="button" class="sheet-ghost-btn" data-act="goto">进入完整课表</button>
          </div>
        `,
        dismissible: true,
        onMount(bodyEl, { close }) {
          bodyEl.querySelector('[data-act="morning"]').addEventListener('click', () => {
            close();
            const tv = ensureTimetableView();
            if (tv) tv.openBlockSheet('morning');
          });
          bodyEl.querySelector('[data-act="evening"]').addEventListener('click', () => {
            close();
            const tv = ensureTimetableView();
            if (tv) tv.openBlockSheet('evening');
          });
          bodyEl.querySelector('[data-act="goto"]').addEventListener('click', () => {
            close();
            switchTab('timetable');
          });
        },
      });
      return;
    }

    if (building.id === 'field') {
      const peCount = daySlots.filter((s) => s === 'pe').length;
      const emptyCount = daySlots.filter((s) => s === 'empty').length;
      sheet.open({
        title: '操场 · 活动与作息',
        subtitle: `今日体育 ${peCount} 节 · 自由空档 ${emptyCount} 小时`,
        bodyHtml: `
          <div class="sheet-action-stack">
            <button type="button" class="btn-seal sheet-primary-btn" data-act="afternoon">一键排下午 12–18</button>
            <button type="button" class="btn-plain sheet-cancel-btn" data-act="routine">打开作息设置</button>
            <button type="button" class="sheet-ghost-btn" data-act="goto">进入课表作息</button>
          </div>
        `,
        dismissible: true,
        onMount(bodyEl, { close }) {
          bodyEl.querySelector('[data-act="afternoon"]').addEventListener('click', () => {
            close();
            const tv = ensureTimetableView();
            if (tv) tv.openBlockSheet('afternoon');
          });
          bodyEl.querySelector('[data-act="routine"]').addEventListener('click', () => {
            close();
            const tv = ensureTimetableView();
            if (tv) tv.openRoutineSheet();
          });
          bodyEl.querySelector('[data-act="goto"]').addEventListener('click', () => {
            close();
            switchTab('timetable');
          });
        },
      });
      return;
    }

    if (building.id === 'dorm') {
      const dormPolicy = getPolicy(state.modules.dormitory);
      sheet.open({
        title: '宿舍楼 · 作息与设施',
        subtitle: `当前档位：${dormPolicy?.name ?? state.modules.dormitory}`,
        bodyHtml: `
          <div class="detail-grid num">
            <div class="detail-row"><span>起床时刻</span><strong>${fmtHourShort(state.routine?.wakeHour ?? 6)}</strong></div>
            <div class="detail-row"><span>熄灯时刻</span><strong>${fmtHourShort(state.routine?.lightsOutHour ?? 22)}</strong></div>
            <div class="detail-row"><span>午休时长</span><strong>${state.routine?.napHours ?? 1} 小时</strong></div>
          </div>
          <div class="sheet-action-stack">
            <button type="button" class="btn-seal sheet-primary-btn" data-act="routine">调整作息时间</button>
            <button type="button" class="btn-plain sheet-cancel-btn" data-act="facilities">查看厕所宿舍（T3 开放）</button>
          </div>
        `,
        dismissible: true,
        onMount(bodyEl, { close }) {
          bodyEl.querySelector('[data-act="routine"]').addEventListener('click', () => {
            close();
            const tv = ensureTimetableView();
            if (tv) tv.openRoutineSheet();
          });
          bodyEl.querySelector('[data-act="facilities"]').addEventListener('click', () => {
            close();
            switchTab('facilities');
          });
        },
      });
      return;
    }

    const meta = PLACEHOLDER_META[building.tab] ?? PLACEHOLDER_META.facilities;
    const statusLine =
      building.id === 'toilet'
        ? `当前厕所：${getPolicy(state.modules.toilet)?.name ?? state.modules.toilet}`
        : building.id === 'gate'
          ? `当前手机管控：${getPolicy(state.policies.phone)?.name ?? state.policies.phone}`
          : '当前食堂：默认基础配方';

    sheet.open({
      title: `${building.name} · ${meta.phase}`,
      subtitle: statusLine,
      bodyHtml: `
        <p class="sheet-copy-lead">${meta.body}</p>
        <div class="sheet-action-stack">
          <button type="button" class="btn-seal sheet-primary-btn" data-act="tab">前往「${meta.title}」</button>
          <button type="button" class="btn-plain sheet-cancel-btn" data-act="back">返回课表</button>
        </div>
      `,
      dismissible: true,
      onMount(bodyEl, { close }) {
        bodyEl.querySelector('[data-act="tab"]').addEventListener('click', () => {
          close();
          switchTab(building.tab);
        });
        bodyEl.querySelector('[data-act="back"]').addEventListener('click', () => {
          close();
          switchTab('timetable');
        });
      },
    });
  }

  const campus = mountCampusCanvas(canvasEl, {
    getState: () => state,
    getClockMinutes: () => clockMinutes,
    onBuildingClick(building) {
      openBuildingSheet(building);
    },
  });

  function renderDocsPanel() {
    const history = [...(state.triggeredEvents ?? [])].reverse();
    panelEl.innerHTML = `
      <div class="doc-list">
        <div class="placeholder-panel">
          <div class="placeholder-head">
            <h2>县一中联考揭榜与视察</h2>
            <span class="placeholder-phase">T6–T7 开放</span>
          </div>
          <p>月度双校四柱揭榜、救火公文与被动突击视察成绩单将在后续阶段开放。以下为已签发的红头公文留档：</p>
        </div>
        ${
          history.length === 0
            ? `<div class="doc-empty">暂无已触发的红头公文记录。推进几天或调整课表为凌晨/全数学可触发突发事项。</div>`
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
    `;

    panelEl.querySelectorAll('[data-doc-idx]').forEach((btn) => {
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
          `,
          dismissible: true,
        });
      });
    });
  }

  function renderPlaceholderPanel(tabId) {
    const info = PLACEHOLDER_META[tabId] ?? PLACEHOLDER_META.facilities;
    let statusRows = '';
    if (tabId === 'facilities') {
      statusRows = `
        <div class="detail-grid">
          <div class="detail-row"><span>当前厕所</span><strong>${getPolicy(state.modules.toilet)?.name ?? state.modules.toilet}</strong></div>
          <div class="detail-row"><span>当前宿舍</span><strong>${getPolicy(state.modules.dormitory)?.name ?? state.modules.dormitory}</strong></div>
          <div class="detail-row"><span>清洁制度</span><strong>${getPolicy(state.policies.toiletClean)?.name ?? state.policies.toiletClean}</strong></div>
        </div>
      `;
    } else if (tabId === 'canteen') {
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

    panelEl.innerHTML = `
      <div class="placeholder-panel">
        <div class="placeholder-head">
          <h2>${info.title}</h2>
          <span class="placeholder-phase">${info.phase}</span>
        </div>
        <p>${info.body}</p>
        ${statusRows}
        <button type="button" class="btn-plain placeholder-back-btn" data-act="backTimetable">返回课表排课</button>
      </div>
    `;

    panelEl.querySelector('[data-act="backTimetable"]').addEventListener('click', () => {
      switchTab('timetable');
    });
  }

  function renderPanel() {
    if (timetableView) {
      timetableView.destroy();
      timetableView = null;
    }
    panelEl.scrollTop = 0;

    if (activeTab === 'timetable') {
      timetableView = mountTimetable(panelEl, {
        getState: () => state,
        onAction: handleAction,
        onBatchActions: handleBatchActions,
        sheet,
      });
    } else if (activeTab === 'docs') {
      renderDocsPanel();
    } else {
      renderPlaceholderPanel(activeTab);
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

  // Re-open any unsigned pending events from saved state
  if (state.pendingEvents?.length > 0) {
    for (const ev of state.pendingEvents) {
      modals.enqueueEvent(ev);
    }
  }

  renderPanel();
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

    campus.render(dtSec, ts / 1000);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  // Automation debug API (retained verbatim from T2, not shown in UI)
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
