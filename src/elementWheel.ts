// 換符扇形選單（ME-06）的手勢判定：輕點、按住展開、往方向甩後放開。純函式，不碰 DOM，方便單元測試。
// 比喻：像轉角的收銀台抽屜，只能往外拉，所以選單從右下角往左上方「扇」開，不畫完整的圓。
// 自學關鍵字：marking menu（標記選單，Kurtenbach 1993）、pie menu、Math.atan2、角度差的環繞處理。

export type WheelElement = 'fire' | 'thunder' | 'wind';

/**
 * 扇形選單數值表。
 * - holdMs：按住超過這麼久才展開選單；比這短又沒移動就算「輕點」。
 * - flickPx：手指移動超過這個距離，不等 holdMs 也直接展開並依方向選（熟練玩家一甩即選）。
 * - slowFactor：選單開著時的遊戲速度倍率（ME-06 2026-12-03 定案為 0.3）。
 * - maxOffsetDeg：手指方向離最近的格子中心超過這個角度就算「取消」，例如往右下角拉回去。
 */
export const wheelTuning = {
  holdMs: 180,
  flickPx: 20,
  slowFactor: 0.3,
  maxOffsetDeg: 45,
} as const;

/**
 * 三個格子的方向，角度用一般數學座標（0° 朝右、90° 朝上，逆時針為正）。
 * 換符鈕在右下角，大拇指往左、左上、上三個方向最好甩，所以三格各占 45°，中心落在 180°、135°、90°。
 */
export const wheelSectors: ReadonlyArray<{ element: WheelElement; centerDeg: number }> = [
  { element: 'fire', centerDeg: 180 },
  { element: 'thunder', centerDeg: 135 },
  { element: 'wind', centerDeg: 90 },
];

/** 兩個角度相差多少度，結果在 0 到 180 之間（處理 350° 與 10° 只差 20° 這類環繞情況）。 */
function angleGap(a: number, b: number) {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

/**
 * 依手指相對按下點的位移（螢幕座標，y 向下為正）選出格子。
 * 位移不到 flickPx 時還在中心區，回傳 undefined；方向離每一格都太遠也回傳 undefined（取消）。
 */
export function pickSector(dx: number, dy: number): WheelElement | undefined {
  if (Math.hypot(dx, dy) < wheelTuning.flickPx) return undefined;
  // 螢幕的 y 軸向下，數學座標向上，所以把 dy 取負號再算 atan2。
  const deg = (Math.atan2(-dy, dx) * 180 / Math.PI + 360) % 360;
  let best: { element: WheelElement; gap: number } | undefined;
  for (const sector of wheelSectors) {
    const gap = angleGap(deg, sector.centerDeg);
    if (gap <= wheelTuning.maxOffsetDeg && (!best || gap < best.gap)) best = { element: sector.element, gap };
  }
  return best?.element;
}

/** 按住中的狀態要不要展開選單：按超過 holdMs，或手指已經甩出 flickPx。 */
export function shouldOpen(heldMs: number, dx: number, dy: number) {
  return heldMs >= wheelTuning.holdMs || Math.hypot(dx, dy) >= wheelTuning.flickPx;
}

export type WheelRelease = { kind: 'tap' } | { kind: 'pick'; element: WheelElement } | { kind: 'cancel' };

/**
 * 手指放開時要做什麼。
 * - 選單沒展開：當作輕點，切回上一種符。
 * - 選單展開且方向落在某一格：切到那一格。
 * - 選單展開但手指在中心區或方向不對：取消，不換符。
 */
export function releaseAction(open: boolean, dx: number, dy: number): WheelRelease {
  if (!open) return { kind: 'tap' };
  const element = pickSector(dx, dy);
  return element ? { kind: 'pick', element } : { kind: 'cancel' };
}
