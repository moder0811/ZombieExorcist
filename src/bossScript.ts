// 鬼新娘的出招表與排程。只放資料與純函式，不碰 Phaser，讓出招循環可以直接寫測試。
// 自學關鍵字：表驅動設計（table-driven design）、有限狀態機（finite state machine）。
import { paradeLead, paradeTiming } from './rageEasterEgg';

export type Phase = 1 | 2;
// [舊代碼備查 2026-12-04] export type Move = 'lantern' | 'charge' | 'bell' | 'ribbon';
// 新增 rage（百鬼迎親，EN-01）：不在固定循環裡，只由胸部惹怒插隊觸發（interjectMove）。
export type Move = 'lantern' | 'charge' | 'bell' | 'ribbon' | 'rage';
/** idle 是招式之間的空檔；turn 是半血轉階段的停拍，不屬於出招表。 */
export type ScriptMove = Move | 'idle' | 'turn';

/**
 * 每招的前搖（lead，出招到生效的毫秒數）與命中傷害，依階段分開。
 * 調數值只改這張表，`main.ts` 不再寫死三元運算式。
 */
/**
 * 紅袖逼近（ribbon）的分段時間。2026-12-03 改成「逼近 → 子彈時間倒數 → 擊破或重傷」。
 * - windupMs：起手，新娘舉袖、袖口亮紅光。
 * - approachMs：逼近，袖口從新娘身邊朝鏡頭放大，正常速度。
 * - counterRealMs：子彈時間的「實際」秒數。手機觸控瞄準比滑鼠慢，所以用玩家感受到的真實時間來設計。
 * - slowFactor：子彈時間的遊戲速度倍率。遊戲時間 = 實際時間 × 倍率。
 * - breakHits：擊破袖口需要打中幾次。
 * - guardFactor：（2026-12-03 起停用，保留待 ME-04）舊版「格擋紅袖只減半」的比例。
 *   ME-01 後紅袖改走過渡規則：精準視同一般格擋、付護身符 20，main.ts 不再讀這個值；ME-04 統一「擋不乾淨」時再決定刪除或重新啟用。
 * 以上數值都從這裡調，`main.ts` 與繪製模組只讀不寫。
 */
export const ribbonTiming = {
  windupMs: 600,
  approachMs: 1200,
  counterRealMs: 2000,
  slowFactor: 0.25,
  breakHits: 3,
  guardFactor: 0.5,
} as const;

/** 子彈時間在「遊戲時間」裡佔多久（實際 2 秒 × 0.25 = 500 ms）。 */
export const ribbonCounterGameMs = ribbonTiming.counterRealMs * ribbonTiming.slowFactor;

/** 紅袖整招的前搖（遊戲時間），由三段加總，避免改一段忘了改總數。 */
const ribbonLead = ribbonTiming.windupMs + ribbonTiming.approachMs + ribbonCounterGameMs;

export const moveTable: Record<Move, { lead: Record<Phase, number>; damage: number }> = {
  lantern: { lead: { 1: 720, 2: 720 }, damage: 12 },
  charge: { lead: { 1: 3000, 2: 3000 }, damage: 38 },
  bell: { lead: { 1: 1600, 2: 1200 }, damage: 20 },
  // [舊代碼備查 2026-12-03] ribbon: { lead: { 1: 950, 2: 950 }, damage: 25 },
  // 換掉原因：舊版紅綢只飛 255 ms、傷害比蓄力還低又能完全格擋，沒有壓迫感。新版拉長成三段並改為重傷 40。
  ribbon: { lead: { 1: ribbonLead, 2: ribbonLead }, damage: 40 },
  // 百鬼迎親：前搖 = 怒喝 + 召喚 + 子彈時間（rageEasterEgg.ts 的 paradeLead）；damage 是「每漏一個目標」扣的氣血。
  rage: { lead: { 1: paradeLead, 2: paradeLead }, damage: paradeTiming.missDamage },
};

export type RibbonStage = 'windup' | 'approach' | 'counter';

/**
 * 依「距離生效還剩多少遊戲毫秒」判斷紅袖在哪一段。
 * 回傳 progress（該段的進度 0→1）與 realLeftMs（子彈時間剩下的實際毫秒，給倒數用；其他段為 0）。
 * 純函式，方便單元測試；remaining <= 0 代表已經生效，回傳 undefined。
 */
export function ribbonStage(remaining: number): { stage: RibbonStage; progress: number; realLeftMs: number } | undefined {
  if (remaining <= 0) return undefined;
  if (remaining <= ribbonCounterGameMs) {
    return { stage: 'counter', progress: 1 - remaining / ribbonCounterGameMs, realLeftMs: remaining / ribbonTiming.slowFactor };
  }
  const approachEnd = ribbonCounterGameMs + ribbonTiming.approachMs;
  if (remaining <= approachEnd) {
    return { stage: 'approach', progress: 1 - (remaining - ribbonCounterGameMs) / ribbonTiming.approachMs, realLeftMs: 0 };
  }
  return { stage: 'windup', progress: Math.max(0, 1 - (remaining - approachEnd) / ribbonTiming.windupMs), realLeftMs: 0 };
}

/** 固定出招循環。固定順序方便玩家背譜練習，也讓調數值時能用同一序列比較。 */
export const sequences: Record<Phase, readonly Move[]> = {
  1: ['lantern', 'charge', 'bell', 'lantern', 'ribbon'],
  2: ['ribbon', 'lantern', 'charge', 'bell'],
};

export const scriptTiming = {
  firstMoveMs: 1350,
  recoveryMs: { 1: 1820, 2: 1180 } as Record<Phase, number>,
  lanternFlightMs: { 1: 1550, 2: 1450 } as Record<Phase, number>,
  interruptRecoveryMs: 2400,
  ribbonKnockbackRecoveryMs: 2200,
  turnMs: 1350,
};

export type BossScript = { move: ScriptMove; moveAt: number; nextMove: number; pattern: number };

/** 建立開戰時的排程狀態。 */
export function createScript(): BossScript {
  return { move: 'idle', moveAt: 0, nextMove: scriptTiming.firstMoveMs, pattern: 0 };
}

/**
 * 空檔結束時從出招表取下一招，回傳剛開始的招式；還不能出招時回傳 undefined。
 * `blocked` 為 true 代表場上還有紅魂燈在飛，原設計要等它結束才出下一招。
 * 注意 pattern 跨階段持續累加，所以二階第一招取決於一階出過幾招（沿用原行為）。
 */
export function beginNextMove(script: BossScript, phase: Phase, now: number, blocked: boolean): Move | undefined {
  if (script.move !== 'idle' || blocked || now < script.nextMove) return undefined;
  const sequence = sequences[phase];
  const move = sequence[script.pattern++ % sequence.length];
  script.move = move;
  script.moveAt = now + moveTable[move].lead[phase];
  return move;
}

/** 前搖走完時回傳要結算的招式（含轉階段停拍），否則回傳 undefined。 */
export function dueMove(script: BossScript, now: number): Exclude<ScriptMove, 'idle'> | undefined {
  if (script.move === 'idle' || now < script.moveAt) return undefined;
  return script.move;
}

/** 招式正常結算後回到空檔，間隔依階段決定。 */
export function finishMove(script: BossScript, phase: Phase, now: number) {
  script.move = 'idle';
  script.nextMove = now + scriptTiming.recoveryMs[phase];
}

/** 招式被打斷（破咒、紅綢擊退）時提前回到空檔，給玩家較長的輸出時間。 */
export function cancelMove(script: BossScript, now: number, recoveryMs: number) {
  script.move = 'idle';
  script.nextMove = now + recoveryMs;
}

/**
 * 插隊出招：不照固定循環、也不等空檔間隔，只要目前是空檔就立刻開始這一招（百鬼迎親用）。
 * 回傳是否成功；正在出別招或轉階段時回傳 false，呼叫端下一格再試。不推進 pattern，固定循環照原順序繼續。
 */
export function interjectMove(script: BossScript, move: Move, phase: Phase, now: number) {
  if (script.move !== 'idle') return false;
  script.move = move;
  script.moveAt = now + moveTable[move].lead[phase];
  return true;
}

/** 進入半血轉階段的停拍，停拍結束後由 dueMove 回報 'turn'。 */
export function startTurn(script: BossScript, now: number) {
  script.move = 'turn';
  script.moveAt = now + scriptTiming.turnMs;
}

/**
 * 終極詛咒（docs/25 待決第 1 題：乙，二階門檻詛咒）。
 * 二階血量降到 hpRatio 以下時，下一個空檔插隊放一次「蓄力」——外觀與破咒操作完全沿用蓄力（射鈴 6 下打斷），
 * 差別只在沒打斷時：不是扣血，而是把玩家拖進陰界倖存戰（survivor.html 那間測試房）。每場固定 1 次，打斷也算用掉。
 * 前搖沿用 moveTable.charge（3 秒），所以這裡只放門檻。
 */
export const curseTuning = { hpRatio: 0.3 } as const;

/** 這一格要不要排入終極詛咒：二階、血量到門檻、這場還沒放過。純函式，方便測試門檻邊界。 */
export function shouldQueueCurse(phase: Phase, hp: number, maxHp: number, used: boolean) {
  return phase === 2 && !used && hp > 0 && hp <= maxHp * curseTuning.hpRatio;
}
