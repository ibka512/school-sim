export function createModalQueue() {
  const items = [];

  return {
    enqueue(event) {
      if (!event) return;
      items.push(event);
    },
    enqueueMany(list = []) {
      for (const ev of list) {
        if (ev) items.push(ev);
      }
    },
    peek() {
      return items[0] ?? null;
    },
    dismiss() {
      return items.shift() ?? null;
    },
    size() {
      return items.length;
    },
    clear() {
      items.length = 0;
    },
    getText() {
      const top = items[0];
      if (!top) return '';
      return `${top.id} ${top.name}\n${top.sampleCopy ?? ''}`.trim();
    },
  };
}

function fmtDelta(val, suffix = '', isMoney = false) {
  const n = Number(val) || 0;
  if (n === 0) return { text: '无变化', cls: '' };
  if (isMoney) {
    const sign = n > 0 ? '+' : '-';
    return {
      text: `${sign}¥${Math.abs(Math.round(n)).toLocaleString('zh-CN')}`,
      cls: n > 0 ? 'is-pos' : 'is-neg',
    };
  }
  const sign = n > 0 ? '+' : '';
  return {
    text: `${sign}${n}${suffix}`,
    cls: n > 0 ? 'is-pos' : 'is-neg',
  };
}

function releaseFocusInside(container, restoreEl = null) {
  const active = document.activeElement;
  if (active instanceof HTMLElement && container.contains(active)) {
    active.blur();
  }
  if (
    restoreEl instanceof HTMLElement &&
    restoreEl.isConnected &&
    !container.contains(restoreEl) &&
    !restoreEl.closest('[inert]')
  ) {
    try {
      restoreEl.focus({ preventScroll: true });
    } catch {
      // Ignore focus restoration errors on detached/hidden controls
    }
  }
}

export function mountBottomSheet(rootEl) {
  let openState = false;
  let dismissible = true;
  let closeCallback = null;
  let lastTriggerEl = null;

  rootEl.className = 'sheet-backdrop';
  rootEl.inert = true;
  rootEl.setAttribute('aria-hidden', 'true');
  rootEl.innerHTML = `
    <div class="bottom-sheet" role="dialog" aria-modal="true" data-el="sheetDialog">
      <div class="sheet-handle-row" aria-hidden="true">
        <span class="sheet-handle"></span>
      </div>
      <div class="sheet-header">
        <div class="sheet-head-text">
          <h2 class="sheet-title" data-el="sheetTitle"></h2>
          <div class="sheet-subtitle" data-el="sheetSubtitle"></div>
        </div>
        <button type="button" class="sheet-close-btn" data-el="sheetClose" aria-label="关闭抽屉">关闭</button>
      </div>
      <div class="sheet-body" data-el="sheetBody"></div>
    </div>
  `;

  const dialog = rootEl.querySelector('[data-el="sheetDialog"]');
  const titleEl = rootEl.querySelector('[data-el="sheetTitle"]');
  const subtitleEl = rootEl.querySelector('[data-el="sheetSubtitle"]');
  const closeBtn = rootEl.querySelector('[data-el="sheetClose"]');
  const bodyEl = rootEl.querySelector('[data-el="sheetBody"]');

  function syncOpen() {
    if (!openState) {
      releaseFocusInside(rootEl, lastTriggerEl);
      lastTriggerEl = null;
      rootEl.inert = true;
      rootEl.classList.remove('is-open');
      rootEl.setAttribute('aria-hidden', 'true');
    } else {
      rootEl.inert = false;
      rootEl.classList.add('is-open');
      rootEl.setAttribute('aria-hidden', 'false');
    }
  }

  function close() {
    if (!openState) return;
    openState = false;
    syncOpen();
    const cb = closeCallback;
    closeCallback = null;
    if (cb) cb();
  }

  closeBtn.addEventListener('click', close);

  rootEl.addEventListener('click', (e) => {
    if (e.target === rootEl && dismissible) {
      close();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && openState && dismissible) {
      close();
    }
  });

  return {
    open({ title, subtitle = '', bodyHtml = '', dismissible: canDismiss = true, className = '', onMount, onClose }) {
      dismissible = Boolean(canDismiss);
      closeCallback = typeof onClose === 'function' ? onClose : null;
      dialog.className = className ? `bottom-sheet ${className}` : 'bottom-sheet';
      titleEl.textContent = title ?? '';
      subtitleEl.textContent = subtitle ?? '';
      subtitleEl.hidden = !subtitle;
      closeBtn.hidden = !dismissible;
      bodyEl.innerHTML = bodyHtml;
      bodyEl.scrollTop = 0;
      if (!openState && document.activeElement instanceof HTMLElement && !rootEl.contains(document.activeElement)) {
        lastTriggerEl = document.activeElement;
      }
      openState = true;
      syncOpen();
      if (typeof onMount === 'function') {
        onMount(bodyEl, { close });
      }
    },
    close,
    isOpen() {
      return openState;
    },
  };
}

export function mountModals(backdrop, { onQueueChange, onDismissEvent, onConfirmRestart }) {
  const queue = createModalQueue();
  let mode = null; // 'event' | 'restart' | null
  let lastTriggerEl = null;

  backdrop.className = 'modal-backdrop';
  backdrop.inert = true;
  backdrop.setAttribute('aria-hidden', 'true');
  backdrop.innerHTML = `
    <div class="bottom-sheet doc-sheet doc-modal" role="dialog" aria-modal="true" data-el="dialog">
      <div class="sheet-handle-row" aria-hidden="true">
        <span class="sheet-handle"></span>
      </div>
      <div data-el="content"></div>
    </div>
  `;
  const dialog = backdrop.querySelector('[data-el="dialog"]');
  const content = backdrop.querySelector('[data-el="content"]');

  function syncVisibility() {
    const open = mode !== null;
    if (!open) {
      releaseFocusInside(backdrop, lastTriggerEl);
      lastTriggerEl = null;
      backdrop.inert = true;
      backdrop.classList.remove('is-open');
      backdrop.setAttribute('aria-hidden', 'true');
    } else {
      backdrop.inert = false;
      backdrop.classList.add('is-open');
      backdrop.setAttribute('aria-hidden', 'false');
    }
    if (onQueueChange) onQueueChange(open, queue.size());
  }

  function closeRestartMode() {
    if (queue.size() > 0) {
      mode = 'event';
      renderEventModal(queue.peek());
    } else {
      mode = null;
    }
    syncVisibility();
  }

  // Only restart confirm allows backdrop tap to dismiss.
  // Event red-head official documents MUST be signed explicitly.
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop && mode === 'restart') {
      closeRestartMode();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && mode === 'restart') {
      closeRestartMode();
    }
  });

  function renderEventModal(ev) {
    const cash = fmtDelta(ev.effects?.cash, '', true);
    const sat = fmtDelta(ev.effects?.satisfaction, ' 分');
    const acad = fmtDelta(ev.effects?.academics, ' 分');
    const sup = fmtDelta(ev.effects?.supervisor, ' 分');
    const totalLeft = queue.size();

    dialog.dataset.mode = 'event';
    content.innerHTML = `
      <div class="doc-scroll-body">
        <div class="doc-header">县第二中学 · 突发事项呈报单</div>
        <div class="doc-subhead num">
          <span>编号：${ev.id} · 第 ${Math.max(1, ev.day ?? 1)} 天</span>
          <span>待阅：1 / ${totalLeft}</span>
        </div>
        <h2 class="doc-title">${ev.name}</h2>
        <p class="doc-body">${ev.sampleCopy ?? ''}</p>
        <div class="doc-impacts">
          <div>资金：<span class="doc-impact-val ${cash.cls}">${cash.text}</span></div>
          <div>满意度：<span class="doc-impact-val ${sat.cls}">${sat.text}</span></div>
          <div>学业：<span class="doc-impact-val ${acad.cls}">${acad.text}</span></div>
          <div>上级评价：<span class="doc-impact-val ${sup.cls}">${sup.text}</span></div>
        </div>
      </div>
      <div class="doc-actions">
        <button type="button" class="btn-seal" data-el="signBtn">阅知签字</button>
      </div>
    `;

    content.querySelector('[data-el="signBtn"]').addEventListener('click', () => {
      const done = queue.dismiss();
      if (onDismissEvent && done) onDismissEvent(done);
      if (queue.size() > 0) {
        mode = 'event';
        renderEventModal(queue.peek());
      } else {
        mode = null;
      }
      syncVisibility();
    });
  }

  function renderRestartModal() {
    dialog.dataset.mode = 'restart';
    content.innerHTML = `
      <div class="doc-scroll-body">
        <div class="doc-header">县第二中学 · 重新开局确认</div>
        <h2 class="doc-title">确认清空当前进度并重开新局？</h2>
        <p class="doc-body">本操作将清除浏览器自动存档，回到第 1 天全 L1 初始状态。注意：这不是局内恢复工具，原有经营记录无法找回。</p>
      </div>
      <div class="doc-actions">
        <button type="button" class="btn-plain" data-el="cancelBtn">取消</button>
        <button type="button" class="btn-seal" data-el="confirmBtn">确认重开</button>
      </div>
    `;

    content.querySelector('[data-el="cancelBtn"]').addEventListener('click', closeRestartMode);

    content.querySelector('[data-el="confirmBtn"]').addEventListener('click', () => {
      queue.clear();
      mode = null;
      syncVisibility();
      if (onConfirmRestart) onConfirmRestart();
    });
  }

  return {
    enqueueEvent(ev) {
      queue.enqueue(ev);
      if (mode === null) {
        if (document.activeElement instanceof HTMLElement && !backdrop.contains(document.activeElement)) {
          lastTriggerEl = document.activeElement;
        }
        mode = 'event';
        renderEventModal(queue.peek());
        syncVisibility();
      } else if (mode === 'event') {
        renderEventModal(queue.peek());
      }
    },
    openRestartConfirm() {
      if (mode === null && document.activeElement instanceof HTMLElement && !backdrop.contains(document.activeElement)) {
        lastTriggerEl = document.activeElement;
      }
      mode = 'restart';
      renderRestartModal();
      syncVisibility();
    },
    isOpen() {
      return mode !== null;
    },
    getText() {
      if (mode === 'restart') return content.textContent.trim();
      return queue.getText();
    },
    clear() {
      queue.clear();
      mode = null;
      syncVisibility();
    },
  };
}
