import { expect, it } from 'vitest';
import { castAngles, liveBellAnchor, liveCastActive } from './liveBrideRig';

it('抬肘和袖口的最高點錯開，收勢回到原本鈴的位置', () => {
  expect(castAngles(0).elbow).toBeGreaterThan(castAngles(140).elbow);
  expect(castAngles(0).cloth).toBeLessThan(castAngles(140).cloth);
  expect(liveCastActive(510)).toBe(false);
  for (const unveiled of [false, true]) {
    expect(liveBellAnchor(unveiled, 0).y).toBeLessThan(liveBellAnchor(unveiled, -720).y);
    expect(liveBellAnchor(unveiled, 510)).toEqual(liveBellAnchor(unveiled, -720));
  }
});