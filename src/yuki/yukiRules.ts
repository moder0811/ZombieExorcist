// 《寒夜雪女：冰霜靈堂》第三關核心戰鬥規則（純函式與純資料，方便單元測試）。
import type { DifficultyMode } from '../rules';
import type { TalismanElement } from '../talismanFx';

export type YukiAttack = 'iceLantern' | 'voidLantern' | 'frostWave' | 'frostCharge' | 'duetLantern';

export interface YukiBossState {
  hp: number;
  maxHp: number;
  phase: 1 | 2;
  staggerUntil: number;
  awakenedAt: number;
}

export const yukiTuning = {
  maxBossHp: 2800,
  phase2Threshold: 1400,
  baseShotDamage: 9,
  parryReflectDamage: 105,
  staggerMs: 5200,
  frostCoreMaxHp: 24,
} as const;

export const yukiDifficultyModes: Record<DifficultyMode, { label: string; maxPlayerHp: number }> = {
  novice: { label: '新手模式', maxPlayerHp: 250 },
  challenge: { label: '挑戰模式', maxPlayerHp: 150 },
};

const yukiAttacks: Record<1 | 2, readonly YukiAttack[]> = {
  1: ['iceLantern', 'frostWave', 'voidLantern', 'frostCharge'],
  2: ['duetLantern', 'frostWave', 'frostCharge', 'iceLantern'],
};

export const yukiAttackTiming = {
  firstMs: 1200,
  phaseTurnMs: 1000,
  recoveryMs: { 1: 1500, 2: 1020 },
  castMs: 920,
  windupMs: 400,
  iceFlightMs: 1950,
  voidFlightMs: 1850,
  duetDelayMs: 650,
  waveWindupMs: { 1: 1750, 2: 1500 },
  chargeWindupMs: 2800,
  chargeNeedHits: 5,
} as const;

export function yukiAttackAt(phase: 1 | 2, index: number): YukiAttack {
  const seq = yukiAttacks[phase];
  return seq[index % seq.length];
}

export function createYukiBoss(): YukiBossState {
  return {
    hp: yukiTuning.maxBossHp,
    maxHp: yukiTuning.maxBossHp,
    phase: 1,
    staggerUntil: 0,
    awakenedAt: 0,
  };
}

/** 雪女懼火：火符 1.45 倍、雷符對破防核心 1.5 倍。 */
export function yukiElementMultiplier(element: TalismanElement, isCore: boolean): number {
  if (isCore) return element === 'fire' ? 1.65 : element === 'thunder' ? 1.5 : 1.3;
  return element === 'fire' ? 1.45 : element === 'wind' ? 1.15 : 1.0;
}

export interface YukiShotOutcome {
  damageDealt: number;
  triggeredPhase2: boolean;
  spiritGain: number;
}

export function applyYukiShot(boss: YukiBossState, isCore: boolean, element: TalismanElement, now: number): YukiShotOutcome {
  const mult = yukiElementMultiplier(element, isCore);
  const raw = Math.round(yukiTuning.baseShotDamage * mult * (isCore ? 1.8 : 1));
  const floor = boss.phase === 1 ? yukiTuning.phase2Threshold : 0;
  const applied = Math.max(0, Math.min(boss.hp - floor, raw));
  boss.hp -= applied;

  let triggeredPhase2 = false;
  if (boss.phase === 1 && boss.hp <= yukiTuning.phase2Threshold) {
    boss.phase = 2;
    boss.awakenedAt = now;
    boss.staggerUntil = 0;
    triggeredPhase2 = true;
  }

  return {
    damageDealt: applied,
    triggeredPhase2,
    spiritGain: isCore ? 6 : 3,
  };
}

export function applyIceParryReflect(boss: YukiBossState, now: number): YukiShotOutcome {
  const floor = boss.phase === 1 ? yukiTuning.phase2Threshold : 0;
  const applied = Math.max(0, Math.min(boss.hp - floor, yukiTuning.parryReflectDamage));
  boss.hp -= applied;
  let triggeredPhase2 = false;
  if (boss.phase === 1 && boss.hp <= yukiTuning.phase2Threshold) {
    boss.phase = 2;
    boss.awakenedAt = now;
    boss.staggerUntil = 0;
    triggeredPhase2 = true;
  }
  return { damageDealt: applied, triggeredPhase2, spiritGain: 15 };
}

/** 雪女胸部判定區（560x768 歸一化座標），供惹怒「雪夜百鬼夜行」與彈簧晃動共用。 */
export const yukiChestZones: Record<1 | 2, { center: { u: number; v: number }; ru: number; rv: number }> = {
  1: { center: { u: 0.54, v: 0.27 }, ru: 0.16, rv: 0.10 },
  2: { center: { u: 0.49, v: 0.26 }, ru: 0.16, rv: 0.10 },
};

export function inYukiChest(u: number, v: number, phase: 1 | 2): boolean {
  const z = yukiChestZones[phase];
  return ((u - z.center.u) / z.ru) ** 2 + ((v - z.center.v) / z.rv) ** 2 <= 1;
}
