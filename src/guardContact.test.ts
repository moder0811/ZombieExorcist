import { expect, it } from 'vitest';
import { guardEffectMs, guardQuality, guardStop } from './guardContact';

// [舊代碼備查 2026-12-04] it('只在按住格擋且命中前 165ms 內判定精準格擋', () => {
//   expect(guardQuality(true, 165)).toBe('perfect');
//   expect(guardQuality(true, 166)).toBe('normal');
// 2026-12-04 規則變更（製作者同意修改本測試）：精準格擋窗 165 → 250 ms，套用所有招式。原因：製作者希望看到青綠圈再按有餘裕（人眼反應約 0.25 秒）。
it('只在按住格擋且命中前 250ms 內判定精準格擋', () => {
  expect(guardQuality(false, 0)).toBe('none');
  expect(guardQuality(true, 0)).toBe('perfect');
  expect(guardQuality(true, 250)).toBe('perfect');
  expect(guardQuality(true, 251)).toBe('normal');
  expect(guardStop(true)).toBeGreaterThan(guardStop(false));
  expect(guardEffectMs).toBeGreaterThan(guardStop(true));
});