// 螢幕操作（手機、平板，或桌機按「螢幕操作」）：左側拖曳瞄準，右側按鈕弧。
// 2026-12-04（ME-04、ME-06、ME-09）：
// 1. 擲符與格擋可「滑動接力」：大拇指按著擲符往格擋滑就立刻改成格擋，不必抬起再按。
// 2. 換符鈕：輕點切回上一種符；按住或往方向甩則展開扇形選單，放開選定。判定規則在 elementWheel.ts。
import { pickSector, releaseAction, shouldOpen, wheelSectors, wheelTuning, type WheelElement } from './elementWheel';

type Actions = {
  aim: (dx: number, dy: number) => void;
  buttons: (mask: number) => void;
  pause: () => void;
  /** 輕點換符鈕：切回上一種符。 */
  toggleElement?: () => void;
  /** 扇形選單選定某一種符。 */
  setElement?: (element: WheelElement) => void;
  /** 扇形選單開啟或關閉（開著時遊戲減速、不能擲符與格擋，由呼叫端處理）。 */
  wheel?: (open: boolean) => void;
  triggerUlt?: () => void;
};

type Box = { left: number; top: number; right: number; bottom: number };

/** 接力判定時把按鈕外框往外放寬幾像素，手指壓在兩顆按鈕交界時比較不會斷掉。 */
const relaySlopPx = 8;

/**
 * 滑動接力：依手指目前位置決定按的是擲符還是格擋。
 * 手指在某顆按鈕（含放寬的邊界）上就換成那顆；兩顆都不在就維持原本那顆，
 * 避免大拇指稍微滑出按鈕就突然放開。純函式，方便測試。
 */
export function pickRelayButton(x: number, y: number, boxes: Record<'fire' | 'guard', Box>, current: 'fire' | 'guard') {
  const inside = (box: Box) => x >= box.left - relaySlopPx && x <= box.right + relaySlopPx
    && y >= box.top - relaySlopPx && y <= box.bottom + relaySlopPx;
  // 先看目前那顆：兩顆的放寬邊界重疊時，維持原狀比較穩定，不會在交界來回跳。
  if (inside(boxes[current])) return current;
  const other = current === 'fire' ? 'guard' : 'fire';
  return inside(boxes[other]) ? other : current;
}

const elementLabels: Record<WheelElement, string> = { fire: '火符', thunder: '雷符', wind: '風符' };

export function connectTouchControls(actions: Actions) {
  const aim = document.getElementById('touch-aim')!;
  const fire = document.getElementById('touch-fire')!;
  const guard = document.getElementById('touch-guard')!;
  const elemBtn = document.getElementById('touch-element');
  const ultBtn = document.getElementById('touch-ult');
  const toggle = document.getElementById('input-mode')!;
  const coarse = matchMedia('(pointer: coarse)');
  /** 瞄準區目前由哪根手指按著（pointerId），沒有則為 undefined。 */
  let aimPointer: number | undefined;
  let previous = { x: 0, y: 0 };
  /** 擲符／格擋接力：每根手指目前算在哪一顆按鈕上。用 Map 允許兩根手指分別按兩顆。 */
  const relay = new Map<number, { node: 'fire' | 'guard'; captor: HTMLElement }>();
  const wheelView = buildWheelView();
  /** 換符鈕按住中的狀態。open 表示扇形已展開。 */
  let wheel: { pointerId: number; x: number; y: number; at: number; open: boolean; timer: number } | undefined;

  function update() {
    const pressed = new Set([...relay.values()].map((entry) => entry.node));
    actions.buttons((pressed.has('fire') ? 1 : 0) | (pressed.has('guard') ? 2 : 0));
    fire.setAttribute('aria-pressed', String(pressed.has('fire')));
    guard.setAttribute('aria-pressed', String(pressed.has('guard')));
    aim.classList.toggle('dragging', aimPointer !== undefined);
  }

  /** 收起扇形選單。notify 為 false 時只清畫面，不通知遊戲（用在通知已送出的情況）。 */
  function closeWheel(notify = true) {
    if (!wheel) return;
    window.clearTimeout(wheel.timer);
    const wasOpen = wheel.open;
    if (elemBtn?.hasPointerCapture(wheel.pointerId)) elemBtn.releasePointerCapture(wheel.pointerId);
    wheel = undefined;
    wheelView.hidden = true;
    if (wasOpen && notify) actions.wheel?.(false);
  }

  function openWheel() {
    if (!wheel || wheel.open || !elemBtn) return;
    wheel.open = true;
    // 以換符鈕中心為圓心擺放三個格子。用 fixed 定位，不受按鈕弧的縮放與裁切影響。
    const rect = elemBtn.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    // [舊代碼備查 2026-12-04] const radius = Math.max(78, rect.width * 1.45);
    // 實測 78 時相鄰兩格（各 45°）的間距約 60 px，小於格子直徑 64 px，選中放大後會壓到旁邊那格。改 92 後間距約 70 px。
    const radius = Math.max(92, rect.width * 1.7);
    for (const chip of Array.from(wheelView.querySelectorAll<HTMLElement>('.wheel-chip'))) {
      const deg = Number(chip.dataset.deg) * Math.PI / 180;
      chip.style.left = `${cx + radius * Math.cos(deg)}px`;
      chip.style.top = `${cy - radius * Math.sin(deg)}px`;
      chip.classList.remove('active');
    }
    wheelView.hidden = false;
    actions.wheel?.(true);
  }

  function highlight(element: WheelElement | undefined) {
    for (const chip of Array.from(wheelView.querySelectorAll<HTMLElement>('.wheel-chip'))) {
      chip.classList.toggle('active', chip.dataset.element === element);
    }
  }

  /** 暫停、結算、切換操作模式時呼叫：放開所有按鍵、收起選單，避免殘留。 */
  function reset() {
    const captured = [...relay.entries()];
    relay.clear();
    if (aimPointer !== undefined && aim.hasPointerCapture(aimPointer)) aim.releasePointerCapture(aimPointer);
    aimPointer = undefined;
    closeWheel();
    update();
    for (const [id, { captor }] of captured) {
      if (captor.hasPointerCapture(id)) captor.releasePointerCapture(id);
    }
  }

  function setMode(visible: boolean) {
    reset();
    document.body.classList.toggle('screen-controls', visible);
    toggle.setAttribute('aria-pressed', String(visible));
    toggle.textContent = visible ? '螢幕操作開啟' : '螢幕操作';
  }

  // ── 瞄準區 ──
  aim.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || aimPointer !== undefined) return;
    event.preventDefault();
    aimPointer = event.pointerId;
    aim.setPointerCapture(event.pointerId);
    previous = { x: event.clientX, y: event.clientY };
    update();
  });
  aim.addEventListener('pointermove', (event) => {
    if (aimPointer !== event.pointerId) return;
    actions.aim(event.clientX - previous.x, event.clientY - previous.y);
    previous = { x: event.clientX, y: event.clientY };
  });
  for (const kind of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    aim.addEventListener(kind, (event) => {
      if (aimPointer !== event.pointerId) return;
      aimPointer = undefined;
      update();
    });
  }

  // ── 擲符與格擋（滑動接力） ──
  // [舊代碼備查 2026-12-04] 舊版 aim、fire、guard 共用同一段：按下時 setPointerCapture 綁在那顆按鈕，
  // 手指滑到另一顆也不會切換，玩家要從擲符改格擋必須抬起再按，會吃掉精準格擋的判定時間。
  // 新版仍用 pointer capture（手指滑出按鈕也收得到 pointermove），但每次移動都依位置重新判斷按的是哪一顆。
  const boxes = () => ({ fire: fire.getBoundingClientRect(), guard: guard.getBoundingClientRect() });
  for (const [name, node] of [['fire', fire], ['guard', guard]] as const) {
    node.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || relay.has(event.pointerId)) return;
      event.preventDefault();
      relay.set(event.pointerId, { node: name, captor: node });
      node.setPointerCapture(event.pointerId);
      update();
    });
    node.addEventListener('pointermove', (event) => {
      const entry = relay.get(event.pointerId);
      if (!entry || entry.captor !== node) return;
      const next = pickRelayButton(event.clientX, event.clientY, boxes(), entry.node);
      if (next === entry.node) return;
      entry.node = next;
      update();
    });
    for (const kind of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      node.addEventListener(kind, (event) => {
        const entry = relay.get(event.pointerId);
        if (!entry || entry.captor !== node) return;
        relay.delete(event.pointerId);
        update();
      });
    }
  }

  // ── 換符鈕（輕點／扇形選單） ──
  if (elemBtn) {
    elemBtn.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || wheel) return;
      event.preventDefault();
      elemBtn.setPointerCapture(event.pointerId);
      const pointerId = event.pointerId;
      // 按住滿 holdMs 還沒移動也要展開，所以另外設計時器，不能只靠 pointermove。
      const timer = window.setTimeout(() => {
        if (wheel?.pointerId === pointerId) openWheel();
      }, wheelTuning.holdMs);
      wheel = { pointerId, x: event.clientX, y: event.clientY, at: performance.now(), open: false, timer };
    });
    elemBtn.addEventListener('pointermove', (event) => {
      if (!wheel || wheel.pointerId !== event.pointerId) return;
      const dx = event.clientX - wheel.x;
      const dy = event.clientY - wheel.y;
      if (!wheel.open && shouldOpen(performance.now() - wheel.at, dx, dy)) openWheel();
      if (wheel.open) highlight(pickSector(dx, dy));
    });
    elemBtn.addEventListener('pointerup', (event) => {
      if (!wheel || wheel.pointerId !== event.pointerId) return;
      const result = releaseAction(wheel.open, event.clientX - wheel.x, event.clientY - wheel.y);
      closeWheel();
      if (result.kind === 'tap') actions.toggleElement?.();
      if (result.kind === 'pick') actions.setElement?.(result.element);
    });
    for (const kind of ['pointercancel', 'lostpointercapture'] as const) {
      elemBtn.addEventListener(kind, (event) => {
        if (wheel?.pointerId === event.pointerId) closeWheel();
      });
    }
    // [舊代碼備查 2026-12-04] elemBtn?.addEventListener('click', () => actions.cycleElement?.());
    // 觸控改由上面的 pointer 事件處理。保留鍵盤操作：用 Tab 選到按鈕再按 Enter／空白鍵時，
    // click 事件的 detail 為 0（不是指標點擊），這時才當作輕點。
    elemBtn.addEventListener('click', (event) => {
      if (event.detail === 0) actions.toggleElement?.();
    });
  }

  document.getElementById('touch-pause')!.addEventListener('click', actions.pause);
  ultBtn?.addEventListener('click', () => actions.triggerUlt?.());
  toggle.addEventListener('click', () => setMode(!document.body.classList.contains('screen-controls')));
  coarse.addEventListener('change', () => setMode(coarse.matches));
  setMode(coarse.matches);
  return reset;
}

/** 建立扇形選單的 DOM（一次），三個格子用符種圖示，位置在展開時才計算。 */
function buildWheelView() {
  const view = document.createElement('div');
  view.id = 'element-wheel';
  view.hidden = true;
  view.setAttribute('aria-hidden', 'true');
  for (const { element, centerDeg } of wheelSectors) {
    const chip = document.createElement('span');
    chip.className = 'wheel-chip';
    chip.dataset.element = element;
    chip.dataset.deg = String(centerDeg);
    const icon = document.createElement('i');
    icon.className = 'ico';
    icon.style.setProperty('-webkit-mask-image', `url(art/icons/talisman-${element}.webp)`);
    icon.style.setProperty('mask-image', `url(art/icons/talisman-${element}.webp)`);
    const label = document.createElement('small');
    label.textContent = elementLabels[element];
    chip.append(icon, label);
    view.append(chip);
  }
  document.body.append(view);
  return view;
}
