import { describe, expect, it } from 'vitest';
import {
  applyParryReflect,
  applyPuppetDamage,
  applyPuppetShot,
  applySpiderwebShot,
  createPuppetBoss,
  inPuppetChest,
  intactThreadCount,
  puppetAttackAt,
  puppetAttackTiming,
  puppetLanternTrajectory,
  puppetLanternGesture,
  puppetSweepPose,
  puppetSweepTiming,
  puppetChestZones,
  puppetTuning,
  refreshPuppetThreads,
  spiderwebTuning,
  stitchStage,
  stitchWristOffset,
  stitchReleaseAt,
  workshopParade,
  workshopParadePoint,
} from './puppetRules';

describe('紙紮花娘出招節奏', () => {
  it('合絲網只允許在亮核後、撞擊前反制', () => {
    expect([0, 449, 450, 1799, 1800, 2000].map((elapsed) => stitchStage(elapsed)))
      .toEqual(['lead', 'lead', 'counter', 'counter', 'impact', 'impact']);
  });

  it('keeps the second web vulnerable for 450 ms after the first impact', () => {
    expect(stitchStage(1800, true)).toBe('impact');
    expect(stitchStage(1800, false)).toBe('counter');
    expect(stitchStage(2249, false)).toBe('counter');
    expect(stitchStage(2250, false)).toBe('impact');
  });

  it('先抬發力側，斷線時保留接觸姿勢再卸力', () => {
    expect(stitchWristOffset(100, true).y).toBeLessThan(0);
    expect(stitchWristOffset(100, false)).toEqual({ x: 0, y: 0 });
    const brokenAt = 620;
    expect(stitchWristOffset(brokenAt, true, brokenAt)).toEqual(stitchWristOffset(brokenAt, true));
    expect(stitchWristOffset(brokenAt + 230, true, brokenAt).y).toBeCloseTo(0);
    expect(stitchWristOffset(brokenAt + 230, false).x).toBeGreaterThan(0);
    expect(stitchWristOffset(2060, false).x).toBeGreaterThan(0);
    expect(stitchWristOffset(2510, false)).toEqual({ x: 0, y: -0 });
  });

  it('一階先教彈反與肩線，二階才考雙網、補給與絲繭', () => {
    expect(Array.from({ length: 5 }, (_, i) => puppetAttackAt(1, i)))
      .toEqual(['cyan', 'sweep', 'violet', 'heldCyan', 'sweep']);
    expect(Array.from({ length: 5 }, (_, i) => puppetAttackAt(2, i)))
      .toEqual(['stitch', 'butterfly', 'lanternCross', 'silkBind', 'heldCyan']);
  });

  it('提腕放燈先於收手，飛行給玩家清楚的格擋窗口', () => {
    const t = puppetAttackTiming;
    expect(t.cyanFlightMs).toBe(1200);
    expect(t.heldLanternWindupMs).toBeGreaterThan(t.lanternWindupMs);
    expect(t.crossCyanDelayMs + t.cyanFlightMs - t.violetFlightMs).toBe(400);
    expect(puppetLanternTrajectory(1, true, 1).radius)
      .toBeGreaterThan(puppetLanternTrajectory(0.75, true, 1).radius * 2);
  });

  it('兩種前搖都在離手前才甩腕，並在 320 ms 後回到站姿', () => {
    for (const windup of [puppetAttackTiming.lanternWindupMs, puppetAttackTiming.heldLanternWindupMs]) {
      expect(puppetLanternGesture(300, windup)).toEqual({ lift: 1, release: 0 });
      expect(puppetLanternGesture(windup - 60, windup).release).toBeGreaterThan(0);
      expect(puppetLanternGesture(windup, windup)).toEqual({ lift: 0, release: 1 });
      expect(puppetLanternGesture(windup + 320, windup)).toEqual({ lift: 0, release: 0 });
    }
  });

  it('兩張網依手勢分開擲出，紙獅在兩側面具之後抵達', () => {
    expect(stitchReleaseAt(false) - stitchReleaseAt(true)).toBe(145);
    expect(workshopParadePoint(2, workshopParade.units[2].start - 1)).toBeUndefined();
    expect(workshopParadePoint(0, 2849)?.arrived).toBe(false);
    expect(workshopParadePoint(0, 2850)?.arrived).toBe(true);
    expect(workshopParadePoint(1, 2850)?.arrived).toBe(false);
    expect(workshopParadePoint(2, 3830)?.arrived).toBe(false);
    expect(workshopParadePoint(2, 5030)?.arrived).toBe(true);
  });

  it('肩線先拉肩再掃出，從實際斷線幀接卸力', () => {
    expect(puppetSweepPose(480)).toEqual({ pull: 1, slash: 0, drop: 0 });
    expect(puppetSweepPose(690)).toEqual({ pull: 0, slash: 1, drop: 0 });
    expect(puppetSweepPose(480, 480)).toEqual(puppetSweepPose(480));
    expect(puppetSweepPose(610, 480).drop).toBeGreaterThan(0.85);
    expect(puppetSweepPose(480 + puppetSweepTiming.recoilMs, 480)).toEqual({ pull: 0, slash: 0, drop: 0 });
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
    // 每發火符 14 傷，兩發足以斷線。
    for (const t of boss.threads) {
      applyPuppetShot(boss, 'thread', 'fire', 1000, t.id);
      applyPuppetShot(boss, 'thread', 'fire', 1200, t.id);
    }
    expect(intactThreadCount(boss)).toBe(0);
    expect(boss.staggerUntil).toBe(1200 + puppetTuning.staggerMs);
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
    expect(res.brokenThreadId).toBe('leftWrist');
    expect(intactThreadCount(boss)).toBe(3);
    expect(boss.tiltRad).not.toBe(0);
  });

  it('大陣傷害鎖在半血並只切換一次階段', () => {
    const boss = createPuppetBoss();
    boss.hp = puppetTuning.phase2Threshold + 5;
    expect(applyPuppetDamage(boss, 500, 400)).toEqual({ applied: 5, triggeredPhase2: true });
    expect(boss.phase).toBe(2);
    expect(intactThreadCount(boss)).toBe(0);
    expect(applyPuppetDamage(boss, 9, 500)).toEqual({ applied: 9, triggeredPhase2: false });
    expect(boss.awakenedAt).toBe(400);
  });

  it('風符可打斷同側肩線，並回報擴散實際斷掉的部位', () => {
    const boss = createPuppetBoss();
    boss.threads[0].hp = 5;
    const out = applyPuppetShot(boss, 'thread', 'wind', 100, 'leftWrist');
    expect(out.brokenThreadIds).toEqual(['leftShoulder']);
    expect(boss.threads[1].hp).toBe(puppetTuning.threadMaxHp);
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
    expect(inPuppetChest(0.49, 0.253, 1)).toBe(true);
    expect(inPuppetChest(0.55, 0.269, 2)).toBe(true);
    expect(inPuppetChest(0.1, 0.9, 1)).toBe(false);
    expect(puppetAttackTiming.recoveryMs[1]).toBe(1450);
    expect(puppetAttackTiming.recoveryMs[2]).toBe(980);
  });
});
