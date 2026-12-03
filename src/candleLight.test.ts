// 燭光亮度測試：確認不會失控、兩盞燈不同步、偶爾會被「風吹」暗下來。
import { describe, expect, it } from 'vitest';
import { createCandleFlicker } from './candleLight';

/** 以 60 fps 跑指定秒數，回傳每幀亮度。 */
const run = (seed: number, seconds: number) => {
  const f = createCandleFlicker(seed);
  return Array.from({ length: seconds * 60 }, () => f.step(1000 / 60));
};

describe('燭火亮度', () => {
  it('亮度永遠在 0.5–1.1 之間', () => {
    const v = run(1, 60);
    expect(Math.min(...v)).toBeGreaterThanOrEqual(0.5);
    expect(Math.max(...v)).toBeLessThanOrEqual(1.1);
  });

  it('兩盞燈用不同種子，亮度不同步', () => {
    const a = run(1009, 5);
    const b = run(1009 + 7919, 5);
    const same = a.filter((x, i) => Math.abs(x - b[i]) < 0.01).length;
    expect(same / a.length).toBeLessThan(0.2);
  });

  it('一分鐘內會出現幾次明顯變暗（低於 0.75）', () => {
    const v = run(42, 60);
    let dips = 0;
    for (let i = 1; i < v.length; i++) if (v[i] < 0.75 && v[i - 1] >= 0.75) dips++;
    expect(dips).toBeGreaterThanOrEqual(5);
    expect(dips).toBeLessThanOrEqual(40);
  });
});
