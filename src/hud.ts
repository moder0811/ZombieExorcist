// 畫布外的 HTML 介面：Boss 血條、玩家狀態列，以及標題、暫停、結算共用的面板。

const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const ui = {
  panel: element('panel'), title: element('title'), description: element('description'),
  action: element<HTMLButtonElement>('action'), mute: element<HTMLButtonElement>('mute'),
  themePreview: element<HTMLButtonElement>('theme-preview'),
  winView: element<HTMLButtonElement>('win-view'),
  phase: element('phase'), boss: element<HTMLProgressElement>('boss'),
  ward: element<HTMLProgressElement>('ward'), hp: element<HTMLProgressElement>('hp'),
  spirit: element<HTMLProgressElement>('spirit'), spiritVal: element('spirit-val'),
  elementPill: element('element-pill'), stance: element('stance'),
  touchUlt: element<HTMLButtonElement>('touch-ult'),
  fight: Array.from(document.querySelectorAll<HTMLElement>('.fight')),
};

export type HudState = {
  bossHp: number;
  playerHp: number;
  ward: number;
  spirit: number;
  elementBadge: string;
  phase: 1 | 2;
  warding: boolean;
  held: boolean;
  ultReady: boolean;
};

/** 每格更新血條、咒力與姿勢文字。 */
export function refreshHud(state: HudState) {
  ui.boss.value = state.bossHp;
  ui.hp.value = state.playerHp;
  ui.ward.value = state.ward;
  if (ui.spirit) ui.spirit.value = state.spirit;
  if (ui.spiritVal) ui.spiritVal.textContent = String(Math.floor(state.spirit));
  // 觸控模式沒有數字鍵，拿掉「[1/2/3]」這類鍵盤提示（已知問題 A14）。
  // [舊代碼備查 2026-12-03] if (ui.elementPill) ui.elementPill.textContent = state.elementBadge;
  const touch = document.body.classList.contains('screen-controls');
  if (ui.elementPill) ui.elementPill.textContent = touch ? state.elementBadge.replace(/\s*\[[^\]]*\]$/, '') : state.elementBadge;
  if (ui.touchUlt) {
    ui.touchUlt.disabled = !state.ultReady;
    ui.touchUlt.classList.toggle('ready', state.ultReady);
  }
  ui.phase.textContent = state.phase === 1 ? '一階' : '二階';
  ui.stance.textContent = state.warding ? '橫劍格擋' : state.held ? '擲符' : '待命';
}

/** 切換戰鬥 HUD 與面板的顯示。 */
export function showFightHud(visible: boolean) {
  ui.fight.forEach((node) => { node.hidden = !visible; });
  ui.panel.hidden = visible;
}

/** 顯示標題、暫停或結算面板，並把焦點放到主要按鈕，方便直接按 Enter。 */
export function showPanelText(title: string, description: string, action: string, isWin = false) {
  ui.themePreview.hidden = true;
  if (ui.winView) {
    ui.winView.hidden = !isWin;
    ui.winView.textContent = '切換背面視角';
  }
  ui.panel.classList.toggle('win-panel', isWin);
  ui.panel.classList.remove('win-rear');
  showFightHud(false);
  ui.title.textContent = title;
  ui.description.textContent = description;
  ui.action.textContent = action;
  ui.action.focus({ preventScroll: true });
}

export type BattleStats = { timeMs: number; interrupts: number; hits: number; guards: number; perfectGuards: number };

/** 結算文字。受擊只算沒格擋就被打中的次數，格擋另列，見 playerHit.ts。 */
export function settlementText(stats: BattleStats) {
  return '用時 ' + (stats.timeMs / 1000).toFixed(1) + ' 秒　｜　打斷 ' + stats.interrupts
    + '　｜　受擊 ' + stats.hits + '　｜　格擋 ' + stats.guards + '（精準 ' + stats.perfectGuards + '）';
}
