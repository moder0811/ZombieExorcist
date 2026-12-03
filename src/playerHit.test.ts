import { describe, expect, it } from 'vitest';
import { resolvePlayerHit } from './playerHit';
import { createWard, wardTuning } from './ward';

describe('玩家受擊結算', () => {
  it('沒格擋：護身符先吸收，超出才扣氣血，計入受擊', () => {
    const ward = createWard();
    ward.energy = 10;
    expect(resolvePlayerHit(25, 'none', ward, 100, 500)).toEqual({ absorbed: 10, taken: 15, counted: true });
  });

  it('沒格擋但護身符全數吸收，仍計入受擊', () => {
    const ward = createWard();
    expect(resolvePlayerHit(12, 'none', ward, 100, 500)).toEqual({ absorbed: 12, taken: 0, counted: true });
  });

  it('一般格擋：傷害剩四分之一，不計入受擊', () => {
    const ward = createWard();
    ward.energy = 0;
    expect(resolvePlayerHit(38, 'normal', ward, 100, 500)).toEqual({ absorbed: 0, taken: 10, counted: false });
  });

  it('精準格擋：全擋，不動護身符也不重設回充計時', () => {
    const ward = createWard();
    ward.energy = 5;
    ward.resumeAt = 123;
    expect(resolvePlayerHit(38, 'perfect', ward, 100, 500)).toEqual({ absorbed: 0, taken: 0, counted: false });
    expect(ward).toEqual({ energy: 5, resumeAt: 123 });
  });

  it('扣血不超過剩餘氣血，並重設護身符回充時間', () => {
    const ward = createWard();
    ward.energy = 0;
    expect(resolvePlayerHit(38, 'none', ward, 7, 500).taken).toBe(7);
    expect(ward.resumeAt).toBe(500 + wardTuning.delayMs);
  });
});

describe('紅袖：格擋只減半', () => {
  it('一般格擋：40 只承受 20，不計入受擊', () => {
    const ward = createWard();
    ward.energy = 0;
    expect(resolvePlayerHit(40, 'normal', ward, 100, 500, 0.5)).toEqual({ absorbed: 0, taken: 20, counted: false });
  });

  it('精準格擋也一樣只減半，不能全擋', () => {
    const ward = createWard();
    ward.energy = 0;
    expect(resolvePlayerHit(40, 'perfect', ward, 100, 500, 0.5)).toEqual({ absorbed: 0, taken: 20, counted: false });
  });

  it('沒格擋：全額 40，計入受擊', () => {
    const ward = createWard();
    ward.energy = 0;
    expect(resolvePlayerHit(40, 'none', ward, 100, 500, 0.5)).toEqual({ absorbed: 0, taken: 40, counted: true });
  });
});
