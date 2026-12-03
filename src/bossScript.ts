// 鬼新娘的出招表與排程。只放資料與純函式，不碰 Phaser，讓出招循環可以直接寫測試。
// 自學關鍵字：表驅動設計（table-driven design）、有限狀態機（finite state machine）。

export type Phase = 1 | 2;
export type Move = 'lantern' | 'charge' | 'bell' | 'ribbon';
/** idle 是招式之間的空檔；turn 是半血轉階段的停拍，不屬於出招表。 */
export type ScriptMove = Move | 'idle' | 'turn';

/**
 * 每招的前搖（lead，出招到生效的毫秒數）與命中傷害，依階段分開。
 * 調數值只改這張表，`main.ts` 不再寫死三元運算式。
 */
export const moveTable: Record<Move, { lead: Record<Phase, number>; damage: number }> = {
  lantern: { lead: { 1: 720, 2: 720 }, damage: 12 },
  charge: { lead: { 1: 3000, 2: 3000 }, damage: 38 },
  bell: { lead: { 1: 1600, 2: 1200 }, damage: 20 },
  ribbon: { lead: { 1: 950, 2: 950 }, damage: 25 },
};

/** 固定出招循環。固定順序方便玩家背譜練習，也讓調數值時能用同一序列比較。 */
export const sequences: Record<Phase, readonly Move[]> = {
  1: ['lantern', 'charge', 'bell', 'lantern', 'ribbon'],
  2: ['ribbon', 'lantern', 'charge', 'bell'],
};

export const scriptTiming = {
  firstMoveMs: 1350,
  recoveryMs: { 1: 1820, 2: 1180 } as Record<Phase, number>,
  lanternFlightMs: { 1: 1550, 2: 1190 } as Record<Phase, number>,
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

/** 進入半血轉階段的停拍，停拍結束後由 dueMove 回報 'turn'。 */
export function startTurn(script: BossScript, now: number) {
  script.move = 'turn';
  script.moveAt = now + scriptTiming.turnMs;
}
