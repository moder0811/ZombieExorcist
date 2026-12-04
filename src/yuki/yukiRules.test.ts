import { describe, expect, it } from 'vitest';
import {
  applyIceParryReflect,
  applyYukiShot,
  createYukiBoss,
  inYukiChest,
  yukiAttackAt,
  yukiAttackTiming,
  yukiTuning,
} from './yukiRules';

describe('寒夜雪女第三關戰鬥規則', () => {
  it('一二階出招循環與間隔符合 S03_02 規格', () => {
    expect(yukiAttackAt(1, 0)).toBe('iceLantern');
    expect(yukiAttackAt(2, 0)).toBe('duetLantern');
    expect(yukiAttackTiming.recoveryMs[1]).toBe(1500);
    expect(yukiAttackTiming.recoveryMs[2]).toBe(1020);
  });

  it('雪女懼火，火符對本體與魂印傷害皆高於基礎鎮魂符', () => {
    const boss1 = createYukiBoss();
    const boss2 = createYukiBoss();
    const fireHit = applyYukiShot(boss1, false, 'fire', 1000);
    const basicHit = applyYukiShot(boss2, false, 'basic', 1000);
    expect(fireHit.damageDealt).toBeGreaterThan(basicHit.damageDealt);
  });

  it('一階鎖血於半血門檻並觸發二階覺醒，彈反冰燈造成高額反傷', () => {
    const boss = createYukiBoss();
    boss.hp = yukiTuning.phase2Threshold + 20;
    const res = applyIceParryReflect(boss, 2000);
    expect(res.damageDealt).toBe(20);
    expect(res.triggeredPhase2).toBe(true);
    expect(boss.phase).toBe(2);
    expect(boss.hp).toBe(yukiTuning.phase2Threshold);
  });

  it('胸部惹怒判定區正確區分胸口與邊角', () => {
    expect(inYukiChest(0.54, 0.27, 1)).toBe(true);
    expect(inYukiChest(0.49, 0.26, 2)).toBe(true);
    expect(inYukiChest(0.1, 0.9, 1)).toBe(false);
  });
});
