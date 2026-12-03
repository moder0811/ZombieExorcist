import { expect, it } from 'vitest';
import { createWard, damageWard, guardedDamage, stepWard, wardTuning } from './ward';

it('護身符先吸收傷害，超出的部分轉給氣血', () => {
  const ward = createWard();
  expect(damageWard(ward, 24, 200)).toEqual({ absorbed: 24, overflow: 0 });
  expect(damageWard(ward, 12, 1400)).toEqual({ absorbed: 8, overflow: 4 });
  expect(ward.energy).toBe(0);
  expect(ward.resumeAt).toBe(1400 + wardTuning.delayMs);
});

it('未達回充時間時能量維持，跨過門檻只計算剩餘時間', () => {
  const ward = createWard();
  damageWard(ward, 32, 200);
  stepWard(ward, 2800, 100);
  expect(ward.energy).toBe(0);
  stepWard(ward, 2850, 100);
  expect(ward.energy).toBeCloseTo(1.2);
  stepWard(ward, 5850, 3000);
  expect(ward.energy).toBe(32);
});
it('桃木劍格擋先減傷，再由護身符吸收剩餘傷害', () => {
  const ward = createWard();
  expect(damageWard(ward, guardedDamage(12), 200)).toEqual({ absorbed: 3, overflow: 0 });
  expect(ward.energy).toBe(29);
});