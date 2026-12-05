// EN-02 紅魂燈改版：分裂燈與一紅一白（docs/11〈敵方待討論〉2026-12-04 列）。
// 比喻：像打到會分裂的史萊姆——射中大紅燈不會直接消失，而是裂成兩盞小燈往左右散開再撲過來，要馬上追擊。
// 二階固定放一紅一白：紅的照樣射，白的不能射、要用劍擋。
// 本檔只放純資料與純函式，不碰 Phaser，方便單元測試。
import { lanternRadius, lanternRadiusAt, type Orb } from './lanternFx';
import { scriptTiming, type Phase } from './bossScript';

/**
 * 調整用數值（2026-12-04 製作者：「先都按照你的建議,做出來之後試過在微調」）。
 * - whiteStaggerMs：雙燈同時出發，白燈晚抵達，留出由擲符切換到格擋的時間。
 * - shardFlightMs：小燈重新計時的飛行時間（第 3 題乙）。一階 0.9 秒、二階 0.7 秒。
 * - shardStaggerMs：第二盞小燈晚這麼多抵達，兩盞不會同一瞬間撞上，玩家能一盞一盞處理。
 *   [舊代碼備查 2026-12-04] shardStaggerMs: 120。製作者試玩：「兩個燈籠靠近的時間差最好要有,不然會有種瞬間同時來襲」。
 *   改 400：射速 185 ms ＋ 移動準心約 300 ms，打完第一盞還來得及瞄第二盞（製作者 2026-12-04 選定）。
 * - shardDamage：每盞小燈 6，兩盞加起來 12，和大燈一樣。
 * - shardScale：小燈大小＝同進度大燈的 0.6 倍。
 * - shardSpread：散開的最大橫向距離（px）。
 * - whiteGuardSpirit：擋住白燈額外回的咒力（第 2 題 B）。
 */
export const lanternTuning = {
  whiteStaggerMs: 320,
  nearProgress: 0.56,
  nearSlowFactor: 0.34,
  shardFlightMs: { 1: 900, 2: 700 } as Record<Phase, number>,
  shardStaggerMs: 400,
  shardDamage: 6,
  shardScale: 0.6,
  shardSpread: 110,
  whiteGuardSpirit: 8,
};

/** 雙燈的近身段逐漸減速。有兩盞在場時，以最接近的燈為準。 */
export function volleyTimeScale(now: number, red?: Orb, white?: Orb) {
  const scale = (orb?: Orb) => {
    if (orb?.orbitSide === undefined || now >= orb.born + orb.duration) return 1;
    const progress = (now - orb.born) / orb.duration;
    const near = Math.max(0, (progress - lanternTuning.nearProgress) / (1 - lanternTuning.nearProgress));
    return 1 - near * (1 - lanternTuning.nearSlowFactor);
  };
  return Math.min(scale(red), scale(white));
}

/** 紅白雙燈共用的瞄準範圍，描邊與命中判定使用相同半徑。 */
export function lanternAimRadii(orb: Orb, now: number) {
  const r = lanternRadius(orb, now);
  const bonus = orb.orbitSide === undefined ? 0 : 10 + 0.14 * r;
  return { x: Math.max(21, r) + bonus, y: Math.max(23, r * 1.12) + bonus };
}

/** 一階從鈴口放單盞紅燈，二階雙燈從鈴口兩側交旋出去。 */
export function createLanternVolley(x: number, y: number, phase: Phase, now: number, width: number): { red: Orb; white?: Orb } {
  const flightMs = scriptTiming.lanternFlightMs[phase];
  const red = { x, y, fromX: x, fromY: y, born: now, duration: flightMs };
  if (phase === 1) return { red };
  return {
    red: { ...red, x: x - 64, fromX: x - 64, toX: width / 2 - 125, orbitSide: -1 },
    white: {
      ...red, x: x + 64, fromX: x + 64, duration: flightMs + lanternTuning.whiteStaggerMs,
      toX: width / 2 + 125, orbitSide: 1,
    },
  };
}

/**
 * 分裂出來的小燈。orb 沿用大燈的飛行格式（toX 是各自的落點）；
 * startProgress 是大燈被射中時的飛行進度，小燈從那個大小接著放大，畫面上不會突然縮一截。
 * side：−1 往左散、+1 往右散。
 */
export type Shard = { orb: Orb; startProgress: number; side: -1 | 1; splitLane?: number };

/**
 * 射中大紅燈時產生兩盞小燈。
 * @param hit 命中點；@param progress 大燈當下的飛行進度；@param now 遊戲毫秒；@param width 畫面寬。
 */
export function splitLantern(hit: { x: number; y: number }, progress: number, phase: Phase, now: number, width: number): Shard[] {
  return ([-1, 1] as const).map((side, k) => ({
    side,
    splitLane: phase === 2 ? (k === 0 ? 0.43 : 0.74) : undefined,
    startProgress: Math.min(0.85, Math.max(0, progress)),
    orb: {
      x: hit.x, y: hit.y, fromX: hit.x, fromY: hit.y, born: now,
      duration: lanternTuning.shardFlightMs[phase] + k * lanternTuning.shardStaggerMs,
      toX: phase === 2 ? width * (k === 0 ? 0.32 : 0.39) : width / 2 + side * 90,
    },
  }));
}

/** 小燈此刻的飛行進度 0–1。 */
export function shardLocal(shard: Shard, now: number) {
  return Math.min(1, Math.max(0, (now - shard.orb.born) / shard.orb.duration));
}

/** 小燈半徑：把自己的進度接在大燈被射中時的進度之後，再乘 0.6。 */
export function shardRadius(shard: Shard, now: number) {
  const p = shard.startProgress + (1 - shard.startProgress) * shardLocal(shard, now);
  return lanternRadiusAt(p) * lanternTuning.shardScale;
}

/**
 * 小燈位置：從命中點直線飛向自己的落點（前慢後快），再疊一段往外鼓的弧——
 * 弧的大小 = spread × sin(π × t)，起點與終點都是 0，中段最開，看起來像先彈開再撲回來。
 */
export function shardPath(shard: Shard, local: number, height: number) {
  const { orb } = shard;
  const toX = orb.toX ?? orb.fromX;
  const toY = height * (shard.splitLane ?? 0.66);
  const d = 0.55 * local + 0.45 * local ** 2;
  if (shard.splitLane !== undefined) {
    const clear = Math.sin(Math.PI * local) * Math.sqrt(local);
    return {
      x: orb.fromX + (toX - orb.fromX) * Math.sqrt(d) - 90 * clear,
      y: orb.fromY + (toY - orb.fromY) * d + shard.side * 105 * clear,
    };
  }
  return {
    x: orb.fromX + (toX - orb.fromX) * d + shard.side * lanternTuning.shardSpread * Math.sin(Math.PI * local),
    y: orb.fromY + (toY - orb.fromY) * d - 30 * Math.sin(Math.PI * local),
  };
}
