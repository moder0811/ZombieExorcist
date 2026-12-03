import { describe, expect, it } from 'vitest';
import { breakSeal, createEnemy, inEllipse, refreshSeal, shootEnemy, tuning } from './rules';

describe('義莊戰鬥規則', () => {
  it('額符可射破，屍丹在時間到時復原', () => {
    const boss = createEnemy();
    for (let shot = 0; shot < 6; shot++) shootEnemy(boss, 'seal', 1000);
    expect(boss.seal).toBe(0);
    expect(shootEnemy(boss, 'core', 6999)).toBe(16);
    refreshSeal(boss, 7000);
    expect(boss.seal).toBe(tuning.sealHp);
    expect(shootEnemy(boss, 'core', 7000)).toBeCloseTo(4.4);
  });

  it('重複破防不延長已開啟的弱點，首階段保留半血', () => {
    const boss = createEnemy();
    boss.hp = 1202;
    expect(breakSeal(boss, 1000)).toBe(true);
    expect(breakSeal(boss, 1100)).toBe(false);
    expect(boss.coreUntil).toBe(7000);
    expect(shootEnemy(boss, 'core', 2000)).toBe(2);
    expect(boss.hp).toBe(1200);
  });

  it('胸口命中同時檢查水平和垂直位置', () => {
    expect(inEllipse(500, 260, 500, 260, 20, 30)).toBe(true);
    expect(inEllipse(500, 200, 500, 260, 20, 30)).toBe(false);
  });
});