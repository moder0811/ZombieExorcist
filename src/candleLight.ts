// 燭火光暈：柔邊漸層貼圖＋不規則、各盞各自跳動的亮度。純函式部分不碰 Phaser，可單元測試。
// 比喻：舊版像兩顆同步呼吸的 LED（兩條正弦波相加，週期固定、左右一致、圓邊很硬）；
// 真的燭火是「平常微微晃，偶爾被風吹得一暗再慢慢回來」，而且每盞燈各晃各的。
// 自學關鍵字：value noise（值雜訊）、random walk（隨機漫步）、指數平滑（exponential smoothing）、radial gradient。
import type Phaser from 'phaser';

/** 背景圖上兩盞紅燈籠的燈身中心（1280 × 720 畫面座標，由實跑截圖量出）。 */
export const lanternSpots = [
  { x: 55, y: 225 },
  { x: 1226, y: 225 },
] as const;

/** 可重現的亂數（mulberry32）。給種子就得到固定序列，測試和兩盞燈的「不同步」都靠它。 */
export function seededRandom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type CandleFlicker = { step: (dtMs: number) => number };

/**
 * 建立一盞燭火的亮度產生器。每次 step(dt) 回傳亮度倍率，平常約 0.85–1.05，被「風吹」時短暫掉到約 0.6。
 * 運作原理：
 * 1. 每 50–130 ms 隨機換一個「目標亮度」，目前亮度用指數平滑追過去 → 不規則但不跳格的晃動。
 * 2. 每秒約 0.35 次機率觸發一次「風吹」：目標直接壓到 0.55–0.7，之後自然回升 → 偶發的一暗。
 * 3. 再疊一條很小的高頻抖動，模擬火焰尖端的細碎閃爍。
 * @param seed 種子。兩盞燈用不同種子，就不會同步。
 */
export function createCandleFlicker(seed: number): CandleFlicker {
  const rand = seededRandom(seed);
  let value = 0.95;
  let target = 0.95;
  let nextChange = 0;
  let clock = 0;
  return {
    step(dtMs: number) {
      const dt = Math.max(0, Math.min(100, dtMs));
      clock += dt;
      if (clock >= nextChange) {
        nextChange = clock + 50 + rand() * 80;
        target = 0.86 + rand() * 0.18;
        if (rand() < 0.35 * (nextChange - clock) / 1000) target = 0.55 + rand() * 0.15;
      }
      // 指數平滑：每毫秒往目標靠近一點，k 越大追得越快。用 1 − e^(−dt/τ) 讓不同幀率下速度一致。
      value += (target - value) * (1 - Math.exp(-dt / 45));
      const sparkle = (rand() - 0.5) * 0.04;
      return Math.max(0.5, Math.min(1.1, value + sparkle));
    },
  };
}

/**
 * 產生柔邊光暈貼圖：中心白、往外照「平方」衰減到全透明。
 * 用平方衰減而不是線性，光暈中心比較集中、邊緣淡得比較快，比較像真實的光。只需建立一次。
 */
export function ensureGlowTexture(textures: Phaser.Textures.TextureManager, key = 'candle-glow') {
  if (textures.exists(key)) return key;
  const size = 256;
  const canvas = textures.createCanvas(key, size, size);
  if (!canvas) return key;
  const ctx = canvas.getContext();
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (let i = 0; i <= 10; i++) {
    const r = i / 10;
    g.addColorStop(r, `rgba(255,255,255,${((1 - r) ** 2).toFixed(3)})`);
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  canvas.refresh();
  return key;
}
