// 鈴擊時間軸：抬鈴 → 停住 → 下扣 → 命中（docs/22 第二輪第 1 點）。純函式，不碰 Phaser，方便單元測試。
// 比喻：像接球。不要讓玩家「看到下扣才反應」，而是「跟著下扣的手一起按」——下扣固定 400 ms，
// 做完的那一刻就是命中；精準格擋窗（2026-12-04 起 250 ms）落在下扣的後半段。
// 自學關鍵字：telegraph（攻擊預告）、anticipation（預備動作）、easing（緩動曲線）。
import { moveTable, type Phase } from './bossScript';
import { perfectGuardMs } from './guardContact';

/**
 * 鈴擊分段數值。總長由 moveTable.bell.lead 決定（一階 1,600、二階 1,200 ms），停住 = 總長 − 抬鈴 − 下扣。
 * 二階壓縮的只有「停住」，下扣兩階都是 400 ms，手感可以從一階延續到二階。
 */
export const bellStrikeTiming = {
  raiseMs: { 1: 500, 2: 400 } as Record<Phase, number>,
  downMs: 400,
  /** 和 guardContact.ts 的精準格擋窗一致；縮圈在這段換色，提示「現在按就是精準」。 */
  // [舊代碼備查 2026-12-04] perfectMs: 165,（改為直接引用 perfectGuardMs，避免兩處數字不同步）
  perfectMs: perfectGuardMs,
};

/** 鈴在三張圖（1024 × 1536 原圖座標）裡的位置，用來算縮圈圓心。由像素取色找出鈴身中心。 */
export const bellArtPoints = {
  rest: { x: 131, y: 664 },
  raised: { x: 178, y: 265 },
  down: { x: 95, y: 770 },
};

export type BellStrikeStage = 'raise' | 'hold' | 'down';

export type BellStrikeFrame = {
  stage: BellStrikeStage;
  /** 站姿 → 抬鈴的進度 0→1（抬鈴段結束後維持 1）。 */
  raise: number;
  /** 抬鈴 → 下扣終點的進度 0→1，已套緩動（先慢後快，像手往下砸）。 */
  down: number;
  /** 縮圈大小：1 = 最大，0 = 縮到鈴身（命中）。抬鈴段維持 1，從停住開始一路線性縮到命中。 */
  ring: number;
  /** 是否已進入精準格擋窗（命中前 perfectGuardMs 內）。 */
  perfect: boolean;
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** 先慢後快的二次緩動（ease-in）：下扣一開始看得清楚，最後加速砸下。 */
const easeIn = (v: number) => v * v;
/** 先快後慢再停（smoothstep）：抬鈴自然停住。 */
const smooth = (v: number) => v * v * (3 - 2 * v);

/**
 * 依「距離命中還剩多少遊戲毫秒」算出鈴擊的畫面狀態。
 * @param phase 目前階段，決定總長與抬鈴長度。
 * @param remaining 距離命中的剩餘毫秒（moveAt − now）。≤ 0 代表已命中，回傳 undefined。
 * 邊界：remaining 大於總長（理論上不會發生）時當作剛開始。
 */
export function bellStrikeFrame(phase: Phase, remaining: number): BellStrikeFrame | undefined {
  if (remaining <= 0) return undefined;
  const lead = moveTable.bell.lead[phase];
  const elapsed = Math.max(0, lead - remaining);
  const raiseMs = bellStrikeTiming.raiseMs[phase];
  const { downMs, perfectMs } = bellStrikeTiming;
  const stage: BellStrikeStage = remaining <= downMs ? 'down' : elapsed < raiseMs ? 'raise' : 'hold';
  const downLinear = clamp01(1 - remaining / downMs);
  return {
    stage,
    raise: smooth(clamp01(elapsed / raiseMs)),
    down: easeIn(downLinear),
    // [舊代碼備查 2026-12-03] ring: stage === 'down' ? 1 - downLinear : 1,
    // 換掉原因：停住段圈不動，玩家只能等看到下扣才反應，製作者實玩來不及。改成從停住開始縮：
    // 圈大小 = 剩餘時間 ÷（停住＋下扣），一階 1,100 ms、二階 800 ms，玩家能看著圈預判命中時間。
    ring: stage === 'raise' ? 1 : clamp01(remaining / (lead - raiseMs)),
    perfect: remaining <= perfectMs,
  };
}

/** 依時間軸內插鈴在原圖裡的位置（站姿 → 抬鈴 → 下扣終點），給縮圈圓心用。 */
export function bellArtPoint(frame: BellStrikeFrame) {
  const { rest, raised, down } = bellArtPoints;
  const up = { x: rest.x + (raised.x - rest.x) * frame.raise, y: rest.y + (raised.y - rest.y) * frame.raise };
  return { x: up.x + (down.x - up.x) * frame.down, y: up.y + (down.y - up.y) * frame.down };
}

// ── 2026-12-03 第二批素材：五張關鍵姿勢（docs/19〈鈴擊姿勢圖交付〉、docs/22 第四輪） ──
// 上面的 bellArtPoints／bellArtPoint 是只有「抬鈴、終點」兩張圖時的路徑，保留給缺圖時備用；有完整素材時改用下面的分段關鍵影格。

/** 關鍵姿勢代號。rest = 站姿（蓋頭版 bride、揭面版 bride-unveiled）。 */
export type BellPoseKey = 'rest' | 'raised' | 'mid' | 'down' | 'recover';
export type BellVariant = 'veiled' | 'unveiled';

/**
 * 兩種造型的鈴心座標（原圖 1024 × 1536，左上角起算）。
 * 新圖座標取自 docs/19 交接表，Claude 以裁切圖目視核對過，紅十字都落在鈴身。
 * 揭面版中段的鈴位比蓋頭版低（650 對 500），較接近下扣後半，所以各用各的座標，不能共用。
 * 揭面版沒有收鈴圖（recover 缺），命中後直接從終點淡回站姿。
 */
export const bellPosePoints: Record<BellVariant, Partial<Record<BellPoseKey, { x: number; y: number }>>> = {
  veiled: { rest: { x: 131, y: 664 }, raised: { x: 178, y: 265 }, mid: { x: 95, y: 500 }, down: { x: 95, y: 770 }, recover: { x: 150, y: 865 } },
  unveiled: { rest: { x: 90, y: 368 }, raised: { x: 155, y: 215 }, mid: { x: 85, y: 650 }, down: { x: 90, y: 830 } },
};

/**
 * 分段時間。
 * - midAt：下扣 400 ms 中，抵達中段圖的比例。0.55 = 前 220 ms 慢慢壓下、後 180 ms 加速砸到底（先慢後快）。
 * - recoverMs：命中後收招的總長；recoverHoldMs 之前是「終點 → 收鈴」，之後是「收鈴 → 站姿」。
 */
export const bellPoseTiming = { midAt: 0.55, recoverMs: 300, recoverHoldMs: 120 };

/** 某一瞬間畫面上的兩張圖：from 在下層淡出、to 在上層淡入，t 是 to 的權重 0→1。 */
export type BellPoseBlend = { from: BellPoseKey; to: BellPoseKey; t: number };

/**
 * 出招中（命中前）的關鍵影格。
 * 抬鈴：站姿 → 抬鈴；停住：維持抬鈴；下扣：抬鈴 → 中段 → 終點（兩段各自線性淡入）。
 * @param frame bellStrikeFrame 的結果；用 stage、raise 與 remaining 換算出的下扣線性進度。
 */
export function bellStrikeBlend(frame: BellStrikeFrame, remaining: number): BellPoseBlend {
  if (frame.stage === 'raise') return { from: 'rest', to: 'raised', t: frame.raise };
  if (frame.stage === 'hold') return { from: 'raised', to: 'raised', t: 1 };
  const p = clamp01(1 - remaining / bellStrikeTiming.downMs);
  const { midAt } = bellPoseTiming;
  if (p < midAt) return { from: 'raised', to: 'mid', t: p / midAt };
  return { from: 'mid', to: 'down', t: (p - midAt) / (1 - midAt) };
}

/**
 * 命中後的收招關鍵影格。elapsed = 命中後經過的毫秒；超過 recoverMs 回傳 undefined（收招結束）。
 * 有收鈴圖：終點 → 收鈴 → 站姿；沒有（揭面版）：終點 → 站姿。
 */
export function bellRecoverBlend(elapsed: number, variant: BellVariant): BellPoseBlend | undefined {
  const { recoverMs, recoverHoldMs } = bellPoseTiming;
  if (elapsed < 0 || elapsed >= recoverMs) return undefined;
  if (!bellPosePoints[variant].recover) return { from: 'down', to: 'rest', t: elapsed / recoverMs };
  if (elapsed < recoverHoldMs) return { from: 'down', to: 'recover', t: elapsed / recoverHoldMs };
  return { from: 'recover', to: 'rest', t: (elapsed - recoverHoldMs) / (recoverMs - recoverHoldMs) };
}

/** 依關鍵影格內插鈴心位置（原圖座標），給縮圈圓心用。缺圖的姿勢退回站姿座標。 */
export function bellPosePoint(variant: BellVariant, blend: BellPoseBlend) {
  const points = bellPosePoints[variant];
  const a = points[blend.from] ?? points.rest!;
  const b = points[blend.to] ?? points.rest!;
  return { x: a.x + (b.x - a.x) * blend.t, y: a.y + (b.y - a.y) * blend.t };
}
