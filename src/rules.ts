// [舊代碼備查 2026-12-03] maxPlayerHp: 100, capacity: 24, ... reloadMs: 1200,
// 移除符匣容量與補符時間：依 GB-02、GB-12，普通鎮魂符無限使用，消耗留給之後的元素符。全專案原本也沒有讀取這兩個值。
export const tuning = {
  maxBossHp: 2400, maxPlayerHp: 100,
  shotInterval: 1000 / 6, shotDamage: 8,
  sealHp: 48, coreMs: 6000,
};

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
    : tuning.shotDamage * (enemy.seal > 0 ? 0.55 : 1);
  const floor = enemy.phase === 1 ? tuning.maxBossHp / 2 : 0;
  const applied = Math.max(0, Math.min(enemy.hp - floor, amount));
  enemy.hp -= applied;
  return applied;
}

export function inEllipse(x: number, y: number, cx: number, cy: number, rx: number, ry: number) {
  return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
}