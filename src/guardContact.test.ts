import { expect, it } from 'vitest';
import { guardEffectMs, guardQuality, guardStop } from './guardContact';

it('只在按住格擋且命中前 165ms 內判定精準格擋', () => {
  expect(guardQuality(false, 0)).toBe('none');
  expect(guardQuality(true, 0)).toBe('perfect');
  expect(guardQuality(true, 165)).toBe('perfect');
  expect(guardQuality(true, 166)).toBe('normal');
  expect(guardStop(true)).toBeGreaterThan(guardStop(false));
  expect(guardEffectMs).toBeGreaterThan(guardStop(true));
});