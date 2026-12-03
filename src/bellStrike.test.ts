// 鈴擊時間軸測試：對應 docs/22 第二輪第 1 點的分段表。
import { describe, expect, it } from 'vitest';
import { moveTable } from './bossScript';
import {
  bellArtPoint, bellArtPoints, bellPosePoint, bellPosePoints, bellRecoverBlend, bellStrikeBlend, bellStrikeFrame, bellStrikeTiming,
} from './bellStrike';

describe('鈴擊分段', () => {
  it('一階：抬鈴 0–500、停住 500–1200、下扣 1200–1600', () => {
    const lead = moveTable.bell.lead[1];
    expect(lead).toBe(1600);
    expect(bellStrikeFrame(1, lead - 499)?.stage).toBe('raise');
    expect(bellStrikeFrame(1, lead - 500)?.stage).toBe('hold');
    expect(bellStrikeFrame(1, lead - 1199)?.stage).toBe('hold');
    expect(bellStrikeFrame(1, 400)?.stage).toBe('down');
  });

  it('二階：抬鈴 0–400、停住 400–800、下扣 800–1200', () => {
    const lead = moveTable.bell.lead[2];
    expect(lead).toBe(1200);
    expect(bellStrikeFrame(2, lead - 399)?.stage).toBe('raise');
    expect(bellStrikeFrame(2, lead - 400)?.stage).toBe('hold');
    expect(bellStrikeFrame(2, 401)?.stage).toBe('hold');
    expect(bellStrikeFrame(2, 400)?.stage).toBe('down');
  });

  it('下扣兩階都固定 400 ms，命中當下（剩 0）回傳 undefined', () => {
    expect(bellStrikeTiming.downMs).toBe(400);
    expect(bellStrikeFrame(1, 0)).toBeUndefined();
    expect(bellStrikeFrame(2, -10)).toBeUndefined();
  });
});

describe('縮圈與精準窗', () => {
  // [舊代碼備查 2026-12-03] 舊規則：停住時圈最大，只在下扣 400 ms 內縮小。
  // it('停住時圈最大；下扣中線性縮小，接近命中縮到 0', () => {
  //   expect(bellStrikeFrame(1, 800)?.ring).toBe(1);
  //   expect(bellStrikeFrame(1, 400)?.ring).toBe(1);
  //   expect(bellStrikeFrame(1, 200)?.ring).toBeCloseTo(0.5);
  //   expect(bellStrikeFrame(1, 1)?.ring).toBeCloseTo(0.0025);
  // });
  // 改規則原因：製作者實玩「她放下來的時候我就反映來不急了」。停住段圈不動，玩家只能等看到下扣才反應；
  // 改成從停住一開始就縮，一階可讀倒數 0.4 → 1.1 秒、二階 0.4 → 0.8 秒。製作者 2026-12-03 同意修改本測試。
  it('一階：抬鈴時圈最大；從停住開始（剩 1,100 ms）線性縮到命中', () => {
    expect(bellStrikeFrame(1, 1200)?.ring).toBe(1);
    expect(bellStrikeFrame(1, 1100)?.ring).toBeCloseTo(1);
    expect(bellStrikeFrame(1, 800)?.ring).toBeCloseTo(800 / 1100);
    expect(bellStrikeFrame(1, 400)?.ring).toBeCloseTo(400 / 1100);
    expect(bellStrikeFrame(1, 200)?.ring).toBeCloseTo(200 / 1100);
    expect(bellStrikeFrame(1, 1)?.ring).toBeCloseTo(0, 2);
  });

  it('二階：從停住開始（剩 800 ms）線性縮到命中', () => {
    expect(bellStrikeFrame(2, 900)?.ring).toBe(1);
    expect(bellStrikeFrame(2, 800)?.ring).toBeCloseTo(1);
    expect(bellStrikeFrame(2, 400)?.ring).toBeCloseTo(0.5);
    expect(bellStrikeFrame(2, 100)?.ring).toBeCloseTo(0.125);
  });

  // [舊代碼備查 2026-12-04] it('命中前 165 ms 內才標為精準窗', () => {
  //   expect(bellStrikeFrame(1, 166)?.perfect).toBe(false);
  //   expect(bellStrikeFrame(1, 165)?.perfect).toBe(true);
  // 2026-12-04 規則變更（製作者同意修改本測試）：精準格擋窗 165 → 250 ms，套用所有招式。原因：製作者希望看到青綠圈再按有餘裕（人眼反應約 0.25 秒）。
  it('命中前 250 ms 內才標為精準窗', () => {
    expect(bellStrikeFrame(1, 251)?.perfect).toBe(false);
    expect(bellStrikeFrame(1, 250)?.perfect).toBe(true);
    expect(bellStrikeFrame(2, 100)?.perfect).toBe(true);
  });
});

describe('鈴的位置內插', () => {
  it('開始在站姿、抬鈴完停在抬鈴點、命中前到下扣終點', () => {
    const start = bellArtPoint(bellStrikeFrame(1, 1600)!);
    expect(start).toEqual(bellArtPoints.rest);
    const held = bellArtPoint(bellStrikeFrame(1, 800)!);
    expect(held.x).toBeCloseTo(bellArtPoints.raised.x);
    expect(held.y).toBeCloseTo(bellArtPoints.raised.y);
    const end = bellArtPoint(bellStrikeFrame(1, 0.001)!);
    expect(end.x).toBeCloseTo(bellArtPoints.down.x, 0);
    expect(end.y).toBeCloseTo(bellArtPoints.down.y, 0);
  });

  it('下扣先慢後快：時間過一半時，位置只走了四分之一', () => {
    const f = bellStrikeFrame(1, 200)!;
    expect(f.down).toBeCloseTo(0.25);
  });
});

// 2026-12-03 新增：第二批五張姿勢圖的分段關鍵影格。

describe('分段關鍵影格（抬鈴 → 中段 → 終點 → 收鈴）', () => {
  const at = (phase: 1 | 2, remaining: number) => bellStrikeBlend(bellStrikeFrame(phase, remaining)!, remaining);

  it('抬鈴段由站姿淡入抬鈴，停住段維持抬鈴', () => {
    expect(at(1, 1600)).toEqual({ from: 'rest', to: 'raised', t: 0 });
    expect(at(1, 800)).toEqual({ from: 'raised', to: 'raised', t: 1 });
  });

  it('下扣前 55%（220 ms）走到中段圖，後 180 ms 砸到終點', () => {
    expect(at(1, 400)).toEqual({ from: 'raised', to: 'mid', t: 0 });
    expect(at(1, 290).to).toBe('mid');
    expect(at(1, 290).t).toBeCloseTo(0.5);
    expect(at(2, 180)).toEqual({ from: 'mid', to: 'down', t: 0 });
    expect(at(2, 1).t).toBeCloseTo(1, 1);
  });

  it('蓋頭版命中後：終點 → 收鈴（120 ms）→ 站姿（到 300 ms 結束）', () => {
    expect(bellRecoverBlend(0, 'veiled')).toEqual({ from: 'down', to: 'recover', t: 0 });
    expect(bellRecoverBlend(120, 'veiled')).toEqual({ from: 'recover', to: 'rest', t: 0 });
    expect(bellRecoverBlend(210, 'veiled')?.t).toBeCloseTo(0.5);
    expect(bellRecoverBlend(300, 'veiled')).toBeUndefined();
  });

  it('揭面版沒有收鈴圖：終點直接淡回站姿', () => {
    expect(bellRecoverBlend(150, 'unveiled')).toEqual({ from: 'down', to: 'rest', t: 0.5 });
  });

  it('縮圈圓心用各自造型的座標：揭面版中段比蓋頭版低', () => {
    const mid = { from: 'mid', to: 'mid', t: 1 } as const;
    expect(bellPosePoint('veiled', mid)).toEqual(bellPosePoints.veiled.mid);
    expect(bellPosePoint('unveiled', mid)).toEqual(bellPosePoints.unveiled.mid);
    expect(bellPosePoints.unveiled.mid!.y).toBeGreaterThan(bellPosePoints.veiled.mid!.y);
    expect(bellPosePoint('veiled', { from: 'raised', to: 'mid', t: 0.5 })).toEqual({ x: 136.5, y: 382.5 });
  });
});
