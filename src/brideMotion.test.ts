import { describe, expect, it } from 'vitest';
import { brideMotionFrame, motionInfluence } from './brideMotion';

describe('鬼新娘局部回彈', () => {
  it('甩鈴與受擊後有方向與反向回彈，最後回到母版', () => {
    expect(brideMotionFrame(0, 1)).toBe(0);
    expect(brideMotionFrame(65, 1)).toBeGreaterThan(0);
    expect(brideMotionFrame(210, 1)).toBeLessThan(0);
    expect(brideMotionFrame(65, -1)).toBeLessThan(0);
    expect(brideMotionFrame(560, 1)).toBe(0);
  });

  it('只影響局部區域，邊界回到原始圖像', () => {
    expect(motionInfluence(100, 100, 100, 100, 40, 30)).toBe(1);
    expect(motionInfluence(140, 100, 100, 100, 40, 30)).toBe(0);
    expect(motionInfluence(100, 65, 100, 100, 40, 30)).toBe(0);
  });
});