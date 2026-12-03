import { describe, expect, it } from 'vitest';
import { breakSeal, createEnemy, defaultMode, difficultyModes, healPlayer, healTuning, inEllipse, refreshSeal, shootEnemy, tuning } from './rules';

describe('義莊戰鬥規則', () => {
  it('額符可射破，屍丹在時間到時復原', () => {
    const boss = createEnemy();
    for (let shot = 0; shot < 6; shot++) shootEnemy(boss, 'seal', 1000);
    expect(boss.seal).toBe(0);
    expect(shootEnemy(boss, 'core', 6999)).toBe(16);
    refreshSeal(boss, 7000);
    expect(boss.seal).toBe(tuning.sealHp);
    expect(shootEnemy(boss, 'core', 7000)).toBe(4);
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

// 2026-12-03 新增：ME-02 氣血定案（docs/23 差異 11 到 15）。只新增，不動上面既有的測試。
describe('難度模式與氣血（ME-02）', () => {
  it('預設新手模式；新手氣血 250、挑戰氣血 150', () => {
    expect(defaultMode).toBe('novice');
    expect(difficultyModes.novice.maxPlayerHp).toBe(250);
    expect(difficultyModes.challenge.maxPlayerHp).toBe(150);
    expect(difficultyModes.novice.label).toBe('新手模式');
    expect(difficultyModes.challenge.label).toBe('挑戰模式');
  });

  it('回血量：擊破紅袖 +10、打掉紙蝶 +6、誤射白燈扣 8', () => {
    expect(healTuning).toEqual({ ribbonShatter: 10, butterfly: 6, whiteLanternPenalty: 8 });
  });

  it('回血不超過當前模式的上限', () => {
    expect(healPlayer(100, healTuning.butterfly, difficultyModes.challenge.maxPlayerHp)).toBe(106);
    expect(healPlayer(145, healTuning.ribbonShatter, difficultyModes.challenge.maxPlayerHp)).toBe(150);
    expect(healPlayer(245, healTuning.ribbonShatter, difficultyModes.novice.maxPlayerHp)).toBe(250);
  });
});
