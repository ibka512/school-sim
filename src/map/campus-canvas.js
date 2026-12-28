import { CLASS_SUBJECT_SET } from '../engine/formulas.js';

const BUILDINGS = [
  { id: 'teaching', name: '教学楼', tab: 'timetable', rx: 0.05, ry: 0.09, rw: 0.36, rh: 0.34, roof: '#6F8796' },
  { id: 'field', name: '操场', tab: 'timetable', rx: 0.45, ry: 0.09, rw: 0.27, rh: 0.34, roof: '#7FA373' },
  { id: 'dorm', name: '宿舍楼', tab: 'facilities', rx: 0.75, ry: 0.09, rw: 0.20, rh: 0.35, roof: '#C96850' },
  { id: 'canteen', name: '食堂', tab: 'canteen', rx: 0.06, ry: 0.54, rw: 0.28, rh: 0.33, roof: '#B87B4C' },
  { id: 'toilet', name: '厕所', tab: 'facilities', rx: 0.42, ry: 0.62, rw: 0.14, rh: 0.20, roof: '#8E8A7E' },
  { id: 'gate', name: '校门', tab: 'security', rx: 0.66, ry: 0.58, rw: 0.26, rh: 0.28, roof: '#5C584F' },
];

const BUBBLES = {
  class: ['快跑上课铃响了', '黑板写满了', '这节还是数学？'],
  midnight: ['凌晨三点还在求导', '对面以为在拍夜戏', '眼睛快闭上了'],
  pe: ['快抢篮球场', '今天没被占课'],
  sleep: ['熄灯别聊了', '谁在打呼噜'],
  toilet: ['6个坑排到门口了', '谁带纸了吗'],
  canteen: ['今天打什么菜', '快冲食堂'],
  teacher: ['嗓子冒烟了', '先歇口气'],
};

function getBuildingCenter(b, w, h) {
  return {
    x: (b.rx + b.rw * 0.5) * w,
    y: (b.ry + b.rh * 0.55) * h,
  };
}

function pickBuildingBySlot(slot, idx) {
  if (slot === 'pe') return 'field';
  if (slot === 'sleep') return 'dorm';
  if (CLASS_SUBJECT_SET.has(slot)) return idx % 10 === 0 ? 'toilet' : 'teaching';
  const mod = idx % 4;
  if (mod === 0) return 'canteen';
  if (mod === 1) return 'toilet';
  if (mod === 2) return 'field';
  return 'gate';
}

function createActors(count = 20) {
  const list = [];
  for (let i = 0; i < count; i++) {
    const isTeacher = i < 2;
    list.push({
      id: i,
      isTeacher,
      x: 0.15 + ((i * 37) % 70) / 100,
      y: 0.45 + ((i * 19) % 14) / 100,
      tx: 0.2 + ((i * 23) % 60) / 100,
      ty: 0.28 + ((i * 29) % 45) / 100,
      speed: isTeacher ? 0.08 : 0.12 + (i % 3) * 0.02,
      walkPhase: i * 0.9,
      bubble: '',
      bubbleTimer: 0,
      targetBuilding: 'teaching',
    });
  }
  return list;
}

export function mountCampusCanvas(canvas, { getState, getClockMinutes, onBuildingClick }) {
  const ctx = canvas.getContext('2d');
  const actors = createActors(20);
  let width = 390;
  let height = 184;
  let lastHour = -1;
  let bubbleCooldown = 1.2;
  let hoverBuildingId = null;
  let hitFlash = { id: null, timer: 0 };

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(240, Math.floor(rect.width));
    height = Math.max(150, Math.floor(rect.height));
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  resize();
  window.addEventListener('resize', resize);

  function retargetActors(state, hour) {
    const dayIdx = state.day % 7;
    const slot = state.timetable?.[dayIdx]?.[hour] ?? 'empty';
    const isMidnightClass = hour < 6 && CLASS_SUBJECT_SET.has(slot);

    for (const a of actors) {
      const bId = a.isTeacher
        ? CLASS_SUBJECT_SET.has(slot) ? 'teaching' : 'canteen'
        : pickBuildingBySlot(slot, a.id);
      a.targetBuilding = bId;
      const b = BUILDINGS.find((it) => it.id === bId) ?? BUILDINGS[0];
      const jitterX = (((a.id * 17 + hour * 7) % 10) / 10 - 0.5) * b.rw * 0.55;
      const jitterY = (((a.id * 13 + hour * 5) % 10) / 10 - 0.5) * b.rh * 0.25;
      a.tx = Math.max(0.06, Math.min(0.94, b.rx + b.rw * 0.5 + jitterX));
      a.ty = Math.max(0.16, Math.min(0.88, b.ry + b.rh * 0.85 + jitterY));

      if (a.id === 2 && isMidnightClass) {
        a.bubble = '凌晨三点还在求导';
        a.bubbleTimer = 3.5;
      }
    }
  }

  function spawnRandomBubble(state, hour) {
    const dayIdx = state.day % 7;
    const slot = state.timetable?.[dayIdx]?.[hour] ?? 'empty';
    const isMidnightClass = hour < 6 && CLASS_SUBJECT_SET.has(slot);
    const pick = actors[(hour + state.day + Math.floor(performance.now() / 1000)) % actors.length];

    let pool = BUBBLES.canteen;
    if (pick.isTeacher) pool = BUBBLES.teacher;
    else if (pick.targetBuilding === 'toilet' && state.modules.toilet === 'W1') pool = BUBBLES.toilet;
    else if (isMidnightClass) pool = BUBBLES.midnight;
    else if (slot === 'pe') pool = BUBBLES.pe;
    else if (slot === 'sleep') pool = BUBBLES.sleep;
    else if (CLASS_SUBJECT_SET.has(slot)) pool = BUBBLES.class;

    pick.bubble = pool[(pick.id + state.day) % pool.length];
    pick.bubbleTimer = 2.8;
  }

  function drawBuilding(b, isNight, isMidnightClass, isToiletW1, t) {
    const x = Math.round(b.rx * width);
    const y = Math.round(b.ry * height);
    const w = Math.round(b.rw * width);
    const h = Math.round(b.rh * height);
    const highlighted = hoverBuildingId === b.id || hitFlash.id === b.id;

    // Ground shadow
    ctx.fillStyle = 'rgba(35, 35, 32, 0.16)';
    ctx.fillRect(x + 3, y + 4, w, h);

    if (b.id === 'field') {
      ctx.fillStyle = '#C9C5B9';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#7E9F6C';
      ctx.fillRect(x + 7, y + 7, w - 14, h - 14);
      ctx.strokeStyle = '#FAF7F0';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 9, y + 9, w - 18, h - 18);
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h / 2, Math.min(w, h) * 0.16, 0, Math.PI * 2);
      ctx.stroke();
    } else if (b.id === 'gate') {
      ctx.fillStyle = '#C9C5B9';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#E6DFCE';
      ctx.fillRect(x + 6, y + h - 18, 14, 14);
      ctx.fillRect(x + w - 20, y + h - 18, 14, 14);
      ctx.fillStyle = '#5C584F';
      ctx.fillRect(x + 20, y + h - 13, w - 40, 4);
      ctx.fillStyle = '#B8332A';
      ctx.fillRect(x + w / 2 - 14, y + h - 22, 28, 6);
    } else {
      const roofH = Math.max(14, Math.round(h * 0.42));
      ctx.fillStyle = b.roof;
      ctx.fillRect(x, y, w, roofH);
      ctx.fillStyle = '#E6DFCE';
      ctx.fillRect(x, y + roofH, w, h - roofH);

      const cols = b.id === 'teaching' ? 4 : b.id === 'toilet' ? 1 : 2;
      const winW = Math.max(6, Math.floor((w - 14 - (cols - 1) * 4) / cols));
      const winH = Math.max(5, Math.floor((h - roofH - 12) * 0.52));
      for (let i = 0; i < cols; i++) {
        const wx = x + 7 + i * (winW + 4);
        const wy = y + roofH + 5;
        if (b.id === 'teaching' && isMidnightClass) {
          ctx.fillStyle = '#F7DC6F';
        } else if (isNight && b.id === 'dorm') {
          ctx.fillStyle = i % 2 === 0 ? '#D9C27B' : '#3C4658';
        } else {
          ctx.fillStyle = isNight ? '#3C4658' : '#7E95A6';
        }
        ctx.fillRect(wx, wy, winW, winH);
      }

      if (b.id === 'toilet' && isToiletW1) {
        const dy = Math.sin(t * 2.5) * 3;
        ctx.fillStyle = '#6E7F4B';
        ctx.fillRect(x + w / 2 - 6, y - 5 + dy, 3, 4);
        ctx.fillRect(x + w / 2 + 2, y - 8 - dy, 3, 4);
      }
    }

    ctx.strokeStyle = highlighted ? '#B8332A' : '#232320';
    ctx.lineWidth = highlighted ? 2.5 : 1.5;
    ctx.strokeRect(x, y, w, h);

    const labelText = b.id === 'toilet' ? '厕所(小)' : b.name;
    ctx.font = 'bold 12px system-ui, -apple-system, sans-serif';
    const tw = ctx.measureText(labelText).width;
    const lx = x + w / 2 - tw / 2 - 4;
    const ly = y + h - 18;
    ctx.fillStyle = '#FAF7F0';
    ctx.fillRect(lx, ly, tw + 8, 16);
    ctx.strokeStyle = '#232320';
    ctx.lineWidth = 1;
    ctx.strokeRect(lx, ly, tw + 8, 16);
    ctx.fillStyle = '#232320';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, x + w / 2, ly + 8);
  }

  function drawActor(a, t) {
    const px = Math.round(a.x * width);
    const py = Math.round(a.y * height);
    const step = Math.sin(t * 8 + a.walkPhase) > 0 ? 1 : -1;

    ctx.fillStyle = 'rgba(35, 35, 32, 0.25)';
    ctx.fillRect(px - 3, py + 4, 6, 2);

    ctx.fillStyle = '#232320';
    ctx.fillRect(px - 2, py + 2 + (step > 0 ? 0 : 1), 2, 3);
    ctx.fillRect(px + 1, py + 2 + (step > 0 ? 1 : 0), 2, 3);

    ctx.fillStyle = a.isTeacher ? '#5C584F' : '#3C6E9C';
    ctx.fillRect(px - 3, py - 4, 6, 6);
    if (!a.isTeacher) {
      ctx.fillStyle = '#FAF7F0';
      ctx.fillRect(px - 2, py - 3, 4, 2);
    }

    ctx.fillStyle = '#F2D2B6';
    ctx.fillRect(px - 2, py - 9, 4, 4);
    ctx.fillStyle = '#232320';
    ctx.fillRect(px - 2, py - 10, 4, 2);
  }

  function drawBubble(a) {
    if (!a.bubble || a.bubbleTimer <= 0) return;
    const px = Math.round(a.x * width);
    const py = Math.round(a.y * height) - 18;
    ctx.font = '12px system-ui, -apple-system, sans-serif';
    const tw = ctx.measureText(a.bubble).width;
    const bw = tw + 10;
    const bh = 18;
    const bx = Math.max(4, Math.min(width - bw - 4, Math.round(px - bw / 2)));
    const by = Math.max(4, py - bh);

    ctx.fillStyle = '#FAF7F0';
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = '#232320';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, bw, bh);
    ctx.fillStyle = '#232320';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(a.bubble, bx + 5, by + bh / 2);
  }

  // Exact hit first, then expanded minimum 64x64px logical hit area fallback for small buildings (e.g. toilet)
  function findBuildingAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const rwScale = rect.width || width;
    const rhScale = rect.height || height;

    const exact = BUILDINGS.find((b) => {
      const bx = b.rx * rwScale;
      const by = b.ry * rhScale;
      const bw = b.rw * rwScale;
      const bh = b.rh * rhScale;
      return px >= bx && px <= bx + bw && py >= by && py <= by + bh;
    });
    if (exact) return exact;

    let best = null;
    let bestDist = Infinity;
    for (const b of BUILDINGS) {
      const cx = (b.rx + b.rw * 0.5) * rwScale;
      const cy = (b.ry + b.rh * 0.5) * rhScale;
      const halfW = Math.max(32, (b.rw * rwScale) * 0.5);
      const halfH = Math.max(32, (b.rh * rhScale) * 0.5);
      if (Math.abs(px - cx) <= halfW && Math.abs(py - cy) <= halfH) {
        const d = Math.hypot(px - cx, py - cy);
        if (d < bestDist) {
          bestDist = d;
          best = b;
        }
      }
    }
    return best;
  }

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const b = findBuildingAt(e.clientX, e.clientY);
    hoverBuildingId = b ? b.id : null;
  });

  canvas.addEventListener('pointerleave', () => {
    hoverBuildingId = null;
  });

  canvas.addEventListener('click', (e) => {
    const b = findBuildingAt(e.clientX, e.clientY);
    if (!b) return;
    hitFlash = { id: b.id, timer: 0.25 };
    if (onBuildingClick) onBuildingClick(b);
  });

  return {
    render(dtSec, nowSec) {
      const state = getState();
      const clockMinutes = getClockMinutes();
      const hour = ((Math.floor(clockMinutes / 60) % 24) + 24) % 24;
      const dayIdx = state.day % 7;
      const slot = state.timetable?.[dayIdx]?.[hour] ?? 'empty';
      const isNight = hour >= 21 || hour < 6;
      const isMidnightClass = hour < 6 && CLASS_SUBJECT_SET.has(slot);
      const isToiletW1 = state.modules.toilet === 'W1';

      if (hour !== lastHour) {
        lastHour = hour;
        retargetActors(state, hour);
      }

      if (hitFlash.timer > 0) {
        hitFlash.timer = Math.max(0, hitFlash.timer - dtSec);
        if (hitFlash.timer === 0) hitFlash.id = null;
      }

      bubbleCooldown -= dtSec;
      if (bubbleCooldown <= 0) {
        spawnRandomBubble(state, hour);
        bubbleCooldown = 2.6;
      }

      for (const a of actors) {
        const dx = a.tx - a.x;
        const dy = a.ty - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.008) {
          const step = Math.min(dist, a.speed * dtSec);
          a.x += (dx / dist) * step;
          a.y += (dy / dist) * step;
        }
        if (a.bubbleTimer > 0) {
          a.bubbleTimer = Math.max(0, a.bubbleTimer - dtSec);
        }
      }

      ctx.fillStyle = '#8FB37C';
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = '#7FA26D';
      for (let gx = 10; gx < width; gx += 28) {
        for (let gy = 14; gy < height; gy += 28) {
          ctx.fillRect(gx, gy, 3, 2);
        }
      }

      ctx.fillStyle = '#C9C5B9';
      ctx.fillRect(0, Math.round(height * 0.46), width, Math.round(height * 0.07));
      ctx.fillRect(Math.round(width * 0.37), Math.round(height * 0.46), Math.round(width * 0.05), Math.round(height * 0.54));
      ctx.fillRect(Math.round(width * 0.72), Math.round(height * 0.46), Math.round(width * 0.05), Math.round(height * 0.14));

      for (const b of BUILDINGS) {
        drawBuilding(b, isNight, isMidnightClass, isToiletW1, nowSec);
      }

      const sorted = [...actors].sort((a, b) => a.y - b.y);
      for (const a of sorted) drawActor(a, nowSec);

      if (isNight) {
        ctx.fillStyle = isMidnightClass ? 'rgba(30, 40, 59, 0.36)' : 'rgba(30, 40, 59, 0.44)';
        ctx.fillRect(0, 0, width, height);
        if (isMidnightClass) {
          const tb = BUILDINGS[0];
          const x = Math.round(tb.rx * width);
          const y = Math.round(tb.ry * height);
          const w = Math.round(tb.rw * width);
          const h = Math.round(tb.rh * height);
          const roofH = Math.max(14, Math.round(h * 0.42));
          ctx.fillStyle = 'rgba(247, 220, 111, 0.85)';
          const cols = 4;
          const winW = Math.max(6, Math.floor((w - 14 - (cols - 1) * 4) / cols));
          const winH = Math.max(5, Math.floor((h - roofH - 12) * 0.52));
          for (let i = 0; i < cols; i++) {
            ctx.fillRect(x + 7 + i * (winW + 4), y + roofH + 5, winW, winH);
          }
        }
      }

      for (const a of sorted) drawBubble(a);
    },
    destroy() {
      window.removeEventListener('resize', resize);
    },
    resize() {
      resize();
    },
    getBuildingCenters() {
      return BUILDINGS.map((b) => ({ id: b.id, ...getBuildingCenter(b, width, height) }));
    },
  };
}
