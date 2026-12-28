function formatMoney(amount) {
  const n = Math.round(amount);
  const abs = Math.abs(n).toLocaleString('zh-CN');
  return n < 0 ? `-¥${abs}` : `¥${abs}`;
}

function getSatStatus(sat) {
  if (sat >= 70) return { label: '稳', cls: 'is-safe' };
  if (sat >= 40) return { label: '忧', cls: 'is-warn' };
  return { label: '危', cls: 'is-danger' };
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

export function mountTopbar(container, { speedContainer, sheet, onSpeedChange, onRequestRestart, onOpenDocs }) {
  container.innerHTML = `
    <div class="topbar-slim">
      <div class="seal-brand" aria-label="县第二中学">二中</div>
      <div class="topbar-kpi" aria-label="资金余额与日收支">
        <span class="kpi-main num" data-el="cash">¥50,000</span>
        <span class="kpi-sub num is-neg" data-el="dailyDelta">-800/天</span>
      </div>
      <div class="topbar-kpi topbar-kpi-sat" aria-label="满意度">
        <span class="kpi-sat-line num is-warn" data-el="sat">
          <span class="sat-dot" aria-hidden="true"></span>
          <span data-el="satNum">50</span>
          <span data-el="satWord">忧</span>
        </span>
        <span class="kpi-sub">满意</span>
      </div>
      <div class="topbar-kpi topbar-kpi-time" aria-label="当前天数与时刻">
        <span class="kpi-main num" data-el="dayLabel">第 1 天</span>
        <span class="kpi-sub num" data-el="clockTime">06:30</span>
      </div>
      <button type="button" class="detail-btn" data-el="detailBtn" aria-label="查看局务详情">详情</button>
    </div>
  `;

  if (speedContainer) {
    speedContainer.innerHTML = `
      <div class="speed-meta num" data-el="grant">距拨款 15 天</div>
      <div class="speed-group" role="group" aria-label="时间流速控制">
        <button type="button" class="speed-btn" data-speed="0">暂停</button>
        <button type="button" class="speed-btn is-active" data-speed="1">1x</button>
        <button type="button" class="speed-btn" data-speed="2">2x</button>
        <button type="button" class="speed-btn" data-speed="4">4x</button>
      </div>
    `;
  }

  const cashEl = container.querySelector('[data-el="cash"]');
  const deltaEl = container.querySelector('[data-el="dailyDelta"]');
  const satWrapEl = container.querySelector('[data-el="sat"]');
  const satNumEl = container.querySelector('[data-el="satNum"]');
  const satWordEl = container.querySelector('[data-el="satWord"]');
  const dayLabelEl = container.querySelector('[data-el="dayLabel"]');
  const clockTimeEl = container.querySelector('[data-el="clockTime"]');
  const detailBtn = container.querySelector('[data-el="detailBtn"]');

  const grantEl = speedContainer?.querySelector('[data-el="grant"]') ?? null;
  const speedBtns = speedContainer ? Array.from(speedContainer.querySelectorAll('.speed-btn')) : [];

  let lastCash = null;
  let lastSat = null;
  let latestSnapshot = null;

  function openDetailSheet() {
    if (!sheet || !latestSnapshot) return;
    const { state, dailyNetEstimate, clockMinutes } = latestSnapshot;
    const mod = state.day % 15;
    const daysToGrant = mod === 0 ? 15 : 15 - mod;
    const net = Math.round(dailyNetEstimate);
    const satVal = Math.round(state.satisfaction.school);

    const docsCount = Array.isArray(state.triggeredEvents) ? state.triggeredEvents.length : 0;
    const pendingCount = Array.isArray(state.pendingEvents) ? state.pendingEvents.length : 0;

    const bodyHtml = `
      <div class="detail-grid num">
        <div class="detail-row"><span>当前时刻</span><strong>第 ${state.day + 1} 天 ${formatClock(clockMinutes)}</strong></div>
        <div class="detail-row"><span>账面资金</span><strong>${formatMoney(state.cash)}</strong></div>
        <div class="detail-row"><span>日收支估算</span><strong class="${net < 0 ? 'is-neg' : 'is-pos'}">${net >= 0 ? '+' : ''}${net}/天</strong></div>
        <div class="detail-row"><span>距下次拨款</span><strong>${daysToGrant} 天</strong></div>
        <div class="detail-row"><span>综合满意度</span><strong>${satVal}</strong></div>
        <div class="detail-row"><span>考核均分</span><strong>${state.stats.academics.toFixed(1)}</strong></div>
        <div class="detail-row"><span>上级评价</span><strong>${Math.round(state.stats.supervisor)}</strong></div>
        <div class="detail-row"><span>教师疲劳</span><strong>${Math.round(state.stats.teacherFatigue ?? 20)}</strong></div>
        <div class="detail-row"><span>政策折腾度</span><strong>${Math.round(state.churn)}</strong></div>
        <div class="detail-row"><span>生物钟偏移</span><strong>${state.hiddenNeeds.N06 ?? 0}h</strong></div>
      </div>
      <div class="sheet-action-stack">
        <button type="button" class="btn-plain sheet-primary-btn" data-act="openDocs">
          红头公文留档（${docsCount} 条${pendingCount > 0 ? ` · 待阅 ${pendingCount}` : ''}）
        </button>
        <button type="button" class="btn-danger-outline sheet-primary-btn" data-act="restart">重开新局</button>
      </div>
    `;

    sheet.open({
      title: '校长局务简报',
      subtitle: '县第二中学 · 实时财务与公文入口',
      bodyHtml,
      dismissible: true,
      onMount(bodyEl, { close }) {
        bodyEl.querySelector('[data-act="openDocs"]').addEventListener('click', () => {
          close();
          if (typeof onOpenDocs === 'function') onOpenDocs();
        });
        bodyEl.querySelector('[data-act="restart"]').addEventListener('click', () => {
          close();
          onRequestRestart();
        });
      },
    });
  }

  detailBtn.addEventListener('click', openDetailSheet);

  for (const btn of speedBtns) {
    btn.addEventListener('click', () => {
      onSpeedChange(Number(btn.dataset.speed));
    });
  }

  return {
    update({ state, clockMinutes, speed, dailyNetEstimate }) {
      latestSnapshot = { state, clockMinutes, speed, dailyNetEstimate };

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
      const status = getSatStatus(satVal);
      satNumEl.textContent = String(satVal);
      satWordEl.textContent = status.label;
      satWrapEl.className = `kpi-sat-line num ${status.cls}`;
      if (lastSat !== null && satVal !== lastSat) {
        triggerFlash(satWrapEl, satVal > lastSat ? 'flash-up' : 'flash-down');
      }
      lastSat = satVal;

      dayLabelEl.textContent = `第 ${state.day + 1} 天`;
      clockTimeEl.textContent = formatClock(clockMinutes);

      if (grantEl) {
        const mod = state.day % 15;
        const daysToGrant = mod === 0 ? 15 : 15 - mod;
        grantEl.textContent = `距拨款 ${daysToGrant} 天`;
      }

      for (const btn of speedBtns) {
        const active = Number(btn.dataset.speed) === speed;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      }
    },
    closeMenu() {
      if (sheet && sheet.isOpen()) sheet.close();
    },
  };
}
