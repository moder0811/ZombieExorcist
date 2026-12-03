type Actions = {
  aim: (dx: number, dy: number) => void;
  buttons: (mask: number) => void;
  pause: () => void;
  cycleElement?: () => void;
  triggerUlt?: () => void;
};

export function connectTouchControls(actions: Actions) {
  const aim = document.getElementById('touch-aim')!;
  const fire = document.getElementById('touch-fire')!;
  const guard = document.getElementById('touch-guard')!;
  const elemBtn = document.getElementById('touch-element');
  const ultBtn = document.getElementById('touch-ult');
  const toggle = document.getElementById('input-mode')!;
  const coarse = matchMedia('(pointer: coarse)');
  const active = new Map<HTMLElement, number>();
  let previous = { x: 0, y: 0 };

  function update() {
    actions.buttons((active.has(fire) ? 1 : 0) | (active.has(guard) ? 2 : 0));
    fire.setAttribute('aria-pressed', String(active.has(fire)));
    guard.setAttribute('aria-pressed', String(active.has(guard)));
    aim.classList.toggle('dragging', active.has(aim));
  }

  function reset() {
    const captured = [...active];
    active.clear();
    update();
    for (const [node, id] of captured) {
      if (node.hasPointerCapture(id)) node.releasePointerCapture(id);
    }
  }

  function setMode(visible: boolean) {
    reset();
    document.body.classList.toggle('screen-controls', visible);
    toggle.setAttribute('aria-pressed', String(visible));
    toggle.textContent = visible ? '螢幕操作開啟' : '螢幕操作';
  }

  for (const node of [aim, fire, guard]) {
    node.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || active.has(node)) return;
      event.preventDefault();
      active.set(node, event.pointerId);
      node.setPointerCapture(event.pointerId);
      if (node === aim) previous = { x: event.clientX, y: event.clientY };
      update();
    });
    for (const kind of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      node.addEventListener(kind, (event) => {
        if (active.get(node) !== event.pointerId) return;
        active.delete(node);
        update();
      });
    }
  }

  aim.addEventListener('pointermove', (event) => {
    if (active.get(aim) !== event.pointerId) return;
    actions.aim(event.clientX - previous.x, event.clientY - previous.y);
    previous = { x: event.clientX, y: event.clientY };
  });
  document.getElementById('touch-pause')!.addEventListener('click', actions.pause);
  elemBtn?.addEventListener('click', () => actions.cycleElement?.());
  ultBtn?.addEventListener('click', () => actions.triggerUlt?.());
  toggle.addEventListener('click', () => setMode(!document.body.classList.contains('screen-controls')));
  coarse.addEventListener('change', () => setMode(coarse.matches));
  setMode(coarse.matches);
  return reset;
}