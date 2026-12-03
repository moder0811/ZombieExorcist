// 玩家被攻擊打到時的結算：判斷格擋結果 → 付護身符或扣氣血，並決定結算畫面要不要算一次「受擊」。
// 規則依據：docs/11 ME-01、ME-02 定案，前後差異見 docs/23。
import { healTuning } from './rules';
import { isBroken, payGuard, refundWard, wardTuning, type Ward } from './ward';

export type GuardResult = 'none' | 'normal' | 'perfect';

export type PlayerHit = {
  /** 這一擊付掉的護身符（一般格擋的消耗）。 */
  absorbed: number;
  /** 實際扣掉的氣血。 */
  taken: number;
  /** 是否計入結算的「受擊」。 */
  counted: boolean;
  /** 這一擊是否因護身符不夠付而破防。 */
  broke: boolean;
};

export type HitOptions = {
  /**
   * 精準格擋只算一般格擋（沒有回補）。目前用在紅袖：ME-04 統一「擋不乾淨」規則前的過渡做法，
   * 沿用舊版「紅袖連精準也擋不乾淨」的精神。
   */
  perfectAsNormal?: boolean;
};

// [舊代碼備查 2026-12-03] 舊版 resolvePlayerHit(amount, guard, ward, hp, now, guardFactor?)：
//   紅袖傳 guardFactor 0.5 → 格擋（含精準）承受一半並交給護身符吸收；一般格擋剩四分之一交給護身符；沒格擋也先由護身符吸收。
//   受擊只算「沒格擋」。ME-01 讓護身符只在格擋時使用，並新增「不夠付就擋不住、破防」，舊流程整段換掉。

/**
 * 結算一次攻擊。會直接修改 `ward`（護身符能量、回充時間、破防時間）。
 * 流程（白話）：
 * 1. 沒按格擋，或正在破防 → 照原傷害扣氣血，算受擊。
 * 2. 精準格擋 → 都不扣，護身符回 6。
 * 3. 一般格擋 → 付護身符「原傷害 × 0.5」；付不起就擋不住，照原傷害扣氣血、破防、算受擊。
 * 受擊的意義是「這一擊玩家沒有成功應對」，所以擋不住、破防中被打也都算。
 * 扣血不超過剩餘氣血，避免結算顯示負數。
 */
export function resolvePlayerHit(
  amount: number, guard: GuardResult, ward: Ward, hp: number, now: number, options: HitOptions = {},
): PlayerHit {
  const full = { absorbed: 0, taken: Math.min(hp, amount), counted: true, broke: false };
  if (guard === 'none' || isBroken(ward, now)) return full;
  if (guard === 'perfect' && !options.perfectAsNormal) {
    refundWard(ward, wardTuning.perfectRefund);
    return { absorbed: 0, taken: 0, counted: false, broke: false };
  }
  const { paid, cost } = payGuard(ward, amount, now);
  if (paid) return { absorbed: cost, taken: 0, counted: false, broke: false };
  return { ...full, broke: true };
}

/** 誤射白魂燈的反咒：扣 8 氣血（不超過剩餘氣血）並算受擊。白燈本身不會因此消失，由呼叫端處理（ME-02 第 4 題）。 */
export function whiteLanternBackfire(hp: number) {
  return { taken: Math.min(hp, healTuning.whiteLanternPenalty), counted: true };
}
