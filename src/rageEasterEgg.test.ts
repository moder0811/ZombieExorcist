// EN-01 惹怒計數、彈簧晃動與百鬼迎親時間軸的測試（docs/討論紀錄/20261204_0030_EN-01_胸部惹怒與百鬼迎親.md 第三節）。
import { describe, expect, it } from 'vitest';
import {
  brideParadeLayout, chestZones, createJiggle, createRageMeter, inChest, paradeCounterGameMs, paradeCrash, paradeCrashFrame, paradeHitRadius, paradeLayout, paradeLead,
  paradeArrivalMs, paradeFlight, paradeNearZ, paradeSchedule, paradeStage, paradeTargetAt, paradeTiming, rageTuning,
} from './rageEasterEgg';

it('brings all four wedding parade targets into the central interception area', () => {
  brideParadeLayout.forEach((_, index) => {
    const target = paradeTargetAt(index, 'counter', 1, 0, brideParadeLayout);
    expect(target.x).toBeGreaterThan(490);
    expect(target.x).toBeLessThan(790);
    expect(target.y).toBeGreaterThan(300);
    expect(target.y).toBeLessThan(420);
  });
});

/** 每 185 ms 打一下（火符射速），回傳每下的結果。 */
const spam = (meter: ReturnType<typeof createRageMeter>, n: number, phase = 1, start = 0, coreExposed = false) =>
  Array.from({ length: n }, (_, i) => meter.hit(start + i * 185, phase, coreExposed));

describe('惹怒計數', () => {
  it('到第 5 下為止不擲骰，即使骰子每次都中', () => {
    const r = spam(createRageMeter(() => 0), rageTuning.threshold);
    expect(r.every((x) => x === 'counted')).toBe(true);
  });

  it('第 6 下起每下 45%，擲到門檻值本身不觸發', () => {
    const rolls = [0.9, 0.45, 0.44];
    const meter = createRageMeter(() => rolls.shift() ?? 0.9);
    const r = spam(meter, 8);
    expect(r.slice(5)).toEqual(['counted', 'counted', 'trigger']);
  });

  it('慢慢打（每秒一下）無法在 3.8 秒內累積到門檻', () => {
    const meter = createRageMeter(() => 0);
    const r = Array.from({ length: 40 }, (_, i) => meter.hit(i * 1000, 1, false));
    expect(r.includes('trigger')).toBe(false);
    expect(meter.count(39000)).toBeLessThan(rageTuning.threshold);
  });

  it('魂印露出時不計數', () => {
    const meter = createRageMeter(() => 0);
    expect(spam(meter, 20, 1, 0, true).every((x) => x === 'paused')).toBe(true);
    expect(meter.count(20 * 185)).toBe(0);
  });

  it('同一階段只觸發一次；換階段可以再觸發', () => {
    const meter = createRageMeter(() => 0);
    const first = spam(meter, 6, 1);
    expect(first[5]).toBe('trigger');
    expect(spam(meter, 20, 1, 10000).every((x) => x === 'spent')).toBe(true);
    expect(spam(meter, 6, 2, 20000)[5]).toBe('trigger');
  });

  it('前一階段未觸發的命中數不帶入下一階段', () => {
    const meter = createRageMeter(() => 0);
    spam(meter, 5);
    expect(meter.hit(1000, 2, false)).toBe('counted');
    expect(meter.count(1000)).toBe(1);
  });

  it('持續命中時平均約 1.2 秒觸發（固定種子 2,000 次）', () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let total = 0;
    for (let k = 0; k < 2000; k++) {
      const meter = createRageMeter(rand);
      let i = 0;
      while (meter.hit(i * 185, 1, false) !== 'trigger') i++;
      total += i * 185;
    }
    const avg = total / 2000;
    expect(avg).toBeGreaterThan(1050);
    expect(avg).toBeLessThan(1250);
  });
});

describe('胸部判定區', () => {
  it('兩側中心都在判定區內，魂印位置也在（所以需要「魂印露出不計數」）', () => {
    for (const v of ['veiled', 'unveiled'] as const) {
      for (const s of chestZones[v].sides) expect(inChest(v, s)).toBe(true);
    }
    expect(inChest('veiled', { x: 279, y: 199 })).toBe(true);
    expect(inChest('veiled', { x: 283, y: 300 })).toBe(false);
  });
});

describe('彈簧晃動', () => {
  it('打一下會擺動、最後停回原位，位移不超過上限', () => {
    const j = createJiggle();
    j.impulse(0, 400);
    let max = 0;
    let crossings = 0;
    let prev = 0;
    for (let i = 0; i < 180; i++) {
      const p = j.step(1000 / 60);
      max = Math.max(max, Math.abs(p.y));
      if (prev > 0 && p.y < 0) crossings++;
      prev = p.y;
    }
    expect(max).toBeLessThanOrEqual(14);
    expect(crossings).toBeGreaterThanOrEqual(2);
    expect(j.active()).toBe(false);
  });
});

describe('百鬼迎親時間軸', () => {
  it('總前搖 = 怒喝 + 召喚 + 子彈時間（遊戲毫秒）', () => {
    expect(paradeLead).toBe(paradeTiming.roarMs + paradeTiming.summonMs + paradeTiming.counterRealMs * paradeTiming.slowFactor);
  });

  it('分段：實際 5.8 秒的子彈時間換算正確', () => {
    expect(paradeCounterGameMs).toBe(1450);
    expect(paradeStage(paradeLead)?.stage).toBe('roar');
    expect(paradeStage(paradeCounterGameMs + 1)?.stage).toBe('summon');
    const c = paradeStage(paradeCounterGameMs / 2)!;
    expect(c.stage).toBe('counter');
    expect(c.realLeftMs).toBeCloseTo(paradeTiming.counterRealMs / 2);
    expect(paradeStage(0)).toBeUndefined();
  });

  it('子彈時間結束時四個目標都抵達終點並放大', () => {
    expect(paradeLayout).toHaveLength(4);
    paradeLayout.forEach((t, i) => {
      const p = paradeTargetAt(i, 'counter', 1, 0);
      expect(p.size).toBeGreaterThan(140);
      expect(Math.abs(p.x - t.to.x)).toBeLessThan(15);
    });
  });
});

// 2026-12-04 新增：製作者反映目標「沒到最接近玩家就消失」，補上撞向鏡頭的演出與光圈半徑。
describe('百鬼迎親：貼臉與撞鏡頭', () => {
  it('子彈時間結束時目標約 230 px，比初版 150 px 更貼臉', () => {
    const p = paradeTargetAt(0, 'counter', 1, 0);
    expect(p.size).toBeCloseTo(46 / paradeNearZ);
    expect(p.size).toBeGreaterThan(220);
  });

  it('撞鏡頭：越後面放大越快，撞到（75%）前不透明、結束時完全淡出', () => {
    const a = paradeCrashFrame(0.25).scale - paradeCrashFrame(0).scale;
    const b = paradeCrashFrame(0.75).scale - paradeCrashFrame(0.5).scale;
    expect(b).toBeGreaterThan(a);
    expect(paradeCrashFrame(0.74).alpha).toBe(1);
    expect(paradeCrashFrame(1).alpha).toBe(0);
    expect(paradeCrashFrame(1).scale).toBeGreaterThan(4);
  });

  it('光圈半徑＝命中半徑：觸控比滑鼠大，最小 26 px', () => {
    expect(paradeHitRadius(100, false)).toBeCloseTo(46);
    expect(paradeHitRadius(100, true)).toBe(60);
    expect(paradeHitRadius(20, false)).toBe(32);
  });
});

// 2026-12-04 新增：製作者反映「打倒兩個，剩下的三個都一口氣飛過了」，改成逐一來襲。
describe('百鬼迎親：逐一來襲', () => {
  it('抵達時間相隔 1200 ms，最後一次撞擊在子彈時間內播完', () => {
    const arrivals = paradeLayout.map((_, i) => paradeArrivalMs(i));
    expect(arrivals).toEqual([1750, 2950, 4150, 5350]);
    for (let i = 1; i < arrivals.length; i++) expect(arrivals[i] - arrivals[i - 1]).toBe(paradeSchedule.gapMs);
    expect(arrivals[arrivals.length - 1] + paradeCrash.durationMs).toBeLessThan(paradeTiming.counterRealMs);
  });

  it('任何時刻最多只有一個目標進入最後 1200 ms 的衝刺', () => {
    for (let ms = 0; ms <= paradeTiming.counterRealMs; ms += 10) {
      const rushing = paradeLayout.filter((_, i) => {
        const left = paradeArrivalMs(i) - ms;
        return left > 0 && left <= paradeSchedule.gapMs;
      });
      expect(rushing.length, `第 ${ms} ms`).toBeLessThanOrEqual(1);
    }
  });

  it('同樣 200 ms，目標快抵達時移動得更少', () => {
    const at = (ms: number) => paradeFlight(0, ms / paradeTiming.counterRealMs).t;
    expect(at(1750) - at(1550)).toBeLessThan((at(400) - at(200)) / 3);
  });

  it('還沒輪到的目標在邊緣待命：大小維持 46 px、光圈滿格', () => {
    const p = paradeTargetAt(3, 'counter', 0.2, 0);
    expect(p.size).toBeCloseTo(46);
    expect(paradeFlight(3, 0.2)).toMatchObject({ t: 0, life: 1, arrived: false });
    expect(paradeFlight(0, paradeSchedule.firstArriveMs / paradeTiming.counterRealMs).arrived).toBe(true);
  });
});
