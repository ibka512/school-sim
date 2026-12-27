export const EVENT_TAB_MAP = {
  EV01: 'facilities',
  EV02: 'facilities',
  EV03: 'timetable',
  EV04: 'timetable',
  EV05: 'facilities',
  EV06: 'facilities',
  EV07: 'canteen',
  EV08: 'timetable',
  EV09: 'facilities',
  EV10: 'timetable',
  EV11: 'facilities',
  EV21: 'facilities',
  EV22: 'facilities',
  EV23: 'facilities',
  EV24: 'timetable',
  EV25: 'timetable',
  EV26: 'timetable',
  EV27: 'timetable',
  EV28: 'timetable',
  EV29: 'facilities',
  EV32: 'canteen',
  EV33: 'canteen',
  EV34: 'canteen',
  EV36: 'security',
  EV37: 'security',
  EV38: 'security',
  EV39: 'security',
  EV43: 'docs',
  EV44: 'docs',
  EV45: 'docs',
};

function shortenCopy(text, maxLen = 28) {
  const clean = String(text ?? '').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen)}…`;
}

export function buildDanmakuPool(events = []) {
  return events
    .filter((ev) => ev && ev.sampleCopy)
    .map((ev) => ({
      id: ev.id,
      text: shortenCopy(ev.sampleCopy, 28),
      fullCopy: ev.sampleCopy,
      category: ev.category ?? '负向',
      targetTab: EVENT_TAB_MAP[ev.id] ?? 'docs',
      urgent: false,
    }));
}

export function createDanmakuQueue(events = []) {
  const pool = buildDanmakuPool(events);
  const urgent = [];
  let cursor = 0;

  return {
    pushUrgent(ev) {
      if (!ev) return;
      urgent.unshift({
        id: ev.id,
        text: shortenCopy(ev.sampleCopy || ev.name, 28),
        fullCopy: ev.sampleCopy || ev.name,
        category: ev.category ?? '负向',
        targetTab: EVENT_TAB_MAP[ev.id] ?? 'docs',
        urgent: true,
      });
      if (urgent.length > 8) urgent.pop();
    },
    next() {
      if (urgent.length > 0) return urgent.shift();
      if (pool.length === 0) return null;
      const item = pool[cursor % pool.length];
      cursor += 1;
      return item;
    },
    list(limit = 16) {
      return [...urgent, ...pool].slice(0, limit);
    },
  };
}

export function mountDanmaku(container, { events, onJumpTab }) {
  const queue = createDanmakuQueue(events);
  let collapsed = false;

  container.className = 'danmaku-bar';
  container.innerHTML = `
    <div class="danmaku-head">
      <span class="danmaku-head-label">校园墙实时吐槽（点弹幕跳面板）</span>
      <button type="button" class="danmaku-toggle" data-el="toggleBtn" aria-expanded="true">收起</button>
    </div>
    <div class="danmaku-tracks" data-el="tracks">
      <div class="danmaku-track" data-el="trackA"></div>
      <div class="danmaku-track danmaku-track--slow" data-el="trackB"></div>
    </div>
  `;

  const toggleBtn = container.querySelector('[data-el="toggleBtn"]');
  const trackA = container.querySelector('[data-el="trackA"]');
  const trackB = container.querySelector('[data-el="trackB"]');

  function renderItems() {
    const items = queue.list(14);
    const makeChip = (it) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'danmaku-item';
      if (it.urgent) btn.classList.add('is-urgent');
      else if (it.category === '正向') btn.classList.add('is-positive');
      btn.textContent = it.text;
      btn.dataset.targetTab = it.targetTab;
      btn.addEventListener('click', () => {
        if (onJumpTab) onJumpTab(it.targetTab, it);
      });
      return btn;
    };

    trackA.innerHTML = '';
    trackB.innerHTML = '';
    items.forEach((it, idx) => {
      (idx % 2 === 0 ? trackA : trackB).appendChild(makeChip(it));
    });
  }

  toggleBtn.addEventListener('click', () => {
    collapsed = !collapsed;
    container.classList.toggle('is-collapsed', collapsed);
    toggleBtn.textContent = collapsed ? '展开' : '收起';
    toggleBtn.setAttribute('aria-expanded', String(!collapsed));
  });

  renderItems();

  return {
    pushUrgent(ev) {
      queue.pushUrgent(ev);
      renderItems();
    },
    getItems() {
      return queue.list(14).map((it) => it.text);
    },
    isCollapsed() {
      return collapsed;
    },
  };
}
