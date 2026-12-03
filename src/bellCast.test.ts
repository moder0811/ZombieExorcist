import { describe, expect, it } from 'vitest';
import { bellCastAnchor, bellCastFrame } from './bellCast';

describe('鬼新娘搖鈴施法', () => {
  it('從抬手進入放燈最高姿勢，再回到待機', () => {
    expect(bellCastFrame(-721)).toBe(0);
    expect(bellCastFrame(-600)).toBe(1);
    expect(bellCastFrame(-1)).toBe(5);
    expect(bellCastFrame(0)).toBe(5);
    expect(bellCastFrame(440)).toBe(0);
  });

  it('兩種立繪的魂燈位置都跟著鈴抬高', () => {
    for (const unveiled of [false, true]) {
      expect(bellCastAnchor(unveiled, 5).y).toBeLessThan(bellCastAnchor(unveiled, 0).y - 40);
      expect(bellCastAnchor(unveiled, 9).y).toBeGreaterThan(bellCastAnchor(unveiled, 5).y);
    }
  });
});