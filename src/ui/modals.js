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

export function mountModals(backdrop, { onQueueChange, onDismissEvent, onConfirmRestart }) {
  const queue = createModalQueue();
  let mode = null; // 'event' | 'restart' | null

  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  backdrop.innerHTML = `<div class="doc-modal" role="dialog" aria-modal="true" data-el="dialog"></div>`;
  const dialog = backdrop.querySelector('[data-el="dialog"]');

  function syncVisibility() {
    const open = mode !== null;
    backdrop.classList.toggle('is-open', open);
    backdrop.setAttribute('aria-hidden', String(!open));
    if (onQueueChange) onQueueChange(open, queue.size());
  }

  function renderEventModal(ev) {
    const cash = fmtDelta(ev.effects?.cash, '', true);
    const sat = fmtDelta(ev.effects?.satisfaction, ' 分');
    const acad = fmtDelta(ev.effects?.academics, ' 分');
    const sup = fmtDelta(ev.effects?.supervisor, ' 分');
    const totalLeft = queue.size();

    dialog.innerHTML = `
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
      <div class="doc-actions">
        <button type="button" class="btn-seal" data-el="signBtn">阅知签字</button>
      </div>
    `;

    dialog.querySelector('[data-el="signBtn"]').addEventListener('click', () => {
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
    dialog.innerHTML = `
      <div class="doc-header">县第二中学 · 重新开局确认</div>
      <h2 class="doc-title">确认清空当前进度并重开新局？</h2>
      <p class="doc-body">本操作将清除浏览器自动存档，回到第 1 天全 L1 初始状态。注意：这不是局内恢复工具，原有经营记录无法找回。</p>
      <div class="doc-actions">
        <button type="button" class="btn-plain" data-el="cancelBtn">取消</button>
        <button type="button" class="btn-seal" data-el="confirmBtn">确认重开</button>
      </div>
    `;

    dialog.querySelector('[data-el="cancelBtn"]').addEventListener('click', () => {
      if (queue.size() > 0) {
        mode = 'event';
        renderEventModal(queue.peek());
      } else {
        mode = null;
      }
      syncVisibility();
    });

    dialog.querySelector('[data-el="confirmBtn"]').addEventListener('click', () => {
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
        mode = 'event';
        renderEventModal(queue.peek());
        syncVisibility();
      } else if (mode === 'event') {
        renderEventModal(queue.peek());
      }
    },
    openRestartConfirm() {
      mode = 'restart';
      renderRestartModal();
      syncVisibility();
    },
    isOpen() {
      return mode !== null;
    },
    getText() {
      if (mode === 'restart') return dialog.textContent.trim();
      return queue.getText();
    },
    clear() {
      queue.clear();
      mode = null;
      syncVisibility();
    },
  };
}
