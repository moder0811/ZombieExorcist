// 陰界倖存戰：像素動畫選格（docs/24〈已交付的移動動畫〉）。純函式，不碰 Phaser。
// 比喻：像翻頁動畫書——依「往哪走、走了多久」決定翻到第幾頁；跳屍則依跳躍狀態決定停在哪一頁。
import { survivorTuning, type Vec, type Zombie } from './survivorRules';

/**
 * 道士跑步圖表 pixel-taoist-run.png：128 × 144，每格 32 × 48，三列四格。
 * 第一列朝下（0–3）、第二列朝右（4–7）、第三列朝上（8–11）；朝左用朝右鏡射。
 * runFrameMs：每格 90 ms，四格一輪 0.36 秒。移動 320 px/s 時一輪前進約 115 px，和原本 260 px/s × 0.44 秒的步幅相同，腳步不會看起來在滑。
 * [舊代碼備查 2026-12-04] 每格 110 ms（配 260 px/s）。速度改 320 後若不跟著加快步頻，一步跨得太遠、像在溜冰。
 * 公式：每格毫秒 = 步幅 ÷ 速度 ÷ 4 × 1000 ≈ 114 ÷ 320 ÷ 4 × 1000 ≈ 89，取整 90。
 */
export const runFrameMs = 90;
export type Facing = 'down' | 'right' | 'left' | 'up';

/** 由移動向量決定朝向：橫向分量較大就朝左右，否則朝上下。斜走時以主要方向為準。 */
export function facingOf(v: Vec, previous: Facing): Facing {
  if (!v.x && !v.y) return previous;
  if (Math.abs(v.x) > Math.abs(v.y)) return v.x > 0 ? 'right' : 'left';
  return v.y < 0 ? 'up' : 'down';
}

/**
 * 道士此刻要顯示哪一格。
 * @returns sheet：'run' 用跑步圖表的 frame；'idle' 用站姿圖。flipX：朝左時鏡射（劍與符會跟著換手，Codex 已確認可接受）。
 * 停下時：朝下用站姿；朝左右上還沒有專用靜止圖，暫用該列第 1 格代替（Codex 之後補）。
 */
export function taoistFrame(facing: Facing, moving: boolean, runMs: number): { sheet: 'run' | 'idle'; frame: number; flipX: boolean } {
  const row = facing === 'down' ? 0 : facing === 'up' ? 2 : 1;
  const flipX = facing === 'left';
  if (!moving) return facing === 'down' ? { sheet: 'idle', frame: 0, flipX: false } : { sheet: 'run', frame: row * 4, flipX };
  return { sheet: 'run', frame: row * 4 + (Math.floor(runMs / runFrameMs) % 4), flipX };
}

/** 落地圖停留多久（ms）：落地後回到休息，前 140 ms 顯示落地姿勢，之後換回站姿。 */
export const landHoldMs = 140;

/**
 * 跳屍此刻要顯示哪一格。跳躍圖表 pixel-jiangshi-hop.png：128 × 48，0 屈身、1 蹬地、2 滯空、3 落地。
 * - 蹲（起跳預告）：0 屈身。
 * - 空中前 25%：1 蹬地；之後：2 滯空（高度由程式抬升）。
 * - 剛落地 landHoldMs 內：3 落地；其餘休息時間用站姿。
 */
export function jiangshiFrame(z: Zombie, now: number): { sheet: 'hop' | 'idle'; frame: number } {
  if (z.phase === 'crouch') return { sheet: 'hop', frame: 0 };
  if (z.phase === 'air') {
    const t = (now - z.phaseAt) / survivorTuning.hop.airMs;
    return { sheet: 'hop', frame: t < 0.25 ? 1 : 2 };
  }
  if (now - z.phaseAt >= 0 && now - z.phaseAt < landHoldMs) return { sheet: 'hop', frame: 3 };
  return { sheet: 'idle', frame: 0 };
}
