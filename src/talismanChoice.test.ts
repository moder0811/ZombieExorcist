import { describe, expect, it } from 'vitest';
import { cycleTarget, defaultElemental, defaultTalisman, keyTarget, resolveThrow, toggleTarget } from './talismanChoice';
import { TALISMAN_SPECS, type TalismanElement } from './talismanFx';

const costOf = (element: TalismanElement) => TALISMAN_SPECS[element].spiritCost;

describe('選符規則', () => {
  it('開戰預設用鎮魂符，鎮魂符不耗咒力', () => {
    expect(defaultTalisman).toBe('basic');
    expect(TALISMAN_SPECS.basic.spiritCost).toBe(0);
    expect(TALISMAN_SPECS.basic.label).toBe('鎮魂符');
  });

  it('選鎮魂符時咒力是 0 也照擲，不算咒力不足', () => {
    expect(resolveThrow('basic', 0, costOf)).toEqual({ element: 'basic', fallback: false });
  });

  it('選元素符且咒力足夠就擲元素符，不夠則改擲鎮魂符並標示不足', () => {
    expect(resolveThrow('thunder', 6, costOf)).toEqual({ element: 'thunder', fallback: false });
    expect(resolveThrow('thunder', 5, costOf)).toEqual({ element: 'basic', fallback: true });
  });

  it('觸控輕點在鎮魂符與上一次用的元素符之間來回', () => {
    expect(toggleTarget('basic', defaultElemental)).toBe('fire');
    expect(toggleTarget('thunder', 'thunder')).toBe('basic');
    expect(toggleTarget('basic', 'wind')).toBe('wind');
  });

  it('鍵盤再按一次同一個元素鍵就回鎮魂符', () => {
    expect(keyTarget('basic', 'fire')).toBe('fire');
    expect(keyTarget('fire', 'fire')).toBe('basic');
    expect(keyTarget('fire', 'wind')).toBe('wind');
  });

  it('Q 在四種符之間輪流', () => {
    expect(cycleTarget('basic')).toBe('fire');
    expect(cycleTarget('fire')).toBe('thunder');
    expect(cycleTarget('wind')).toBe('basic');
  });
});
