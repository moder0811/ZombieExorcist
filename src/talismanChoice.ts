// 選符規則（ME-03、ME-06，2026-12-04 定案）：鎮魂符是不耗咒力的基礎符，雷火風是要花咒力的元素符。
// 比喻：鎮魂符是隨身的原子筆，永遠寫得出來；元素符是限量的特殊墨水，對的時機用才划算，用完就回原子筆。
// 純函式，不碰 Phaser，方便測試。
import type { TalismanElement } from './talismanFx';

export type ElementalTalisman = Exclude<TalismanElement, 'basic'>;

/** 開戰時選用的符：鎮魂符。 */
export const defaultTalisman: TalismanElement = 'basic';
/** 開戰時「上一次用的元素符」：觸控第一次輕點換符鈕就切到它。 */
export const defaultElemental: ElementalTalisman = 'fire';

/**
 * 這一張實際擲出哪種符。選鎮魂符就擲鎮魂符；選元素符但咒力不夠付，也改擲鎮魂符（全額傷害，不另外打折）。
 * fallback 為 true 表示「想擲元素符但咒力不足」，介面可據此提示。
 */
export function resolveThrow(selected: TalismanElement, spirit: number, costOf: (element: TalismanElement) => number) {
  if (selected === 'basic') return { element: 'basic' as TalismanElement, fallback: false };
  return spirit >= costOf(selected)
    ? { element: selected, fallback: false }
    : { element: 'basic' as TalismanElement, fallback: true };
}

/** 觸控輕點換符鈕：用元素符時回鎮魂符；用鎮魂符時切到上一次用的元素符。 */
export function toggleTarget(selected: TalismanElement, lastElemental: ElementalTalisman): TalismanElement {
  return selected === 'basic' ? lastElemental : 'basic';
}

/** 鍵盤 1／2／3：按下的元素符正在使用中就回鎮魂符，否則切到該元素符。 */
export function keyTarget(selected: TalismanElement, pressed: ElementalTalisman): TalismanElement {
  return selected === pressed ? 'basic' : pressed;
}

/** 鍵盤 Q：依鎮魂符 → 火 → 雷 → 風的順序輪流。 */
export const cycleOrder: readonly TalismanElement[] = ['basic', 'fire', 'thunder', 'wind'];
export function cycleTarget(selected: TalismanElement): TalismanElement {
  return cycleOrder[(cycleOrder.indexOf(selected) + 1) % cycleOrder.length];
}
