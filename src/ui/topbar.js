function formatMoney(amount) {
  const n = Math.round(amount);
  const abs = Math.abs(n).toLocaleString('zh-CN');
  return n < 0 ? `-¥${abs}` : `¥${abs}`;
}

function getSatFace(sat) {
  if (sat >= 70) return { emoji: '😊', cls: 'is-safe' };
  if (sat >= 40) return { emoji: '😐', cls: 'is-warn' };
  return { emoji: '😠', cls: 'is-danger' };
}

function formatClock(clockMinutes) {
  const total = ((Math.floor(clockMinutes) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(total / 60)).padStart(2, '0');
  const mm = String(total % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function triggerFlash(el, cls) {
  el.classList.remove('flash-up', 'flash-down');
  void el.offsetWidth;
  el.classList.add(cls);
}

export function mountTopbar(container, { onSpeedChange, onRequestRestart }) {
  container.innerHTML = `
    <div class="topbar-row-1">
      <div class="seal-brand">县第二中学</div>
      <div class="topbar-metric" aria-label="资金余额与日收支">
        <span class="topbar-cash-main num" data-el="cash">¥50,000</span>
        <span class="topbar-cash-delta num is-neg" data-el="dailyDelta">-800/天</span>
      </div>
      <div class="topbar-sat num is-warn" data-el="sat" aria-label="满意度">50 😐</div>
      <button type="button" class="menu-btn" data-el="menuBtn" aria-expanded="false" aria-label="打开局务菜单">局务</button>
    </div>
    <div class="topbar-row-2">
      <div class="topbar-time">
        <span class="topbar-clock num" data-el="clock">第 1 天 06:30</span>
        <span class="topbar-grant num" data-el="grant">距拨款 14 天</span>
      </div>
      <div class="speed-group" role="group" aria-label="时间流速控制">
        <button type="button" class="speed-btn" data-speed="0">暂停</button>
        <button type="button" class="speed-btn is-active" data-speed="1">1x</button>
        <button type="button" class="speed-btn" data-speed="2">2x</button>
        <button type="button" class="speed-btn" data-speed="4">4x</button>
      </div>
    </div>
  `;

  const drawer = document.createElement('div');
  drawer.className = 'office-drawer';
  drawer.setAttribute('role', 'dialog');
  drawer.setAttribute('aria-label', '局务菜单');
  drawer.innerHTML = `
    <h2 class="office-title">校长局务简报</h2>
    <div class="office-kv"><span>考核均分</span><strong class="num" data-el="acad">62.0</strong></div>
    <div class="office-kv"><span>上级评价</span><strong class="num" data-el="sup">60</strong></div>
    <div class="office-kv"><span>教师疲劳</span><strong class="num" data-el="tfat">20</strong></div>
    <div class="office-kv"><span>政策折腾度</span><strong class="num" data-el="churn">0</strong></div>
    <div class="office-kv"><span>生物钟偏移</span><strong class="num" data-el="shiftBio">0h</strong></div>
    <button type="button" class="office-restart-btn" data-el="restartBtn">重开新局</button>
  `;
  container.parentElement.appendChild(drawer);

  const cashEl = container.querySelector('[data-el="cash"]');
  const deltaEl = container.querySelector('[data-el="dailyDelta"]');
  const satEl = container.querySelector('[data-el="sat"]');
  const clockEl = container.querySelector('[data-el="clock"]');
  const grantEl = container.querySelector('[data-el="grant"]');
  const menuBtn = container.querySelector('[data-el="menuBtn"]');
  const speedBtns = Array.from(container.querySelectorAll('.speed-btn'));

  const acadEl = drawer.querySelector('[data-el="acad"]');
  const supEl = drawer.querySelector('[data-el="sup"]');
  const tfatEl = drawer.querySelector('[data-el="tfat"]');
  const churnEl = drawer.querySelector('[data-el="churn"]');
  const shiftBioEl = drawer.querySelector('[data-el="shiftBio"]');
  const restartBtn = drawer.querySelector('[data-el="restartBtn"]');

  let lastCash = null;
  let lastSat = null;
  let menuOpen = false;

  const setMenuOpen = (open) => {
    menuOpen = open;
    drawer.classList.toggle('is-open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
  };

  menuBtn.addEventListener('click', () => setMenuOpen(!menuOpen));
  restartBtn.addEventListener('click', () => {
    setMenuOpen(false);
    onRequestRestart();
  });

  for (const btn of speedBtns) {
    btn.addEventListener('click', () => {
      const s = Number(btn.dataset.speed);
      onSpeedChange(s);
    });
  }

  return {
    update({ state, clockMinutes, speed, dailyNetEstimate }) {
      const cash = Math.round(state.cash);
      cashEl.textContent = formatMoney(cash);
      if (lastCash !== null && cash !== lastCash) {
        triggerFlash(cashEl, cash > lastCash ? 'flash-up' : 'flash-down');
      }
      lastCash = cash;

      const net = Math.round(dailyNetEstimate);
      deltaEl.textContent = `${net >= 0 ? '+' : ''}${net}/天`;
      deltaEl.classList.toggle('is-neg', net < 0);
      deltaEl.classList.toggle('is-pos', net > 0);

      const satVal = Math.round(state.satisfaction.school);
      const face = getSatFace(satVal);
      satEl.textContent = `${satVal} ${face.emoji}`;
      satEl.className = `topbar-sat num ${face.cls}`;
      if (lastSat !== null && satVal !== lastSat) {
        triggerFlash(satEl, satVal > lastSat ? 'flash-up' : 'flash-down');
      }
      lastSat = satVal;

      const displayDay = state.day + 1;
      clockEl.textContent = `第 ${displayDay} 天 ${formatClock(clockMinutes)}`;

      const mod = state.day % 15;
      const daysToGrant = mod === 0 ? 15 : 15 - mod;
      grantEl.textContent = `距拨款 ${daysToGrant} 天`;

      for (const btn of speedBtns) {
        btn.classList.toggle('is-active', Number(btn.dataset.speed) === speed);
      }

      acadEl.textContent = state.stats.academics.toFixed(1);
      supEl.textContent = String(Math.round(state.stats.supervisor));
      tfatEl.textContent = String(Math.round(state.stats.teacherFatigue ?? 20));
      churnEl.textContent = String(Math.round(state.churn));
      shiftBioEl.textContent = `${state.hiddenNeeds.N06 ?? 0}h`;
    },
    closeMenu() {
      setMenuOpen(false);
    },
  };
}
