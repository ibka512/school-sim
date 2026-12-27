import { analyzeDayTimetable, calcNightShiftExtraCost } from '../engine/formulas.js';
import { getPolicy } from '../engine/state.js';

export const SUBJECTS = [
  { id: 'math', label: '数学', cls: 'sub-math' },
  { id: 'chinese', label: '语文', cls: 'sub-chinese' },
  { id: 'english', label: '英语', cls: 'sub-english' },
  { id: 'pe', label: '体育', cls: 'sub-pe' },
  { id: 'art', label: '美术', cls: 'sub-art' },
  { id: 'study', label: '自习', cls: 'sub-study' },
  { id: 'sleep', label: '睡觉', cls: 'sub-sleep' },
  { id: 'empty', label: '空白', cls: 'sub-empty' },
];

export const SUBJECT_MAP = new Map(SUBJECTS.map((s) => [s.id, s]));
export const DAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
export const DAY_SHORT_LABELS = ['一', '二', '三', '四', '五', '六', '日'];

export const TIME_BLOCKS = [
  { id: 'night', label: '凌晨', rangeLabel: '00–06', hours: [0, 1, 2, 3, 4, 5], isMidnight: true },
  { id: 'morning', label: '上午', rangeLabel: '06–12', hours: [6, 7, 8, 9, 10, 11], isMidnight: false },
  { id: 'afternoon', label: '下午', rangeLabel: '12–18', hours: [12, 13, 14, 15, 16, 17], isMidnight: false },
  { id: 'evening', label: '晚间', rangeLabel: '18–24', hours: [18, 19, 20, 21, 22, 23], isMidnight: false },
];

export const TIME_BLOCK_MAP = new Map(TIME_BLOCKS.map((b) => [b.id, b]));

export const BLOCK_PRESETS = [
  {
    id: 'all_sleep',
    label: '全睡觉',
    desc: '连睡 6 小时',
    cls: 'sub-sleep',
    slots: ['sleep', 'sleep', 'sleep', 'sleep', 'sleep', 'sleep'],
  },
  {
    id: 'all_math',
    label: '全数学',
    desc: '连上 6 节数学',
    cls: 'sub-math',
    slots: ['math', 'math', 'math', 'math', 'math', 'math'],
  },
  {
    id: 'core_mix',
    label: '主科混排',
    desc: '语数外各 2 节',
    cls: 'sub-chinese',
    slots: ['chinese', 'math', 'english', 'math', 'chinese', 'english'],
  },
  {
    id: 'relax_mix',
    label: '副科放松',
    desc: '体美各 2 + 自习 + 空',
    cls: 'sub-pe',
    slots: ['pe', 'art', 'pe', 'art', 'study', 'empty'],
  },
  {
    id: 'all_study',
    label: '全自习',
    desc: '自主刷题 6 小时',
    cls: 'sub-study',
    slots: ['study', 'study', 'study', 'study', 'study', 'study'],
  },
  {
    id: 'clear_block',
    label: '清空这段',
    desc: '全部设为空白',
    cls: 'sub-empty',
    slots: ['empty', 'empty', 'empty', 'empty', 'empty', 'empty'],
  },
];

export const BLOCK_PRESET_MAP = new Map(BLOCK_PRESETS.map((p) => [p.id, p]));

export function applyBrushToCell(timetable, day, hour, subject) {
  const next = timetable.map((row) => [...row]);
  if (day < 0 || day > 6 || hour < 0 || hour > 23 || !SUBJECT_MAP.has(subject)) return next;
  next[day][hour] = subject;
  return next;
}

export function copyDayToWeek(timetable, fromDay) {
  if (fromDay < 0 || fromDay > 6) return timetable.map((row) => [...row]);
  const src = [...timetable[fromDay]];
  return timetable.map(() => [...src]);
}

export function copyDayToDays(timetable, fromDay, targetDays) {
  const next = timetable.map((row) => [...row]);
  if (fromDay < 0 || fromDay > 6 || !Array.isArray(targetDays)) return next;
  const src = [...timetable[fromDay]];
  for (const d of targetDays) {
    if (d >= 0 && d <= 6) next[d] = [...src];
  }
  return next;
}

export function clearDay(timetable, day) {
  const next = timetable.map((row) => [...row]);
  if (day < 0 || day > 6) return next;
  next[day] = Array(24).fill('empty');
  return next;
}

export function applyRoutineToDaySlots(daySlots, { wakeHour = 6, lightsOutHour = 22, napHours = 1 } = {}) {
  const w = Math.max(4, Math.min(10, Math.round(wakeHour)));
  const l = ((Math.round(lightsOutHour) % 24) + 24) % 24;
  const nap = Math.max(0, Math.min(2, Math.round(napHours)));
  const next = [...daySlots];

  for (let h = 0; h < 24; h++) {
    const isSleep = l > w ? h >= l || h < w : h >= l && h < w;
    if (isSleep) {
      next[h] = 'sleep';
    } else if (next[h] === 'sleep') {
      next[h] = 'empty';
    }
  }
  for (let i = 0; i < nap; i++) {
    next[12 + i] = 'empty';
  }
  return next;
}

export function summarizeBlockSlots(daySlots, block) {
  const hours = block?.hours ?? [];
  const slots = hours.map((h) => {
    const subId = daySlots?.[h] ?? 'empty';
    return SUBJECT_MAP.has(subId) ? subId : 'empty';
  });

  const countMap = new Map();
  for (const id of slots) {
    countMap.set(id, (countMap.get(id) ?? 0) + 1);
  }

  const counts = [...countMap.entries()]
    .map(([id, count]) => ({
      id,
      label: SUBJECT_MAP.get(id)?.label ?? '空白',
      cls: SUBJECT_MAP.get(id)?.cls ?? 'sub-empty',
      count,
    }))
    .sort((a, b) => b.count - a.count);

  const summaryText = counts.map((item) => `${item.label}×${item.count}`).join(' ');
  const hasMidnightClass = Boolean(
    block?.isMidnight && slots.some((id) => id !== 'sleep' && id !== 'empty')
  );

  return { summaryText, counts, slots, hasMidnightClass };
}

export function applyBlockPresetToDay(timetable, day, blockId, presetId) {
  const next = timetable.map((row) => [...row]);
  const block = TIME_BLOCK_MAP.get(blockId);
  const preset = BLOCK_PRESET_MAP.get(presetId);
  if (!block || !preset || day < 0 || day > 6) return next;
  block.hours.forEach((hour, idx) => {
    const sub = preset.slots[idx] ?? 'empty';
    if (SUBJECT_MAP.has(sub)) {
      next[day][hour] = sub;
    }
  });
  return next;
}

function fmtHour(h) {
  const norm = ((Math.round(h) % 24) + 24) % 24;
  return `${String(norm).padStart(2, '0')}:00`;
}

export function mountTimetable(container, { getState, onAction, onBatchActions, sheet }) {
  let selectedDay = 0;
  let expandedBlockId = null;
  let pickedTargets = new Set([1, 2, 3, 4]);

  function dispatchBatch(actions) {
    if (typeof onBatchActions === 'function') {
      onBatchActions(actions);
      return;
    }
    for (const act of actions) {
      onAction(act);
    }
  }

  function openBlockSheet(blockId) {
    const block = TIME_BLOCK_MAP.get(blockId);
    if (!block || !sheet) return;
    const state = getState();
    const daySlots = state.timetable[selectedDay] ?? Array(24).fill('empty');
    const summary = summarizeBlockSlots(daySlots, block);

    const bodyHtml = `
      <div class="sheet-block-current">
        <span class="sheet-meta-label">当前安排：</span>
        <span class="sheet-meta-val">${summary.summaryText}</span>
      </div>
      ${
        block.isMidnight
          ? `<div class="sheet-tip-warn">凌晨 00–06 排课会触发夜班工资与照明附加费（×1.8），但游戏不会拦截。</div>`
          : ''
      }
      <div class="preset-grid">
        ${BLOCK_PRESETS.map(
          (p) => `
            <button
              type="button"
              class="preset-btn ${p.cls} ${p.id === 'clear_block' ? 'is-clear' : ''}"
              data-preset="${p.id}"
            >
              <span class="preset-btn-label">${p.label}</span>
              <span class="preset-btn-desc">${p.desc}</span>
            </button>
          `
        ).join('')}
      </div>
      <div class="sheet-secondary-row">
        <button type="button" class="sheet-ghost-btn" data-act="expandHours">
          ${expandedBlockId === block.id ? '收起单小时微调' : '改为逐小时微调'}
        </button>
      </div>
    `;

    sheet.open({
      title: `${DAY_LABELS[selectedDay]} · ${block.label} ${block.rangeLabel}`,
      subtitle: '点一下立刻铺满这 6 小时',
      bodyHtml,
      dismissible: true,
      onMount(bodyEl, { close }) {
        bodyEl.querySelectorAll('[data-preset]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const preset = BLOCK_PRESET_MAP.get(btn.dataset.preset);
            if (!preset) return;
            const actions = block.hours.map((hour, idx) => ({
              type: 'SET_TIMETABLE_CELL',
              day: selectedDay,
              hour,
              subject: preset.slots[idx],
            }));
            close();
            dispatchBatch(actions);
          });
        });

        bodyEl.querySelector('[data-act="expandHours"]').addEventListener('click', () => {
          expandedBlockId = expandedBlockId === block.id ? null : block.id;
          close();
          render();
        });
      },
    });
  }

  function openHourSheet(hour) {
    if (!sheet) return;
    const state = getState();
    const currentId = state.timetable[selectedDay]?.[hour] ?? 'empty';
    const currentSub = SUBJECT_MAP.get(currentId) ?? SUBJECT_MAP.get('empty');
    const isMidnight = hour < 6;

    const bodyHtml = `
      <div class="sheet-block-current">
        <span class="sheet-meta-label">当前科目：</span>
        <span class="sheet-meta-val">${currentSub.label}</span>
      </div>
      ${
        isMidnight
          ? `<div class="sheet-tip-warn">凌晨时段排课将计入夜班附加成本（×1.8）。</div>`
          : ''
      }
      <div class="subject-pick-grid">
        ${SUBJECTS.map(
          (s) => `
            <button
              type="button"
              class="subject-pick-btn ${s.cls} ${s.id === currentId ? 'is-active' : ''}"
              data-subject="${s.id}"
              aria-pressed="${s.id === currentId}"
            >
              <span>${s.label}</span>
            </button>
          `
        ).join('')}
      </div>
    `;

    sheet.open({
      title: `${DAY_LABELS[selectedDay]} · ${fmtHour(hour)}`,
      subtitle: '直接点科目替换这一小时',
      bodyHtml,
      dismissible: true,
      onMount(bodyEl, { close }) {
        bodyEl.querySelectorAll('[data-subject]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const subject = btn.dataset.subject;
            close();
            onAction({
              type: 'SET_TIMETABLE_CELL',
              day: selectedDay,
              hour,
              subject,
            });
          });
        });
      },
    });
  }

  function openCopyWeekSheet() {
    if (!sheet) return;
    const srcLabel = DAY_LABELS[selectedDay];
    const bodyHtml = `
      <p class="sheet-copy-lead">把「<strong>${srcLabel}</strong>」的 24 小时安排覆盖到周一至周日全部 7 天，并保留当前全部自由排课内容。</p>
      <div class="sheet-action-stack">
        <button type="button" class="btn-seal sheet-primary-btn" data-act="confirmWeek">
          确认复制到整周（7 天一致）
        </button>
        <button type="button" class="btn-plain sheet-cancel-btn" data-act="cancel">取消</button>
      </div>
    `;
    sheet.open({
      title: '复制到整周',
      subtitle: `来源：${srcLabel}`,
      bodyHtml,
      dismissible: true,
      onMount(bodyEl, { close }) {
        bodyEl.querySelector('[data-act="confirmWeek"]').addEventListener('click', () => {
          close();
          onAction({
            type: 'COPY_TIMETABLE_DAY',
            fromDay: selectedDay,
            targetDays: [0, 1, 2, 3, 4, 5, 6],
          });
        });
        bodyEl.querySelector('[data-act="cancel"]').addEventListener('click', close);
      },
    });
  }

  function openCopyDaysSheet() {
    if (!sheet) return;
    pickedTargets.delete(selectedDay);

    const buildBody = () => `
      <p class="sheet-copy-lead">将「<strong>${DAY_LABELS[selectedDay]}</strong>」复制到勾选的日期：</p>
      <div class="sheet-day-pick-grid">
        ${DAY_LABELS.map((lbl, i) => {
          const isSrc = i === selectedDay;
          const active = !isSrc && pickedTargets.has(i);
          return `
            <button
              type="button"
              class="sheet-day-chip ${active ? 'is-selected' : ''}"
              data-pick-day="${i}"
              ${isSrc ? 'disabled' : ''}
            >
              ${lbl}
            </button>
          `;
        }).join('')}
      </div>
      <div class="sheet-quick-select">
        <button type="button" class="sheet-ghost-btn" data-quick="workdays">全选工作日</button>
        <button type="button" class="sheet-ghost-btn" data-quick="weekend">全选周末</button>
      </div>
      <div class="sheet-action-stack">
        <button type="button" class="btn-seal sheet-primary-btn" data-act="confirmPick">确认复制</button>
        <button type="button" class="btn-plain sheet-cancel-btn" data-act="cancel">取消</button>
      </div>
    `;

    sheet.open({
      title: '复制到指定天',
      subtitle: `来源：${DAY_LABELS[selectedDay]}`,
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
            pickedTargets = new Set([0, 1, 2, 3, 4].filter((d) => d !== selectedDay));
            bodyEl.innerHTML = buildBody();
            bind();
          });
          bodyEl.querySelector('[data-quick="weekend"]').addEventListener('click', () => {
            pickedTargets = new Set([5, 6].filter((d) => d !== selectedDay));
            bodyEl.innerHTML = buildBody();
            bind();
          });
          bodyEl.querySelector('[data-act="confirmPick"]').addEventListener('click', () => {
            const targets = [...pickedTargets].filter((d) => d !== selectedDay);
            close();
            if (targets.length > 0) {
              onAction({
                type: 'COPY_TIMETABLE_DAY',
                fromDay: selectedDay,
                targetDays: targets,
              });
            }
          });
          bodyEl.querySelector('[data-act="cancel"]').addEventListener('click', close);
        };
        bind();
      },
    });
  }

  function openClearDaySheet() {
    if (!sheet) return;
    const srcLabel = DAY_LABELS[selectedDay];
    const bodyHtml = `
      <p class="sheet-copy-lead">将「<strong>${srcLabel}</strong>」全部 24 小时设为空白。你也可以随后再点任一时段一键重排。</p>
      <div class="sheet-action-stack">
        <button type="button" class="btn-seal sheet-primary-btn" data-act="confirmClear">
          确认清空${srcLabel}课表
        </button>
        <button type="button" class="btn-plain sheet-cancel-btn" data-act="cancel">取消</button>
      </div>
    `;
    sheet.open({
      title: '清空当天',
      subtitle: `${srcLabel} · 24 小时设为空白`,
      bodyHtml,
      dismissible: true,
      onMount(bodyEl, { close }) {
        bodyEl.querySelector('[data-act="confirmClear"]').addEventListener('click', () => {
          close();
          onAction({ type: 'CLEAR_TIMETABLE_DAY', day: selectedDay });
        });
        bodyEl.querySelector('[data-act="cancel"]').addEventListener('click', close);
      },
    });
  }

  function openRoutineSheet() {
    if (!sheet) return;
    const state = getState();
    let wakeVal = state.routine?.wakeHour ?? 6;
    let lightsVal =
      (state.routine?.lightsOutHour ?? 22) <= 2
        ? (state.routine?.lightsOutHour ?? 22) + 24
        : (state.routine?.lightsOutHour ?? 22);
    let napVal = state.routine?.napHours ?? 1;

    const bodyHtml = `
      <div class="routine-sheet-list">
        <div class="routine-control">
          <div class="routine-control-head">
            <span>起床时刻</span>
            <strong class="num" data-rval="wakeHour">${fmtHour(wakeVal)}</strong>
          </div>
          <div class="routine-stepper">
            <button type="button" class="step-btn" data-step="wakeHour:-1" aria-label="起床提前1小时">−</button>
            <input type="range" min="4" max="10" step="1" value="${wakeVal}" data-routine="wakeHour" aria-label="起床时刻">
            <button type="button" class="step-btn" data-step="wakeHour:1" aria-label="起床延后1小时">+</button>
          </div>
        </div>

        <div class="routine-control">
          <div class="routine-control-head">
            <span>熄灯时刻</span>
            <strong class="num" data-rval="lightsOutHour">${fmtHour(lightsVal)}</strong>
          </div>
          <div class="routine-stepper">
            <button type="button" class="step-btn" data-step="lightsOutHour:-1" aria-label="熄灯提前1小时">−</button>
            <input type="range" min="20" max="26" step="1" value="${lightsVal}" data-routine="lightsOutHour" aria-label="熄灯时刻">
            <button type="button" class="step-btn" data-step="lightsOutHour:1" aria-label="熄灯延后1小时">+</button>
          </div>
        </div>

        <div class="routine-control">
          <div class="routine-control-head">
            <span>午休时长</span>
            <strong class="num" data-rval="napHours">${napVal} 小时</strong>
          </div>
          <div class="routine-stepper">
            <button type="button" class="step-btn" data-step="napHours:-1" aria-label="午休减少1小时">−</button>
            <input type="range" min="0" max="2" step="1" value="${napVal}" data-routine="napHours" aria-label="午休时长">
            <button type="button" class="step-btn" data-step="napHours:1" aria-label="午休增加1小时">+</button>
          </div>
        </div>
      </div>

      <div class="sheet-action-stack">
        <button type="button" class="btn-seal sheet-primary-btn" data-act="applyDay">
          应用到${DAY_LABELS[selectedDay]}
        </button>
        <button type="button" class="btn-plain sheet-cancel-btn" data-act="applyWeek">
          应用到整周
        </button>
      </div>
    `;

    sheet.open({
      title: '作息时间设置',
      subtitle: '调整起床 / 熄灯 / 午休，不限制极端作息',
      bodyHtml,
      dismissible: true,
      onMount(bodyEl, { close }) {
        const wakeInput = bodyEl.querySelector('[data-routine="wakeHour"]');
        const lightsInput = bodyEl.querySelector('[data-routine="lightsOutHour"]');
        const napInput = bodyEl.querySelector('[data-routine="napHours"]');
        const syncLabels = () => {
          wakeInput.value = String(wakeVal);
          lightsInput.value = String(lightsVal);
          napInput.value = String(napVal);
          bodyEl.querySelector('[data-rval="wakeHour"]').textContent = fmtHour(wakeVal);
          bodyEl.querySelector('[data-rval="lightsOutHour"]').textContent = fmtHour(lightsVal);
          bodyEl.querySelector('[data-rval="napHours"]').textContent = `${napVal} 小时`;
        };

        wakeInput.addEventListener('input', () => {
          wakeVal = Number(wakeInput.value);
          syncLabels();
        });
        lightsInput.addEventListener('input', () => {
          lightsVal = Number(lightsInput.value);
          syncLabels();
        });
        napInput.addEventListener('input', () => {
          napVal = Number(napInput.value);
          syncLabels();
        });

        bodyEl.querySelectorAll('[data-step]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const [key, deltaStr] = btn.dataset.step.split(':');
            const delta = Number(deltaStr);
            if (key === 'wakeHour') wakeVal = Math.max(4, Math.min(10, wakeVal + delta));
            if (key === 'lightsOutHour') lightsVal = Math.max(20, Math.min(26, lightsVal + delta));
            if (key === 'napHours') napVal = Math.max(0, Math.min(2, napVal + delta));
            syncLabels();
          });
        });

        bodyEl.querySelector('[data-act="applyDay"]').addEventListener('click', () => {
          close();
          onAction({
            type: 'SET_ROUTINE',
            day: selectedDay,
            wakeHour: wakeVal,
            lightsOutHour: lightsVal % 24,
            napHours: napVal,
          });
        });
        bodyEl.querySelector('[data-act="applyWeek"]').addEventListener('click', () => {
          close();
          onAction({
            type: 'SET_ROUTINE',
            day: null,
            wakeHour: wakeVal,
            lightsOutHour: lightsVal % 24,
            napHours: napVal,
          });
        });
      },
    });
  }

  function renderBlockCard(block, daySlots) {
    const summary = summarizeBlockSlots(daySlots, block);
    const expanded = expandedBlockId === block.id;

    return `
      <div class="tt-block-card ${summary.hasMidnightClass ? 'is-night-warn' : ''} ${expanded ? 'is-expanded' : ''}" data-block-card="${block.id}">
        <div class="tt-block-head">
          <button
            type="button"
            class="tt-block-main"
            data-open-block="${block.id}"
            aria-label="${block.label} ${block.rangeLabel}，当前 ${summary.summaryText}，点击打开快捷铺满抽屉"
          >
            <div class="tt-block-top">
              <span class="tt-block-name">${block.label}</span>
              <span class="tt-block-range num">${block.rangeLabel}</span>
              ${summary.hasMidnightClass ? `<span class="tt-block-flag num">夜班×1.8</span>` : ''}
            </div>
            <div class="tt-block-summary num">${summary.summaryText}</div>
            <div class="tt-block-bar" aria-hidden="true">
              ${block.hours
                .map((h) => {
                  const sub = SUBJECT_MAP.get(daySlots[h]) ?? SUBJECT_MAP.get('empty');
                  return `<span class="tt-block-seg ${sub.cls}"></span>`;
                })
                .join('')}
            </div>
          </button>
          <button
            type="button"
            class="tt-block-expand"
            data-expand-block="${block.id}"
            aria-expanded="${expanded}"
            aria-label="${expanded ? '收起' : '展开'}${block.label}6小时微调"
          >
            <span>${expanded ? '收起' : '微调'}</span>
          </button>
        </div>
        ${
          expanded
            ? `
          <div class="tt-hour-grid" role="group" aria-label="${block.label}单小时微调">
            ${block.hours
              .map((h) => {
                const sub = SUBJECT_MAP.get(daySlots[h]) ?? SUBJECT_MAP.get('empty');
                const isNightClass = h < 6 && sub.id !== 'sleep' && sub.id !== 'empty';
                return `
                  <button
                    type="button"
                    class="tt-hour-chip ${sub.cls}"
                    data-hour="${h}"
                    aria-label="${DAY_LABELS[selectedDay]} ${fmtHour(h)} ${sub.label}"
                  >
                    <span class="tt-hour-time num">${fmtHour(h)}</span>
                    <span class="tt-hour-sub">${sub.label}${isNightClass ? '·夜' : ''}</span>
                  </button>
                `;
              })
              .join('')}
          </div>
        `
            : ''
        }
      </div>
    `;
  }

  function render() {
    const state = getState();
    const daySlots = state.timetable[selectedDay] ?? Array(24).fill('empty');
    const stats = analyzeDayTimetable(daySlots);
    const teacherDaily = getPolicy(state.modules.curriculum)?.dailyCostCny ?? 850;
    const night = calcNightShiftExtraCost(stats.midnightClassCount, teacherDaily, state.students / 100);

    const warnParts = [`数学 ${stats.mathCount}`, `总课 ${stats.totalClasses}`];
    if (stats.hasSingleSubjectOverload) warnParts.push('单科≥8节过劳');
    if (stats.midnightClassCount > 0) warnParts.push(`夜班+¥${night.totalExtra}`);
    if (stats.shiftBioHours >= 4) warnParts.push(`生物钟偏${stats.shiftBioHours}h`);
    const isDanger =
      stats.hasSingleSubjectOverload || stats.midnightClassCount > 0 || stats.shiftBioHours >= 4;

    container.innerHTML = `
      <div class="tt-panel">
        <div class="tt-day-strip" role="tablist" aria-label="选择星期">
          ${DAY_LABELS.map(
            (lbl, i) => `
              <button
                type="button"
                role="tab"
                aria-selected="${i === selectedDay}"
                aria-label="${lbl}"
                class="tt-day-btn ${i === selectedDay ? 'is-active' : ''}"
                data-day="${i}"
              >
                <span class="tt-day-short">${DAY_SHORT_LABELS[i]}</span>
              </button>
            `
          ).join('')}
        </div>

        <div class="tt-warn-line num ${isDanger ? 'is-danger' : ''}">
          ${DAY_LABELS[selectedDay]} · ${warnParts.join(' · ')}
        </div>

        <div class="tt-blocks">
          ${TIME_BLOCKS.map((block) => renderBlockCard(block, daySlots)).join('')}
        </div>

        <div class="tt-week-actions" role="group" aria-label="整周与作息操作">
          <button type="button" class="tt-week-btn" data-act="copyWeek">复制整周</button>
          <button type="button" class="tt-week-btn" data-act="copyPick">复制指定天</button>
          <button type="button" class="tt-week-btn is-danger" data-act="clearDay">清空当天</button>
          <button type="button" class="tt-week-btn" data-act="routine">作息设置</button>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-day]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedDay = Number(btn.dataset.day);
        pickedTargets.delete(selectedDay);
        render();
      });
    });

    container.querySelectorAll('[data-open-block]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openBlockSheet(btn.dataset.openBlock);
      });
    });

    container.querySelectorAll('[data-expand-block]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.expandBlock;
        expandedBlockId = expandedBlockId === id ? null : id;
        render();
      });
    });

    container.querySelectorAll('[data-hour]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openHourSheet(Number(btn.dataset.hour));
      });
    });

    container.querySelector('[data-act="copyWeek"]').addEventListener('click', openCopyWeekSheet);
    container.querySelector('[data-act="copyPick"]').addEventListener('click', openCopyDaysSheet);
    container.querySelector('[data-act="clearDay"]').addEventListener('click', openClearDaySheet);
    container.querySelector('[data-act="routine"]').addEventListener('click', openRoutineSheet);
  }

  render();

  return {
    refresh: render,
    setDay(dayIdx) {
      if (dayIdx >= 0 && dayIdx <= 6) {
        selectedDay = dayIdx;
        render();
      }
    },
    openBlockSheet,
    openRoutineSheet,
    destroy() {},
  };
}
