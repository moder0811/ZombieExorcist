// [舊代碼備查 2026-12-03] maxPlayerHp: 100, capacity: 24, ... reloadMs: 1200,
// 移除符匣容量與補符時間：依 GB-02、GB-12，普通鎮魂符無限使用，消耗留給之後的元素符。全專案原本也沒有讀取這兩個值。
// [舊代碼備查 2026-12-03] maxBossHp: 2400, maxPlayerHp: 100,
// 玩家氣血上限改由難度模式決定（ME-02 第 1 題），移到下方 difficultyModes，避免兩處各寫一個上限。
export const tuning = {
  maxBossHp: 2400,
  shotInterval: 1000 / 6, shotDamage: 8,
  sealHp: 48, coreMs: 6000,
};

/** 難度模式代號。新手是預設；挑戰模式等於製作者測試用的「原味」強度。 */
export type DifficultyMode = 'novice' | 'challenge';

/**
 * 難度模式表（表驅動：之後要加模式或加欄位，只改這張表）。
 * 兩個模式只差氣血上限，Boss 出招與評章門檻完全相同（ME-02 第 1、5 題）。
 * 250 與 150 由 tools/design-sim/me02-hp.mjs 模擬選出：新手層玩家用 250 約七成能撐完，150 給熟練玩家測機制缺口。
 */
export const difficultyModes: Record<DifficultyMode, { label: string; maxPlayerHp: number }> = {
  novice: { label: '新手模式', maxPlayerHp: 250 },
  challenge: { label: '挑戰模式', maxPlayerHp: 150 },
};

/** 首頁「踏入喜堂」進入的模式。 */
export const defaultMode: DifficultyMode = 'novice';

/** 氣血收支（ME-02 第 2、4 題，方案 H1）：擊破紅袖與打掉紙蝶回血，誤射白燈扣血。 */
export const healTuning = { ribbonShatter: 10, butterfly: 6, whiteLanternPenalty: 8 };

/** 回血，不超過該模式的上限。 */
export function healPlayer(hp: number, amount: number, max: number) {
  return Math.min(max, hp + amount);
}

export interface Enemy {
  hp: number;
  seal: number;
  coreUntil: number;
  phase: 1 | 2;
}

export type Zone = 'seal' | 'core' | 'body' | 'miss';

export function createEnemy(): Enemy {
  return { hp: tuning.maxBossHp, seal: tuning.sealHp, coreUntil: 0, phase: 1 };
}

export function breakSeal(enemy: Enemy, now: number): boolean {
  if (enemy.seal <= 0) return false;
  enemy.seal = 0;
  enemy.coreUntil = now + tuning.coreMs;
  return true;
}

export function refreshSeal(enemy: Enemy, now: number): void {
  if (enemy.seal === 0 && now >= enemy.coreUntil) enemy.seal = tuning.sealHp;
}

export function shootEnemy(enemy: Enemy, zone: Zone, now: number): number {
  if (zone === 'miss') return 0;
  if (zone === 'seal' && enemy.seal > 0) {
    if (enemy.seal <= tuning.shotDamage) breakSeal(enemy, now);
    else enemy.seal -= tuning.shotDamage;
    return 0;
  }
  const amount = zone === 'core' && enemy.seal === 0 && now < enemy.coreUntil
    ? tuning.shotDamage * 2
    // [舊代碼備查 2026-12-03] : tuning.shotDamage * (enemy.seal > 0 ? 0.55 : 1);
    // 0.55 會產生 4.4 這種小數傷害，射擊遊戲裡顯示小數會讓人覺得打不痛。改 0.5 後為整數 4，
    // 蓋頭未揭時打本體少約 9% 傷害，也讓「先揭面再打魂印」更划算（使用者 2026-12-03 同意）。
    : tuning.shotDamage * (enemy.seal > 0 ? 0.5 : 1);
  const floor = enemy.phase === 1 ? tuning.maxBossHp / 2 : 0;
  const applied = Math.max(0, Math.min(enemy.hp - floor, amount));
  enemy.hp -= applied;
  return applied;
}

export function inEllipse(x: number, y: number, cx: number, cy: number, rx: number, ry: number) {
  return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
}