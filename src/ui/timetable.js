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

function fmtHour(h) {
  return `${String(h).padStart(2, '0')}:00`;
}

function fmtLightsOut(val) {
  const h = ((Math.round(val) % 24) + 24) % 24;
  return `${String(h).padStart(2, '0')}:00`;
}

export function mountTimetable(container, { getState, onAction }) {
  let selectedDay = 0;
  let activeBrush = 'math';
  let copyPickerOpen = false;
  let pickedTargets = new Set([1, 2, 3, 4]);
  let isPainting = false;

  const stopPaint = () => {
    isPainting = false;
  };
  window.addEventListener('pointerup', stopPaint);

  function renderCell(hour, subId) {
    const sub = SUBJECT_MAP.get(subId) ?? SUBJECT_MAP.get('empty');
    const isNightClass = hour < 6 && subId !== 'sleep' && subId !== 'empty';
    const flag = isNightClass ? '×1.8' : '';
    return `
      <button
        type="button"
        class="tt-cell ${sub.cls}"
        data-hour="${hour}"
        aria-label="${DAY_LABELS[selectedDay]} ${fmtHour(hour)} ${sub.label}${flag ? ' 夜班1.8倍' : ''}"
      >
        <span class="tt-cell-hour num">${fmtHour(hour)}</span>
        <span class="tt-cell-sub">${sub.label}</span>
        <span class="tt-cell-flag num">${flag}</span>
      </button>
    `;
  }

  function render() {
    const state = getState();
    const daySlots = state.timetable[selectedDay] ?? Array(24).fill('empty');
    const stats = analyzeDayTimetable(daySlots);
    const teacherDaily = getPolicy(state.modules.curriculum)?.dailyCostCny ?? 850;
    const night = calcNightShiftExtraCost(stats.midnightClassCount, teacherDaily, state.students / 100);

    const warnParts = [`数学 ${stats.mathCount} 节`, `总课时 ${stats.totalClasses} 节`];
    if (stats.hasSingleSubjectOverload) warnParts.push('单科≥8节衰减且老师过劳');
    if (stats.midnightClassCount > 0) warnParts.push(`夜班附加 +¥${night.totalExtra}/天`);
    if (stats.shiftBioHours >= 4) warnParts.push(`生物钟偏 ${stats.shiftBioHours}h`);
    const isDanger = stats.hasSingleSubjectOverload || stats.midnightClassCount > 0 || stats.shiftBioHours >= 4;

    const wakeVal = state.routine?.wakeHour ?? 6;
    const lightsOutSlider =
      (state.routine?.lightsOutHour ?? 22) <= 2
        ? (state.routine?.lightsOutHour ?? 22) + 24
        : (state.routine?.lightsOutHour ?? 22);
    const napVal = state.routine?.napHours ?? 1;

    container.innerHTML = `
      <div class="tt-panel">
        <div class="tt-day-strip" role="tablist" aria-label="选择星期">
          ${DAY_LABELS.map(
            (lbl, i) => `
              <button type="button" role="tab" aria-selected="${i === selectedDay}" class="tt-day-btn ${i === selectedDay ? 'is-active' : ''}" data-day="${i}">${lbl}</button>
            `
          ).join('')}
        </div>

        <div class="tt-brush-bar" role="group" aria-label="科目画笔盘">
          ${SUBJECTS.map(
            (s) => `
              <button type="button" class="brush-btn ${s.cls} ${s.id === activeBrush ? 'is-active' : ''}" data-brush="${s.id}" aria-pressed="${s.id === activeBrush}">${s.label}</button>
            `
          ).join('')}
        </div>

        <div class="tt-warn-line num ${isDanger ? 'is-danger' : ''}">
          ${DAY_LABELS[selectedDay]} · ${warnParts.join(' · ')}
        </div>

        <div class="tt-grid">
          <div class="tt-col">
            <div class="tt-col-head">上午 00:00–11:00</div>
            ${Array.from({ length: 12 }, (_, h) => renderCell(h, daySlots[h])).join('')}
          </div>
          <div class="tt-col">
            <div class="tt-col-head">下午 12:00–23:00</div>
            ${Array.from({ length: 12 }, (_, i) => renderCell(i + 12, daySlots[i + 12])).join('')}
          </div>
        </div>

        <div class="tt-actions">
          <button type="button" class="tt-action-btn" data-act="copyWeek">复制到整周</button>
          <button type="button" class="tt-action-btn" data-act="toggleCopyPick">复制到指定天</button>
          <button type="button" class="tt-action-btn is-danger" data-act="clearDay">清空当天</button>
        </div>

        ${
          copyPickerOpen
            ? `
          <div class="tt-copy-picker">
            <div style="font-size:13px;font-weight:700;">将「${DAY_LABELS[selectedDay]}」复制到：</div>
            <div class="tt-copy-days">
              ${DAY_LABELS.map(
                (lbl, i) => `
                  <button type="button" class="tt-copy-day-chip ${pickedTargets.has(i) ? 'is-selected' : ''}" data-pick-day="${i}" ${i === selectedDay ? 'disabled' : ''}>${lbl.slice(1)}</button>
                `
              ).join('')}
            </div>
            <button type="button" class="tt-action-btn" data-act="confirmCopyPick">确认复制</button>
          </div>
        `
            : ''
        }

        <div class="routine-box">
          <h3 class="routine-title">作息时间（应用于当天）</h3>
          <label class="routine-row">
            <span>起床时刻</span>
            <input type="range" min="4" max="10" step="1" value="${wakeVal}" data-routine="wakeHour">
            <span class="routine-val" data-rval="wakeHour">${fmtHour(wakeVal)}</span>
          </label>
          <label class="routine-row">
            <span>熄灯时刻</span>
            <input type="range" min="20" max="26" step="1" value="${lightsOutSlider}" data-routine="lightsOutHour">
            <span class="routine-val" data-rval="lightsOutHour">${fmtLightsOut(lightsOutSlider)}</span>
          </label>
          <label class="routine-row">
            <span>午休时长</span>
            <input type="range" min="0" max="2" step="1" value="${napVal}" data-routine="napHours">
            <span class="routine-val" data-rval="napHours">${napVal} 小时</span>
          </label>
          <button type="button" class="tt-action-btn" data-act="applyRoutine">应用作息到${DAY_LABELS[selectedDay]}</button>
        </div>
      </div>
    `;

    // Day tabs
    container.querySelectorAll('[data-day]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedDay = Number(btn.dataset.day);
        pickedTargets.delete(selectedDay);
        render();
      });
    });

    // Brushes
    container.querySelectorAll('[data-brush]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeBrush = btn.dataset.brush;
        container.querySelectorAll('[data-brush]').forEach((b) => {
          const active = b.dataset.brush === activeBrush;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
      });
    });

    // Cells (click + drag paint)
    const paintHour = (hour) => {
      const current = getState().timetable[selectedDay][hour];
      if (current === activeBrush) return;
      onAction({ type: 'SET_TIMETABLE_CELL', day: selectedDay, hour, subject: activeBrush });
    };

    container.querySelectorAll('.tt-cell').forEach((cell) => {
      const hour = Number(cell.dataset.hour);
      cell.addEventListener('pointerdown', () => {
        isPainting = true;
        paintHour(hour);
      });
      cell.addEventListener('pointerenter', () => {
        if (isPainting) paintHour(hour);
      });
      cell.addEventListener('click', () => {
        paintHour(hour);
      });
    });

    // Bulk actions
    container.querySelector('[data-act="copyWeek"]').addEventListener('click', () => {
      onAction({ type: 'COPY_TIMETABLE_DAY', fromDay: selectedDay, targetDays: [0, 1, 2, 3, 4, 5, 6] });
    });
    container.querySelector('[data-act="toggleCopyPick"]').addEventListener('click', () => {
      copyPickerOpen = !copyPickerOpen;
      render();
    });
    container.querySelector('[data-act="clearDay"]').addEventListener('click', () => {
      onAction({ type: 'CLEAR_TIMETABLE_DAY', day: selectedDay });
    });

    if (copyPickerOpen) {
      container.querySelectorAll('[data-pick-day]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const d = Number(btn.dataset.pickDay);
          if (pickedTargets.has(d)) pickedTargets.delete(d);
          else pickedTargets.add(d);
          render();
        });
      });
      container.querySelector('[data-act="confirmCopyPick"]').addEventListener('click', () => {
        const targets = [...pickedTargets].filter((d) => d !== selectedDay);
        copyPickerOpen = false;
        if (targets.length > 0) {
          onAction({ type: 'COPY_TIMETABLE_DAY', fromDay: selectedDay, targetDays: targets });
        } else {
          render();
        }
      });
    }

    // Routine sliders
    const wakeInput = container.querySelector('[data-routine="wakeHour"]');
    const lightsInput = container.querySelector('[data-routine="lightsOutHour"]');
    const napInput = container.querySelector('[data-routine="napHours"]');

    wakeInput.addEventListener('input', () => {
      container.querySelector('[data-rval="wakeHour"]').textContent = fmtHour(Number(wakeInput.value));
    });
    lightsInput.addEventListener('input', () => {
      container.querySelector('[data-rval="lightsOutHour"]').textContent = fmtLightsOut(Number(lightsInput.value));
    });
    napInput.addEventListener('input', () => {
      container.querySelector('[data-rval="napHours"]').textContent = `${napInput.value} 小时`;
    });

    container.querySelector('[data-act="applyRoutine"]').addEventListener('click', () => {
      const lightsHour = Number(lightsInput.value) % 24;
      onAction({
        type: 'SET_ROUTINE',
        day: selectedDay,
        wakeHour: Number(wakeInput.value),
        lightsOutHour: lightsHour,
        napHours: Number(napInput.value),
      });
    });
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
    destroy() {
      window.removeEventListener('pointerup', stopPaint);
    },
  };
}
