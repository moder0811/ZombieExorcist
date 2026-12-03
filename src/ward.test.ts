// 護身符（格擋耐力）規則測試：對應 docs/11 ME-01 定案與 docs/23 差異 2、3、5、6、7、8。
// 比喻：護身符是「手力」，一般格擋會耗手力，精準格擋補回手力，耗盡就被打開（破防）。
import { describe, expect, it } from 'vitest';
import { createWard, guardCost, isBroken, payGuard, refundWard, stepWard, wardTuning } from './ward';

// [舊代碼備查 2026-12-03] 以下三個測試描述舊規則（護身符先吸收所有傷害、上限 32、停 2.6 秒後每秒 24、一般格擋剩四分之一）。
// ME-01 改成「只有格擋才扣護身符、不夠付就擋不住並破防」，舊預期值已不成立，依製作者同意的 docs/23 改寫。
// it('護身符先吸收傷害，超出的部分轉給氣血', () => { const ward = createWard();
//   expect(damageWard(ward, 24, 200)).toEqual({ absorbed: 24, overflow: 0 }); expect(damageWard(ward, 12, 1400)).toEqual({ absorbed: 8, overflow: 4 });
//   expect(ward.energy).toBe(0); expect(ward.resumeAt).toBe(1400 + wardTuning.delayMs); });
// it('未達回充時間時能量維持，跨過門檻只計算剩餘時間', () => { const ward = createWard(); damageWard(ward, 32, 200);
//   stepWard(ward, 2800, 100); expect(ward.energy).toBe(0); stepWard(ward, 2850, 100); expect(ward.energy).toBeCloseTo(1.2);
//   stepWard(ward, 5850, 3000); expect(ward.energy).toBe(32); });
// it('桃木劍格擋先減傷，再由護身符吸收剩餘傷害', () => { const ward = createWard();
//   expect(damageWard(ward, guardedDamage(12), 200)).toEqual({ absorbed: 3, overflow: 0 }); expect(ward.energy).toBe(29); });

describe('護身符數值（ME-01 定案）', () => {
  it('上限 40、停 2 秒後每秒回 6、一般格擋扣五折、精準回 6、破防 2 秒', () => {
    expect(wardTuning).toMatchObject({ capacity: 40, delayMs: 2000, perSecond: 6, guardCostRate: 0.5, perfectRefund: 6, breakMs: 2000 });
    expect(createWard()).toEqual({ energy: 40, resumeAt: 0, brokenUntil: 0 });
  });

  it('格擋消耗 = 原傷害 × 0.5，有小數無條件進位', () => {
    expect(guardCost(12)).toBe(6);
    expect(guardCost(38)).toBe(19);
    expect(guardCost(25)).toBe(13);
    expect(guardCost(40)).toBe(20);
  });
});

describe('一般格擋付護身符', () => {
  it('夠付：扣掉消耗，並從這一刻重新計算回充延遲', () => {
    const ward = createWard();
    expect(payGuard(ward, 38, 200)).toEqual({ paid: true, cost: 19 });
    expect(ward.energy).toBe(21);
    expect(ward.resumeAt).toBe(200 + wardTuning.delayMs);
    expect(isBroken(ward, 200)).toBe(false);
  });

  it('不夠付：擋不住，護身符歸零並破防 2 秒', () => {
    const ward = createWard();
    ward.energy = 10;
    expect(payGuard(ward, 40, 1000)).toEqual({ paid: false, cost: 20 });
    expect(ward.energy).toBe(0);
    expect(isBroken(ward, 1000)).toBe(true);
    expect(isBroken(ward, 2999)).toBe(true);
    expect(isBroken(ward, 3000)).toBe(false);
  });

  it('剛好夠付不算破防', () => {
    const ward = createWard();
    ward.energy = 20;
    expect(payGuard(ward, 40, 0)).toEqual({ paid: true, cost: 20 });
    expect(ward.energy).toBe(0);
    expect(isBroken(ward, 0)).toBe(false);
  });
});

describe('回充', () => {
  it('停 2 秒後才開始回，每秒 6，不超過上限 40', () => {
    const ward = createWard();
    payGuard(ward, 40, 200);
    expect(ward.energy).toBe(20);
    stepWard(ward, 2200, 100);
    expect(ward.energy).toBe(20);
    stepWard(ward, 2300, 100);
    expect(ward.energy).toBeCloseTo(20.6);
    stepWard(ward, 6000, 3700);
    expect(ward.energy).toBe(40);
  });

  it('破防期間不回充，破防一結束就開始回（與 me01-ward.mjs 模擬算法一致）', () => {
    const ward = createWard();
    ward.energy = 10;
    payGuard(ward, 40, 1000);
    stepWard(ward, 2900, 1900);
    expect(ward.energy).toBe(0);
    stepWard(ward, 3100, 200);
    expect(ward.energy).toBeCloseTo(0.6);
  });
});

describe('精準格擋回補', () => {
  it('回 6，不超過上限，也不重設回充計時', () => {
    const ward = createWard();
    ward.energy = 30;
    ward.resumeAt = 123;
    refundWard(ward, wardTuning.perfectRefund);
    expect(ward.energy).toBe(36);
    refundWard(ward, wardTuning.perfectRefund);
    expect(ward.energy).toBe(40);
    expect(ward.resumeAt).toBe(123);
  });
});
