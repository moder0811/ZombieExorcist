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
  threadMaxHp: 27,
  /** 全部牽線斷裂後的破防暴露時間（毫秒）。 */
  staggerMs: 4000,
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

export type PuppetAttack = 'cyan' | 'heldCyan' | 'lanternCross' | 'violet' | 'sweep' | 'stitch' | 'butterfly' | 'silkBind';

const puppetAttacks: Record<1 | 2, readonly PuppetAttack[]> = {
  1: ['cyan', 'sweep', 'violet', 'heldCyan', 'sweep', 'butterfly'],
  2: ['stitch', 'butterfly', 'lanternCross', 'silkBind', 'heldCyan'],
};

export const puppetAttackTiming = {
  firstMs: 1150,
  phaseTurnMs: 1400,
  // [舊代碼備查 2026-12-04] recoveryMs: { 1: 620, 2: 440 },
  // 調整原因：原間隔只有鬼新娘的三分之一，玩家來不及讀招與打斷紫絲；依 S02_02 拉寬至 1450 / 980 ms。
  recoveryMs: { 1: 1450, 2: 980 },
  lanternWindupMs: 620,
  heldLanternWindupMs: 1030,
  lanternFlickMs: 125,
  lanternReleasePoseMs: 320,
  crossCyanDelayMs: 1050,
  cyanFlightMs: 1200,
  violetFlightMs: 1850,
} as const;

export function puppetLanternGesture(elapsed: number, windupMs: number) {
  const ease = (value: number) => {
    const t = Math.max(0, Math.min(1, value));
    return t * t * (3 - 2 * t);
  };
  const hold = ease(elapsed / Math.min(270, windupMs * 0.55));
  const { lanternFlickMs, lanternReleasePoseMs } = puppetAttackTiming;
  const flick = ease((elapsed - windupMs + lanternFlickMs) / lanternFlickMs);
  const recover = 1 - ease((elapsed - windupMs) / lanternReleasePoseMs);
  return { lift: hold * (1 - flick) * recover, release: flick * recover };
}

/** 青燈先被線牽在手旁，放手後向外拉弧，再以透視加速撞向鏡頭。 */
export function puppetLanternTrajectory(progress: number, cyan: boolean, side: -1 | 1) {
  const t = Math.max(0, Math.min(1, progress));
  const distance = cyan ? 0.38 * t + 0.62 * t ** 3 : 0.62 * t + 0.38 * t ** 2;
  const bow = Math.sin(Math.PI * t);
  return {
    distance,
    lateral: side * bow * (cyan ? 118 : 88),
    lift: -bow * (cyan ? 112 : 54),
    radius: cyan ? 14 + 40 * t ** 2 + 55 * t ** 6 : 17 + 37 * t ** 2 + 21 * t ** 5,
  };
}

export const workshopParade = {
  missDamage: 8,
  counterAt: 850,
  slowFactor: 0.25,
  units: [
    { kind: 'mask', hp: 1, start: 850, duration: 2000, fromX: 292, fromY: 240, toX: 511, toY: 330 },
    { kind: 'mask', hp: 1, start: 1740, duration: 2090, fromX: 988, fromY: 227, toX: 773, toY: 355 },
    { kind: 'beast', hp: 2, start: 2580, duration: 2450, fromX: 638, fromY: 274, toX: 640, toY: 422 },
  ],
} as const;

export function workshopParadePoint(index: number, elapsed: number) {
  const unit = workshopParade.units[index];
  if (!unit || elapsed < unit.start) return;
  const t = Math.min(1, (elapsed - unit.start) / unit.duration);
  const travel = 0.62 * t + 0.38 * t ** 2;
  const beast = unit.kind === 'beast';
  return {
    x: unit.fromX + (unit.toX - unit.fromX) * travel,
    y: unit.fromY + (unit.toY - unit.fromY) * travel - Math.sin(t * Math.PI) * (beast ? 23 : 58),
    size: (beast ? 62 : 42) / (1 - t * (beast ? 0.73 : 0.70)),
    rotation: beast ? 0 : Math.sin(t * Math.PI * 2) * 0.17,
    alpha: Math.min(1, t * 10),
    arrived: t >= 1,
    life: 1 - t,
  };
}

export const puppetSweepTiming = {
  formMs: 600,
  impactMs: 1250,
  flightSlowFactor: 0.62,
  breakMs: 1800,
  recoveryMs: 950,
  recoilMs: 270,
} as const;

export function puppetSweepPose(elapsed: number, brokenAt?: number) {
  const ease = (p: number) => {
    const t = Math.max(0, Math.min(1, p));
    return t * t * (3 - 2 * t);
  };
  const at = brokenAt ?? elapsed;
  const raised = ease(at / 410);
  const slashed = ease((at - puppetSweepTiming.formMs + 85) / 170);
  const recoverAt = brokenAt ?? puppetSweepTiming.impactMs;
  const fade = 1 - ease((elapsed - recoverAt) / puppetSweepTiming.recoilMs);
  const drop = brokenAt === undefined || fade <= 0 ? 0 : Math.sin(Math.PI * (1 - fade));
  return {
    pull: raised * (1 - slashed) * fade,
    slash: slashed * fade,
    drop,
  };
}

export const stitchTiming = {
  leadMs: 450,
  secondHandDelayMs: 190,
  secondReleaseDelayMs: 145,
  throwMs: 210,
  impactMs: 1800,
  secondImpactDelayMs: 450,
  recoveryPoseMs: 260,
  breakMs: 2000,
} as const;

export function stitchImpactAt(first: boolean) {
  return stitchTiming.impactMs + (first ? 0 : stitchTiming.secondImpactDelayMs);
}

export function stitchStage(elapsed: number, first = true) {
  if (elapsed < stitchReleaseAt(first)) return 'lead';
  if (elapsed < stitchImpactAt(first)) return 'counter';
  return 'impact';
}

export function stitchWristOffset(elapsed: number, first: boolean, brokenAt?: number) {
  const ease = (value: number) => {
    const t = Math.max(0, Math.min(1, value));
    return t * t * (3 - 2 * t);
  };
  const pull = (at: number) => {
    const start = first ? 0 : stitchTiming.secondHandDelayMs;
    const raise = ease((at - start) / (stitchTiming.leadMs - start));
    const releaseAt = stitchReleaseAt(first);
    const push = ease((at - releaseAt) / 170);
    return { x: raise * 16 + push * 14, y: -raise * 34 + push * 17 };
  };
  if (brokenAt !== undefined) {
    const held = pull(brokenAt);
    const release = ease((elapsed - brokenAt) / 230);
    const drop = Math.sin(Math.PI * release) * 19;
    return { x: held.x * (1 - release), y: held.y * (1 - release) + drop };
  }
  const impact = stitchImpactAt(first);
  const held = pull(Math.min(elapsed, impact));
  const recovery = 1 - ease((elapsed - impact) / stitchTiming.recoveryPoseMs);
  return { x: held.x * recovery, y: held.y * recovery };
}

export function stitchReleaseAt(first: boolean) {
  return stitchTiming.leadMs + (first ? 0 : stitchTiming.secondReleaseDelayMs);
}

/** 紫黑金蜘蛛網核心耐久（火符 1.5 倍約 2 發可燒毀，一般符 3 發破網）。 */
export const spiderwebTuning = {
  coreMaxHp: 24,
  baseHitDamage: 9,
} as const;

/** 計算擊中蜘蛛網金色絲結核心的傷害，回傳是否破網。 */
export function applySpiderwebShot(currentHp: number, element: TalismanElement): { nextHp: number; broken: boolean; damage: number } {
  const mult = element === 'fire' ? 1.5 : element === 'wind' ? 1.25 : 1.0;
  const damage = Math.round(spiderwebTuning.baseHitDamage * mult);
  const nextHp = Math.max(0, currentHp - damage);
  return { nextHp, broken: nextHp === 0, damage };
}

/** 二階專屬拍點「百絲縛魂」子彈時間參數（對齊 S02_02）。 */
export const silkBindTiming = {
  windupMs: 550,
  counterRealMs: 2200,
  slowFactor: 0.3,
  nodeCount: 3,
  missDamage: 12,
} as const;

export const silkBindLayout = [
  { x: 320, y: 240 },
  { x: 640, y: 210 },
  { x: 960, y: 240 },
] as const;

export function applyPuppetDamage(boss: PuppetBossState, damage: number, now: number) {
  const floor = boss.phase === 1 ? puppetTuning.phase2Threshold : 0;
  const applied = Math.max(0, Math.min(boss.hp - floor, damage));
  boss.hp -= applied;
  const triggeredPhase2 = boss.phase === 1 && boss.hp <= puppetTuning.phase2Threshold;
  if (triggeredPhase2) {
    boss.phase = 2;
    boss.awakenedAt = now;
    boss.staggerUntil = 0;
    boss.tiltRad = 0;
    for (const thread of boss.threads) thread.hp = 0;
  }
  return { applied, triggeredPhase2 };
}

/** 紙紮花娘胸部判定區（歸一化圖片座標 u, v），供惹怒彩蛋與彈簧晃動共用。 */
export const puppetChestZones: Record<1 | 2, { center: { u: number; v: number }; ru: number; rv: number; sides: readonly [{ u: number; v: number }, { u: number; v: number }]; radius: number; fullness: number }> = {
  1: { center: { u: 0.49, v: 0.253 }, ru: 0.095, rv: 0.051, sides: [{ u: 0.455, v: 0.256 }, { u: 0.527, v: 0.256 }], radius: 0.086, fullness: 0.25 },
  // 二階胸部視覺更加飽滿突出（S02_01 鐵律）
  2: { center: { u: 0.55, v: 0.269 }, ru: 0.14, rv: 0.075, sides: [{ u: 0.495, v: 0.278 }, { u: 0.601, v: 0.278 }], radius: 0.101, fullness: 0.30 },
};

/** 判斷圖片歸一化座標 (u, v) 是否命中花娘胸部區域。 */
export function inPuppetChest(u: number, v: number, phase: 1 | 2): boolean {
  const z = puppetChestZones[phase];
  return ((u - z.center.u) / z.ru) ** 2 + ((v - z.center.v) / z.rv) ** 2 <= 1;
}

export function puppetAttackAt(phase: 1 | 2, index: number) {
  const moves = puppetAttacks[phase];
  return moves[index % moves.length];
}

/** 建立 4 條紫絲牽線。肩腕座標對應一階立繪的繪製尺寸。 */
export function createInitialThreads(): PuppetThread[] {
  const maxHp = puppetTuning.threadMaxHp;
  return [
    { id: 'leftShoulder', label: '左肩牽線', hp: maxHp, maxHp, topX: 495, topY: 16, anchorDx: -27, anchorDy: -153 },
    { id: 'rightShoulder', label: '右肩牽線', hp: maxHp, maxHp, topX: 785, topY: 16, anchorDx: 46, anchorDy: -149 },
    { id: 'leftWrist', label: '左腕牽線', hp: maxHp, maxHp, topX: 430, topY: 16, anchorDx: -69, anchorDy: -127 },
    { id: 'rightWrist', label: '右腕牽線', hp: maxHp, maxHp, topX: 850, topY: 16, anchorDx: 26, anchorDy: -79 },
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
  brokenThreadIds?: ThreadId[];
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
  const brokenThreadIds: ThreadId[] = [];
  let spiritGain = 2;

  if (zone === 'thread' && targetThreadId && boss.phase === 1) {
    const thread = boss.threads.find((t) => t.id === targetThreadId && t.hp > 0);
    if (thread) {
      const dmg = Math.round(puppetTuning.baseShotDamage * elementMultiplier(element, 'thread', hasThreads));
      thread.hp = Math.max(0, thread.hp - dmg);
      // 風符擴散：順勢割傷另一條還完整的牽線
      if (element === 'wind') {
        const neighbor = boss.threads.find((t) => t.id !== targetThreadId
          && t.id.startsWith(thread.id.startsWith('left') ? 'left' : 'right') && t.hp > 0);
        if (neighbor) {
          neighbor.hp = Math.max(0, neighbor.hp - Math.round(dmg * 0.5));
          if (neighbor.hp === 0) brokenThreadIds.push(neighbor.id);
        }
      }
      if (thread.hp === 0) {
        brokenThreadId = thread.id;
        brokenThreadIds.unshift(thread.id);
      }
      spiritGain += 6 * brokenThreadIds.length;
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

  const { applied, triggeredPhase2 } = applyPuppetDamage(boss, damageDealt, now);

  return {
    damageDealt: applied,
    brokenThreadId,
    brokenThreadIds,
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
export function applyParryReflect(boss: PuppetBossState, now: number, side: -1 | 1 = -1): PuppetShotOutcome {
  let brokenThreadId: ThreadId | undefined;
  let triggeredStagger = false;
  if (boss.phase === 1) {
    const wrist = boss.threads.find((t) => t.id === (side === -1 ? 'leftWrist' : 'rightWrist') && t.hp > 0);
    if (wrist) {
      wrist.hp = 0;
      brokenThreadId = wrist.id;
      boss.tiltRad = computePuppetTilt(boss.threads);
      if (intactThreadCount(boss) === 0) {
        boss.staggerUntil = now + puppetTuning.staggerMs;
        triggeredStagger = true;
      }
    }
  }

  const { applied, triggeredPhase2 } = applyPuppetDamage(boss, puppetTuning.parryReflectDamage, now);

  return {
    damageDealt: applied,
    brokenThreadId,
    triggeredStagger,
    triggeredPhase2,
    spiritGain: 14,
  };
}
