import { describe, expect, it } from 'vitest';
import {
  applyParryReflect,
  applyPuppetShot,
  applySpiderwebShot,
  createPuppetBoss,
  inPuppetChest,
  intactThreadCount,
  puppetAttackAt,
  puppetAttackTiming,
  puppetChestZones,
  puppetTuning,
  refreshPuppetThreads,
  spiderwebTuning,
} from './puppetRules';

describe('紙紮花娘出招節奏', () => {
  it('一階交替練習彈反和擊落，二階才放雙燈', () => {
    expect(Array.from({ length: 5 }, (_, i) => puppetAttackAt(1, i)))
      .toEqual(['cyan', 'stitch', 'violet', 'butterfly', 'cyan']);
    expect(Array.from({ length: 5 }, (_, i) => puppetAttackAt(2, i)))
      .toEqual(['duet', 'stitch', 'silkBind', 'butterfly', 'stitch']);
  });

  it('二階雙燈先送青燈，紫燈晚 480 ms 抵達', () => {
    const t = puppetAttackTiming;
    expect(t.duetVioletDelayMs + t.violetFlightMs - t.cyanFlightMs).toBe(480);
    expect(t.lanternWindupMs).toBeLessThan(t.lanternCastMs);
  });
});

describe('紙紮花娘（《紙偶夜行》）核心規則', () => {
  it('初始為一階滿血且帶有 4 條完整紅絲牽線', () => {
    const boss = createPuppetBoss();
    expect(boss.phase).toBe(1);
    expect(boss.hp).toBe(puppetTuning.maxBossHp);
    expect(intactThreadCount(boss)).toBe(4);
    expect(boss.tiltRad).toBe(0);
  });

  it('火符對牽線有 1.5 倍燃燒傷害，切斷全部 4 條牽線後會進入失衡破防', () => {
    const boss = createPuppetBoss();
    // 用火符連續射斷 4 條牽線（每發 9 * 1.5 = 14 傷，3 發必斷 36 HP）
    for (const t of boss.threads) {
      applyPuppetShot(boss, 'thread', 'fire', 1000, t.id);
      applyPuppetShot(boss, 'thread', 'fire', 1200, t.id);
      applyPuppetShot(boss, 'thread', 'fire', 1400, t.id);
    }
    expect(intactThreadCount(boss)).toBe(0);
    expect(boss.staggerUntil).toBe(1400 + puppetTuning.staggerMs);
  });

  it('破防期間用雷符打中胸口「紙心魂印」會觸發高額雙倍暴擊', () => {
    const boss = createPuppetBoss();
    boss.threads.forEach((t) => { t.hp = 0; });
    boss.staggerUntil = 10000;

    const hitCore = applyPuppetShot(boss, 'core', 'thunder', 5000);
    const hitBody = applyPuppetShot(boss, 'body', 'basic', 5100);
    expect(hitCore.damageDealt).toBeGreaterThan(hitBody.damageDealt * 2);
  });

  it('一階失衡破防結束後會自動重新結回 4 條牽線', () => {
    const boss = createPuppetBoss();
    boss.threads.forEach((t) => { t.hp = 0; });
    boss.staggerUntil = 5000;

    expect(refreshPuppetThreads(boss, 4999)).toBe(false);
    expect(refreshPuppetThreads(boss, 5000)).toBe(true);
    expect(intactThreadCount(boss)).toBe(4);
    expect(boss.tiltRad).toBe(0);
  });

  it('精準彈反青金靈燈會造成高額反傷並直接炸斷 1 條牽線', () => {
    const boss = createPuppetBoss();
    const res = applyParryReflect(boss, 2000);
    expect(res.damageDealt).toBe(puppetTuning.parryReflectDamage);
    expect(res.brokenThreadId).toBeDefined();
    expect(intactThreadCount(boss)).toBe(3);
    expect(boss.tiltRad).not.toBe(0);
  });

  it('一階血量降到半血門檻時會進入二階覺醒並掙脫所有牽線', () => {
    const boss = createPuppetBoss();
    boss.hp = puppetTuning.phase2Threshold + 10;
    const res = applyParryReflect(boss, 3000);
    expect(res.triggeredPhase2).toBe(true);
    expect(boss.phase).toBe(2);
    expect(boss.hp).toBe(puppetTuning.phase2Threshold);
    expect(intactThreadCount(boss)).toBe(0);
  });

  it('火符對紫黑金蜘蛛網核心有 1.5 倍破網加成，且 2 發可燒毀絲結', () => {
    const first = applySpiderwebShot(spiderwebTuning.coreMaxHp, 'fire');
    expect(first.damage).toBe(14);
    expect(first.broken).toBe(false);
    const second = applySpiderwebShot(first.nextHp, 'fire');
    expect(second.broken).toBe(true);
    expect(second.nextHp).toBe(0);
  });

  it('花娘二階胸部判定與視覺飽滿度大於一階，且節奏空檔已拉寬', () => {
    expect(puppetChestZones[2].fullness).toBeGreaterThan(puppetChestZones[1].fullness);
    expect(inPuppetChest(0.48, 0.36, 1)).toBe(true);
    expect(inPuppetChest(0.50, 0.32, 2)).toBe(true);
    expect(inPuppetChest(0.1, 0.9, 1)).toBe(false);
    expect(puppetAttackTiming.recoveryMs[1]).toBe(1450);
    expect(puppetAttackTiming.recoveryMs[2]).toBe(980);
  });
});
