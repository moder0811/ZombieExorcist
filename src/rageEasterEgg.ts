// EN-01 胸部惹怒與百鬼迎親（docs/討論紀錄/20261204_0030_EN-01_胸部惹怒與百鬼迎親.md）。
// 比喻：像《薩爾達》的咕咕雞——打一兩下沒事，連打下去會被整群反擊；這裡反擊的是整支迎親隊伍。
// 本檔只放純資料與純函式（判定區、惹怒計數、彈簧晃動、百鬼迎親的時間軸與飛行路徑），不碰 Phaser，方便單元測試。
// 自學關鍵字：滑動時間窗（sliding window）、阻尼彈簧（damped spring）、半隱式歐拉法（semi-implicit Euler）。

/**
 * 整套彩蛋的總開關。製作者 2026-12-04 決定先做「以胸部為目標」的版本，並明知上架 App 時可能拉高分級：
 * 「等真的要打包成APP再說」。打包 App 時把這裡改成 false，晃動、計數、百鬼迎親都不會出現，其他規則不受影響。
 */
export const fanService = true;

type Point = { x: number; y: number };
export type BrideVariant = 'veiled' | 'unveiled';

/**
 * 胸部判定區與兩側中心，座標用 LiveBrideRig 的網格座標（原圖 1024 × 1536 的一半：512 × 768，左上角起算）。
 * 由原圖加格線目視量出。蓋頭版與揭面版（recoil 圖）姿勢不同，各用各的。
 * 魂印在網格 (279, 199)，正好在兩側中間——所以第 4 題決定「魂印露出時不計數」。
 */
export const chestZones: Record<BrideVariant, { center: Point; rx: number; ry: number; sides: [Point, Point]; radius: number }> = {
  veiled: { center: { x: 283, y: 206 }, rx: 62, ry: 42, sides: [{ x: 252, y: 205 }, { x: 315, y: 207 }], radius: 34 },
  unveiled: { center: { x: 296, y: 182 }, rx: 60, ry: 40, sides: [{ x: 270, y: 182 }, { x: 322, y: 182 }], radius: 32 },
};

/** 網格座標的點是否落在胸部判定區（橢圓）。 */
export function inChest(variant: BrideVariant, p: Point) {
  const z = chestZones[variant];
  return ((p.x - z.center.x) / z.rx) ** 2 + ((p.y - z.center.y) / z.ry) ** 2 <= 1;
}

/**
 * 惹怒規則（第 3、4 題定案）：
 * - windowMs 內打中胸部的次數達 threshold 後，每多打中 1 下有 chance 機率觸發。
 * - 魂印露出（可打）期間不累計，避免認真打魂印時打偏的符誤觸。
 * - 觸發後計數歸零；同一階段只觸發一次。
 */
export const rageTuning = { windowMs: 3800, threshold: 5, chance: 0.45 };

export type RageHitResult = 'paused' | 'spent' | 'counted' | 'trigger';

/** 建立惹怒計數器。rand 預設 Math.random，測試時傳入固定序列。 */
export function createRageMeter(rand: () => number = Math.random) {
  let hits: number[] = [];
  let hitPhase: number | undefined;
  const spent = new Set<number>();
  return {
    /**
     * 記錄一次胸部命中，回傳結果。
     * @param now 遊戲毫秒；@param phase 目前階段；@param coreExposed 魂印是否露出可打。
     */
    hit(now: number, phase: number, coreExposed: boolean): RageHitResult {
      if (phase !== hitPhase) {
        hits = [];
        hitPhase = phase;
      }
      if (coreExposed) return 'paused';
      if (spent.has(phase)) return 'spent';
      // 滑動時間窗：只留最近 windowMs 內的命中。
      hits = hits.filter((at) => now - at < rageTuning.windowMs);
      hits.push(now);
      // 剛好到門檻的那一下不擲骰，「門檻之後每多 1 下」才有機率。
      if (hits.length > rageTuning.threshold && rand() < rageTuning.chance) {
        hits = [];
        spent.add(phase);
        return 'trigger';
      }
      return 'counted';
    },
    /** 目前時間窗內的命中數（給除錯與測試）。 */
    count(now: number) { return hits.filter((at) => now - at < rageTuning.windowMs).length; },
    /** 重新開戰時清空。 */
    reset() { hits = []; hitPhase = undefined; spent.clear(); },
  };
}

/**
 * 阻尼彈簧：打中時給一個速度（impulse），之後被拉回原位、來回擺幾下後停住。
 * 運動方程：a = −ω²·x − 2ζω·v。ω 決定擺動快慢（約 2.5 Hz），ζ 越小擺越多下。
 * 用半隱式歐拉法逐步積分：先更新速度、再用新速度更新位置，比一般歐拉法穩定，不會越擺越大。
 * 位移單位是網格座標（512 × 768），畫面上約乘 0.64。
 */
export function createJiggle(omega = 16, zeta = 0.16, maxOffset = 14) {
  const pos = { x: 0, y: 0 };
  const vel = { x: 0, y: 0 };
  return {
    /** 給一個瞬間速度（網格單位／秒）。 */
    impulse(vx: number, vy: number) { vel.x += vx; vel.y += vy; },
    /** 前進 dtMs 毫秒，回傳目前位移。dt 夾在 0–40 ms，避免掉幀時一步跨太大而爆掉。 */
    step(dtMs: number): Point {
      const dt = Math.max(0, Math.min(40, dtMs)) / 1000;
      for (const k of ['x', 'y'] as const) {
        vel[k] += (-omega * omega * pos[k] - 2 * zeta * omega * vel[k]) * dt;
        pos[k] = Math.max(-maxOffset, Math.min(maxOffset, pos[k] + vel[k] * dt));
      }
      return { x: pos.x, y: pos.y };
    },
    /** 還在擺嗎？位移與速度都很小時視為停止，main.ts 就不必顯示變形網格。 */
    active() { return Math.hypot(pos.x, pos.y) > 0.15 || Math.hypot(vel.x, vel.y) > 2; },
    reset() { pos.x = pos.y = vel.x = vel.y = 0; },
  };
}

/**
 * 百鬼迎親的時間（遊戲毫秒，第 2 題定案，數值為草案）：
 * 怒喝 roarMs → 召喚 summonMs（隊伍出現在畫面邊緣）→ 子彈時間（實際 counterRealMs、遊戲速度 slowFactor）。
 * 子彈時間結束時還沒射落的目標，每個扣 missDamage 氣血。
 */
export const paradeTiming = { roarMs: 900, summonMs: 500, counterRealMs: 5800, slowFactor: 0.25, missDamage: 8 };
export const paradeCounterGameMs = paradeTiming.counterRealMs * paradeTiming.slowFactor;
export const paradeLead = paradeTiming.roarMs + paradeTiming.summonMs + paradeCounterGameMs;

export type ParadeStage = 'roar' | 'summon' | 'counter';

/** 依距離生效的剩餘時間算出目前分段與進度；realLeftMs 是子彈時間的實際剩餘毫秒（給倒數用）。 */
export function paradeStage(remaining: number): { stage: ParadeStage; progress: number; realLeftMs: number } | undefined {
  if (remaining <= 0) return undefined;
  if (remaining <= paradeCounterGameMs) {
    return { stage: 'counter', progress: 1 - remaining / paradeCounterGameMs, realLeftMs: remaining / paradeTiming.slowFactor };
  }
  const summonEnd = paradeCounterGameMs + paradeTiming.summonMs;
  if (remaining <= summonEnd) return { stage: 'summon', progress: 1 - (remaining - paradeCounterGameMs) / paradeTiming.summonMs, realLeftMs: 0 };
  return { stage: 'roar', progress: Math.max(0, 1 - (remaining - summonEnd) / paradeTiming.roarMs), realLeftMs: 0 };
}

/** 子彈時間結束時目標的「距離」（1 = 剛召喚、越小越近）；顯示大小 = 46 / z。 */
export const paradeNearZ = 0.2;

/**
 * 目標的命中半徑，也是外圈光圈的內圈半徑（看到的圈＝打得到的範圍）。
 * 顯示大小 × 0.46（觸控 × 0.6，手指比滑鼠粗），最小 32 px。
 */
export function paradeHitRadius(size: number, touch: boolean) {
  return Math.max(32, size * (touch ? 0.6 : 0.46));
}

/**
 * 漏網目標撞向鏡頭的演出時間（實際毫秒）與扣血時機。
 * 比喻：像丟過來的枕頭——先看到它越飛越大塞滿視野，「碰」到臉的那一刻才痛；所以扣血放在演出 75% 處，而不是一開始。
 */
export const paradeCrash = { durationMs: 340, impactAt: 0.75, growth: 0.82 };

/** 撞向鏡頭演出中某一刻的大小倍率與透明度。age 0–1；大小用 1/(1 − growth·age) 越來越快放大，最後 25% 淡出。 */
export function paradeCrashFrame(age: number) {
  const a = Math.min(1, Math.max(0, age));
  return { scale: 1 / (1 - paradeCrash.growth * a), alpha: a < paradeCrash.impactAt ? 1 : 1 - (a - paradeCrash.impactAt) / (1 - paradeCrash.impactAt) };
}

/**
 * 逐一來襲的排程（實際毫秒，從子彈時間開始算）。2026-12-04 製作者試玩：「打倒兩個，剩下的三個都一口氣飛過了」，
 * 要求「個別飛過來的要有時間差，這樣才能一一打倒」。
 * 四個目標各自飛 flightMs，抵達時間每隔 gapMs 一個。最後一次撞擊演出在子彈時間結束前播完。
 */
export const paradeSchedule = { firstArriveMs: 1750, gapMs: 1200, flightMs: 1750 };

/** 第 i 個目標的抵達時間（子彈時間開始後的實際毫秒）。 */
export function paradeArrivalMs(i: number) {
  return paradeSchedule.firstArriveMs + i * paradeSchedule.gapMs;
}

/**
 * 第 i 個目標在子彈時間中的飛行進度。
 * @param counterProgress 子彈時間進度 0–1（paradeStage 的 progress）。
 * @returns t：0 = 還在邊緣待命、1 = 撞到鏡頭前；life：離抵達還剩幾成飛行時間（給光圈縮小用，待命時大於 1 會被夾成 1）。
 */
export function paradeFlight(i: number, counterProgress: number) {
  const nowMs = counterProgress * paradeTiming.counterRealMs;
  const arrive = paradeArrivalMs(i);
  const elapsed = Math.min(1, Math.max(0, (nowMs - (arrive - paradeSchedule.flightMs)) / paradeSchedule.flightMs));
  // 接近玩家時放慢位移，讓目標在近處保留較長的瞄準時間。
  const t = 1 - (1 - elapsed) ** 2.1;
  return { t, life: Math.min(1, Math.max(0, (arrive - nowMs) / paradeSchedule.flightMs)), arrived: nowMs >= arrive };
}

export type ParadeKind = 'servant' | 'palanquin';
/**
 * 四個目標從左右邊緣進場，童僕與喜轎交錯。座標對應 1280 × 720 畫面。
 */
export const paradeLayout: { kind: ParadeKind; from: Point; to: Point }[] = [
  { kind: 'servant', from: { x: -40, y: 150 }, to: { x: 430, y: 300 } },
  { kind: 'palanquin', from: { x: 1320, y: 120 }, to: { x: 860, y: 280 } },
  { kind: 'servant', from: { x: 1320, y: 470 }, to: { x: 880, y: 500 } },
  { kind: 'palanquin', from: { x: -40, y: 480 }, to: { x: 400, y: 520 } },
];

export const brideParadeLayout: typeof paradeLayout = [
  { kind: 'servant', from: { x: -40, y: 172 }, to: { x: 510, y: 320 } },
  { kind: 'palanquin', from: { x: 1320, y: 150 }, to: { x: 765, y: 307 } },
  { kind: 'servant', from: { x: 1320, y: 420 }, to: { x: 750, y: 385 } },
  { kind: 'palanquin', from: { x: -40, y: 430 }, to: { x: 520, y: 402 } },
];

/**
 * 某個目標在某一刻的位置與顯示大小（px）。
 * 召喚段：從畫面外滑到起點內側、很小；子彈時間：沿直線飛向終點，大小依「近大遠小」1/z 放大。
 * @param i 第幾個目標，用來錯開時間，避免六個同時抵達。
 */
export function paradeTargetAt(i: number, stage: ParadeStage, progress: number, now: number, layout = paradeLayout) {
  const { from, to } = layout[i];
  const sway = Math.sin(now / 1000 * 3 + i * 1.7) * 10;
  if (stage === 'roar') return { x: from.x, y: from.y, size: 0, visible: false };
  const inner = { x: from.x + (640 - from.x) * 0.12, y: from.y + (360 - from.y) * 0.12 };
  if (stage === 'summon') {
    const t = Math.min(1, Math.max(0, progress * 1.4 - i * 0.07));
    return { x: from.x + (inner.x - from.x) * t, y: from.y + (inner.y - from.y) * t + sway, size: 46, visible: t > 0 };
  }
  // 每個目標依 paradeSchedule 輪流出發；z 從 1 線性縮到 paradeNearZ，大小 = 46 / z。
  // [舊代碼備查 2026-12-04] const z = 1 - 0.7 * t; const pull = (1 - z) / 0.7;（z 只縮到 0.3，最後約 150 px）
  // 製作者試玩：「沒到最接近玩家的視覺中攻擊消失了」。改縮到 0.2（最後約 230 px），貼臉感更強；1/z 讓最後一段放大最快。
  // [舊代碼備查 2026-12-04] const t = Math.min(1, Math.max(0, (progress - i * 0.04) / (1 - i * 0.04)));
  // 舊版六個同時出發、只錯開 4%，最後幾個幾乎一起抵達。改用 paradeFlight 的逐一排程：沒輪到的在邊緣待命（小、遠）。
  const { t } = paradeFlight(i, progress);
  const z = 1 - (1 - paradeNearZ) * t;
  const pull = (1 - z) / (1 - paradeNearZ);
  return { x: inner.x + (to.x - inner.x) * pull + sway, y: inner.y + (to.y - inner.y) * pull, size: 46 / z, visible: true };
}
