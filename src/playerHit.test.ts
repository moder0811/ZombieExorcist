// 玩家受擊結算測試：對應 docs/11 ME-01、ME-02 定案與 docs/23 差異 1 到 4、6、9、10、16。
import { describe, expect, it } from 'vitest';
import { resolvePlayerHit, whiteLanternBackfire } from './playerHit';
import { createWard, isBroken, payGuard } from './ward';

// [舊代碼備查 2026-12-03] 舊規則下的 8 個測試（護身符先吸收所有傷害、一般格擋剩四分之一、紅袖格擋傳入 guardFactor 0.5 只減半）。
// ME-01 定案後沒格擋不再經過護身符，一般格擋改扣護身符、不夠付就擋不住，紅袖改為「精準視同一般」，依 docs/23 改寫。
// it('沒格擋：護身符先吸收，超出才扣氣血，計入受擊') → resolvePlayerHit(25, 'none', ward(10), 100, 500) = { absorbed: 10, taken: 15, counted: true }
// it('沒格擋但護身符全數吸收，仍計入受擊') → resolvePlayerHit(12, 'none', ward(32), 100, 500) = { absorbed: 12, taken: 0, counted: true }
// it('一般格擋：傷害剩四分之一，不計入受擊') → resolvePlayerHit(38, 'normal', ward(0), 100, 500) = { absorbed: 0, taken: 10, counted: false }
// it('精準格擋：全擋，不動護身符也不重設回充計時') → resolvePlayerHit(38, 'perfect', ward(5, resumeAt 123), ...) = 全 0；ward 維持 { energy: 5, resumeAt: 123 }
// it('扣血不超過剩餘氣血，並重設護身符回充時間') → resolvePlayerHit(38, 'none', ward(0), 7, 500).taken = 7；ward.resumeAt = 500 + 2600
// it('紅袖 一般格擋：40 只承受 20，不計入受擊') → resolvePlayerHit(40, 'normal', ward(0), 100, 500, 0.5) = { absorbed: 0, taken: 20, counted: false }
// it('紅袖 精準格擋也一樣只減半，不能全擋') → resolvePlayerHit(40, 'perfect', ward(0), 100, 500, 0.5) = { absorbed: 0, taken: 20, counted: false }
// it('紅袖 沒格擋：全額 40，計入受擊') → resolvePlayerHit(40, 'none', ward(0), 100, 500, 0.5) = { absorbed: 0, taken: 40, counted: true }

describe('玩家受擊結算（ME-01）', () => {
  it('沒格擋：照原傷害扣氣血，護身符不動，計入受擊', () => {
    const ward = createWard();
    ward.energy = 10;
    expect(resolvePlayerHit(25, 'none', ward, 100, 500)).toEqual({ absorbed: 0, taken: 25, counted: true, broke: false });
    expect(ward).toEqual({ energy: 10, resumeAt: 0, brokenUntil: 0 });
  });

  it('沒格擋時，護身符就算是滿的也不幫忙擋', () => {
    const ward = createWard();
    expect(resolvePlayerHit(12, 'none', ward, 100, 500)).toEqual({ absorbed: 0, taken: 12, counted: true, broke: false });
    expect(ward.energy).toBe(40);
  });

  it('一般格擋夠付：氣血不扣，護身符扣原傷害一半，不計入受擊', () => {
    const ward = createWard();
    expect(resolvePlayerHit(38, 'normal', ward, 100, 500)).toEqual({ absorbed: 19, taken: 0, counted: false, broke: false });
    expect(ward.energy).toBe(21);
  });

  it('一般格擋不夠付：擋不住，照原傷害扣氣血，破防，計入受擊', () => {
    const ward = createWard();
    ward.energy = 0;
    expect(resolvePlayerHit(38, 'normal', ward, 100, 500)).toEqual({ absorbed: 0, taken: 38, counted: true, broke: true });
    expect(isBroken(ward, 500)).toBe(true);
  });

  it('精準格擋：都不扣，護身符回 6，不重設回充計時', () => {
    const ward = createWard();
    ward.energy = 5;
    ward.resumeAt = 123;
    expect(resolvePlayerHit(38, 'perfect', ward, 100, 500)).toEqual({ absorbed: 0, taken: 0, counted: false, broke: false });
    expect(ward).toEqual({ energy: 11, resumeAt: 123, brokenUntil: 0 });
  });

  it('扣血不超過剩餘氣血；沒格擋不碰護身符，所以不重設回充時間', () => {
    const ward = createWard();
    ward.energy = 0;
    expect(resolvePlayerHit(38, 'none', ward, 7, 500).taken).toBe(7);
    expect(ward.resumeAt).toBe(0);
  });
});

describe('破防期間（ME-01）', () => {
  it('破防中按格擋視同沒格擋：照原傷害扣氣血、計入受擊，精準也沒有回補', () => {
    const ward = createWard();
    ward.energy = 0;
    payGuard(ward, 40, 1000);
    expect(resolvePlayerHit(20, 'normal', ward, 100, 1500)).toEqual({ absorbed: 0, taken: 20, counted: true, broke: false });
    expect(resolvePlayerHit(20, 'perfect', ward, 100, 1600)).toEqual({ absorbed: 0, taken: 20, counted: true, broke: false });
    expect(ward.energy).toBe(0);
  });

  it('破防結束後恢復正常格擋', () => {
    const ward = createWard();
    ward.energy = 0;
    payGuard(ward, 40, 1000);
    ward.energy = 40;
    expect(resolvePlayerHit(20, 'normal', ward, 100, 3000)).toEqual({ absorbed: 10, taken: 0, counted: false, broke: false });
  });
});

describe('紅袖過渡規則：精準格擋視同一般格擋（ME-04 統一前）', () => {
  const ribbon = { perfectAsNormal: true };

  it('一般格擋：氣血不扣，護身符扣 20', () => {
    const ward = createWard();
    expect(resolvePlayerHit(40, 'normal', ward, 100, 500, ribbon)).toEqual({ absorbed: 20, taken: 0, counted: false, broke: false });
    expect(ward.energy).toBe(20);
  });

  it('精準格擋也只算一般：扣護身符 20，沒有回補', () => {
    const ward = createWard();
    expect(resolvePlayerHit(40, 'perfect', ward, 100, 500, ribbon)).toEqual({ absorbed: 20, taken: 0, counted: false, broke: false });
    expect(ward.energy).toBe(20);
  });

  it('護身符不夠付：擋不住，扣 40 並破防，計入受擊', () => {
    const ward = createWard();
    ward.energy = 0;
    expect(resolvePlayerHit(40, 'normal', ward, 100, 500, ribbon)).toEqual({ absorbed: 0, taken: 40, counted: true, broke: true });
  });

  it('沒格擋：全額 40，計入受擊，護身符不動', () => {
    const ward = createWard();
    expect(resolvePlayerHit(40, 'none', ward, 100, 500, ribbon)).toEqual({ absorbed: 0, taken: 40, counted: true, broke: false });
    expect(ward.energy).toBe(40);
  });
});

describe('誤射白魂燈（ME-02 第 4 題）', () => {
  it('扣 8 氣血並計入受擊，不超過剩餘氣血', () => {
    expect(whiteLanternBackfire(100)).toEqual({ taken: 8, counted: true });
    expect(whiteLanternBackfire(5)).toEqual({ taken: 5, counted: true });
  });
});
