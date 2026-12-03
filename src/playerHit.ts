// 玩家被攻擊打到時的結算：格擋減傷 → 護身符吸收 → 扣氣血，並決定結算畫面要不要算一次「受擊」。
import { damageWard, guardedDamage, type Ward } from './ward';

export type GuardResult = 'none' | 'normal' | 'perfect';

export type PlayerHit = {
  /** 護身符吸收的量。 */
  absorbed: number;
  /** 實際扣掉的氣血。 */
  taken: number;
  /** 是否計入結算的「受擊」。 */
  counted: boolean;
};

/**
 * 結算一次攻擊。會直接修改 `ward`（護身符能量與回充時間）。
 * 受擊定義（2026-12-03 起）：沒有格擋就被打中才算，護身符有沒有吸收都一樣。
 * 理由是護身符會自動作用，不代表玩家做對了；格擋則是玩家主動的正確應對。
 * 舊版在格擋減傷後也會計數，結算看不出玩家擋下了幾招。
 * 精準格擋不碰護身符，所以不會重設回充計時，這點沿用原行為。
 */
export function resolvePlayerHit(
  amount: number, guard: GuardResult, ward: Ward, hp: number, now: number, guardFactor?: number,
): PlayerHit {
  // guardFactor：「擋不乾淨」的招式（目前只有紅袖）傳入，格擋（含精準）一律只承受這個比例，
  // 例如 0.5 就是 40 → 20。沒傳時沿用一般規則：一般格擋剩四分之一、精準格擋全擋。
  if (guardFactor !== undefined && guard !== 'none') {
    const { absorbed, overflow } = damageWard(ward, Math.ceil(amount * guardFactor), now);
    return { absorbed, taken: Math.min(hp, overflow), counted: false };
  }
  if (guard === 'perfect') return { absorbed: 0, taken: 0, counted: false };
  const incoming = guard === 'normal' ? guardedDamage(amount) : amount;
  const { absorbed, overflow } = damageWard(ward, incoming, now);
  return { absorbed, taken: Math.min(hp, overflow), counted: guard === 'none' };
}
