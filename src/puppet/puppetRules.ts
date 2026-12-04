// 《紙偶夜行：紙紮花娘》核心戰鬥規則與紅絲牽線機制（純函式與純資料，不碰 Phaser，方便單元測試）。
// 設計亮點：
// 1. 4 條可切斷的「紅絲牽線」（左肩、右肩、左腕、右腕），每斷一條就會讓花娘姿勢失衡、減慢該側出招。
// 2. 全部牽線切斷時，花娘直接跌坐破防，露出胸口「紙心魂印」（2 倍暴擊＋額外回咒力）。
// 3. 「青金靈燈」可被橫劍彈反飛回花娘身上，瞬間炸斷一條牽線＋造成高額反傷。
// 4. 五行符咒真實互動：火符對紙身／紅線 1.5 倍燃燒、雷符對魂印 1.6 倍麻痺重擊、風符同時掃傷相鄰牽線。

import type { TalismanElement } from '../talismanFx';
import type { DifficultyMode } from '../rules';

export type ThreadId = 'leftShoulder' | 'rightShoulder' | 'leftWrist' | 'rightWrist';

export interface PuppetThread {
  id: ThreadId;
  label: string;
  hp: number;
  maxHp: number;
  /** 畫面上牽線頂端與花娘身體掛點的基準座標（1280×720 邏輯座標）。 */
  topX: number;
  topY: number;
  anchorDx: number;
  anchorDy: number;
}

export interface PuppetBossState {
  hp: number;
  maxHp: number;
  phase: 1 | 2;
  /** 4 條紅絲牽線；二階覺醒後全數掙脫，改由花娘自主飄浮連擊。 */
  threads: PuppetThread[];
  /** 全部牽線切斷後的失衡破防結束時間戳記（now < staggerUntil 代表胸口紙心魂印暴露中）。 */
  staggerUntil: number;
  /** 二階覺醒開始時間（用於播放變身演出與暫停出招）。 */
  awakenedAt: number;
  /** 切斷牽線累積的失衡傾斜角度（弧度，左斷往右傾、右斷往左傾）。 */
  tiltRad: number;
}

export const puppetTuning = {
  maxBossHp: 2600,
  /** 單條牽線耐久（火符 1.5 倍約 2～3 發就能燒斷一條）。 */
  threadMaxHp: 36,
  /** 全部牽線斷裂後的破防暴露時間（毫秒）。 */
  staggerMs: 6500,
  /** 基礎符傷。 */
  baseShotDamage: 9,
  /** 青金靈燈彈反成功打回花娘身上的高額傷害。 */
  parryReflectDamage: 95,
  /** 二階覺醒門檻（半血 1300）。 */
  phase2Threshold: 1300,
} as const;

export const puppetDifficultyModes: Record<DifficultyMode, { label: string; maxPlayerHp: number }> = {
  novice: { label: '新手模式', maxPlayerHp: 250 },
  challenge: { label: '挑戰模式', maxPlayerHp: 150 },
};

export type PuppetAttack = 'cyan' | 'violet' | 'duet' | 'stitch' | 'butterfly';

const puppetAttacks: Record<1 | 2, readonly PuppetAttack[]> = {
  1: ['cyan', 'stitch', 'violet', 'butterfly'],
  2: ['duet', 'stitch', 'duet', 'butterfly', 'stitch'],
};

export const puppetAttackTiming = {
  firstMs: 1150,
  phaseTurnMs: 980,
  recoveryMs: { 1: 620, 2: 440 },
  lanternWindupMs: 420,
  lanternCastMs: 940,
  cyanFlightMs: 2050,
  violetFlightMs: 1850,
  duetVioletDelayMs: 680,
  stitchWindupMs: { 1: 1540, 2: 1360 },
  stitchRecoveryMs: 260,
};

export function puppetAttackAt(phase: 1 | 2, index: number) {
  const moves = puppetAttacks[phase];
  return moves[index % moves.length];
}

/** 建立 4 條紫絲牽線。肩腕座標對應一階立繪的繪製尺寸。 */
export function createInitialThreads(): PuppetThread[] {
  const maxHp = puppetTuning.threadMaxHp;
  return [
    { id: 'leftShoulder', label: '左肩牽線', hp: maxHp, maxHp, topX: 495, topY: 16, anchorDx: -34, anchorDy: -63 },
    { id: 'rightShoulder', label: '右肩牽線', hp: maxHp, maxHp, topX: 785, topY: 16, anchorDx: 76, anchorDy: -61 },
    { id: 'leftWrist', label: '左腕牽線', hp: maxHp, maxHp, topX: 430, topY: 16, anchorDx: -88, anchorDy: -10 },
    { id: 'rightWrist', label: '右腕牽線', hp: maxHp, maxHp, topX: 850, topY: 16, anchorDx: 38, anchorDy: 76 },
  ];
}

/** 建立開戰時的紙紮花娘狀態。 */
export function createPuppetBoss(): PuppetBossState {
  return {
    hp: puppetTuning.maxBossHp,
    maxHp: puppetTuning.maxBossHp,
    phase: 1,
    threads: createInitialThreads(),
    staggerUntil: 0,
    awakenedAt: 0,
    tiltRad: 0,
  };
}

/** 計算目前還剩幾條完整的紅絲牽線。 */
export function intactThreadCount(boss: PuppetBossState): number {
  return boss.threads.filter((t) => t.hp > 0).length;
}

/** 計算花娘目前的傾斜角（左側斷多就往右偏、右側斷多就往左偏，最多約 ±0.14 弧度）。 */
export function computePuppetTilt(threads: PuppetThread[]): number {
  const leftIntact = threads.filter((t) => t.id.startsWith('left') && t.hp > 0).length;
  const rightIntact = threads.filter((t) => t.id.startsWith('right') && t.hp > 0).length;
  return (rightIntact - leftIntact) * 0.055;
}

export type PuppetHitZone = 'thread' | 'core' | 'body';

export interface PuppetShotOutcome {
  damageDealt: number;
  brokenThreadId?: ThreadId;
  triggeredStagger: boolean;
  triggeredPhase2: boolean;
  spiritGain: number;
}

/**
 * 依屬性計算對各部位的傷害倍率：
 * - 火符燒紙身與紅線：1.5 倍
 * - 雷符打紙心魂印：1.6 倍（且額外回咒力）
 * - 未破防且還有牽線時直接打本體：只有 0.65 倍，鼓勵玩家先斷線或彈反
 */
export function elementMultiplier(element: TalismanElement, zone: PuppetHitZone, hasThreads: boolean): number {
  if (zone === 'thread') return element === 'fire' ? 1.5 : element === 'wind' ? 1.25 : 1.0;
  if (zone === 'core') return element === 'thunder' ? 1.6 : 1.35;
  // zone === 'body'
  const base = element === 'fire' ? 1.35 : 1.0;
  return hasThreads ? base * 0.65 : base;
}

/**
 * 結算玩家一發符咒打中紙紮花娘（牽線／魂印／本體）。
 * - 若打中牽線：扣線耐久；風符還會順便波及相鄰 1 條未斷牽線（造成 50% 擴散傷）。
 * - 一旦所有牽線全數斷裂：觸發 6.5 秒失衡破防（露出胸口紙心魂印）。
 * - 第一階段血量降到半血以下時，自動進入二階覺醒（掙脫剩餘牽線並重置姿勢）。
 */
export function applyPuppetShot(
  boss: PuppetBossState,
  zone: PuppetHitZone,
  element: TalismanElement,
  now: number,
  targetThreadId?: ThreadId,
): PuppetShotOutcome {
  const hasThreads = boss.phase === 1 && intactThreadCount(boss) > 0;
  let damageDealt = 0;
  let brokenThreadId: ThreadId | undefined;
  let triggeredStagger = false;
  let triggeredPhase2 = false;
  let spiritGain = 2;

  if (zone === 'thread' && targetThreadId && boss.phase === 1) {
    const thread = boss.threads.find((t) => t.id === targetThreadId && t.hp > 0);
    if (thread) {
      const dmg = Math.round(puppetTuning.baseShotDamage * elementMultiplier(element, 'thread', hasThreads));
      thread.hp = Math.max(0, thread.hp - dmg);
      // 風符擴散：順勢割傷另一條還完整的牽線
      if (element === 'wind') {
        const neighbor = boss.threads.find((t) => t.id !== targetThreadId && t.hp > 0);
        if (neighbor) neighbor.hp = Math.max(0, neighbor.hp - Math.round(dmg * 0.5));
      }
      if (thread.hp === 0) {
        brokenThreadId = thread.id;
        spiritGain += 6;
      }
      boss.tiltRad = computePuppetTilt(boss.threads);
      // 斷線時會帶給本體少許震盪傷（6 點）
      damageDealt = 6;
      if (intactThreadCount(boss) === 0) {
        boss.staggerUntil = now + puppetTuning.staggerMs;
        triggeredStagger = true;
        spiritGain += 10;
      }
    }
  } else {
    const isCore = zone === 'core' && (now < boss.staggerUntil || boss.phase === 2);
    const mult = elementMultiplier(element, isCore ? 'core' : 'body', hasThreads);
    const crit = isCore ? 2 : 1;
    damageDealt = Math.round(puppetTuning.baseShotDamage * mult * crit);
    if (isCore && element === 'thunder') spiritGain += 4;
  }

  const floor = boss.phase === 1 ? puppetTuning.phase2Threshold : 0;
  const applied = Math.max(0, Math.min(boss.hp - floor, damageDealt));
  boss.hp -= applied;

  if (boss.phase === 1 && boss.hp <= puppetTuning.phase2Threshold) {
    boss.phase = 2;
    boss.awakenedAt = now;
    boss.staggerUntil = 0;
    boss.tiltRad = 0;
    for (const t of boss.threads) t.hp = 0;
    triggeredPhase2 = true;
  }

  return {
    damageDealt: applied,
    brokenThreadId,
    triggeredStagger,
    triggeredPhase2,
    spiritGain,
  };
}

/** 每幀檢查：失衡破防結束後（一階），重新長回 4 條新紅絲牽線並恢復平衡。 */
export function refreshPuppetThreads(boss: PuppetBossState, now: number): boolean {
  if (boss.phase !== 1) return false;
  if (intactThreadCount(boss) === 0 && boss.staggerUntil > 0 && now >= boss.staggerUntil) {
    boss.threads = createInitialThreads();
    boss.staggerUntil = 0;
    boss.tiltRad = 0;
    return true;
  }
  return false;
}

/**
 * 青金靈燈彈反結算：玩家用橫劍擋住青金靈燈後，靈燈反飛砸中花娘！
 * - 造成 95 點高額反傷，並在一階時直接炸斷 1 條最完整的牽線（若因此全斷則觸發破防）。
 */
export function applyParryReflect(boss: PuppetBossState, now: number): PuppetShotOutcome {
  let brokenThreadId: ThreadId | undefined;
  let triggeredStagger = false;
  if (boss.phase === 1) {
    const alive = boss.threads.filter((t) => t.hp > 0);
    if (alive.length > 0) {
      alive[0].hp = 0;
      brokenThreadId = alive[0].id;
      boss.tiltRad = computePuppetTilt(boss.threads);
      if (intactThreadCount(boss) === 0) {
        boss.staggerUntil = now + puppetTuning.staggerMs;
        triggeredStagger = true;
      }
    }
  }

  const floor = boss.phase === 1 ? puppetTuning.phase2Threshold : 0;
  const applied = Math.max(0, Math.min(boss.hp - floor, puppetTuning.parryReflectDamage));
  boss.hp -= applied;
  let triggeredPhase2 = false;
  if (boss.phase === 1 && boss.hp <= puppetTuning.phase2Threshold) {
    boss.phase = 2;
    boss.awakenedAt = now;
    boss.staggerUntil = 0;
    boss.tiltRad = 0;
    for (const t of boss.threads) t.hp = 0;
    triggeredPhase2 = true;
  }

  return {
    damageDealt: applied,
    brokenThreadId,
    triggeredStagger,
    triggeredPhase2,
    spiritGain: 14,
  };
}
