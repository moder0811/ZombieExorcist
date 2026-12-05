// EN-02 分裂燈與一紅一白的測試。
import { describe, expect, it } from 'vitest';
import { lanternPath, lanternRadiusAt } from './lanternFx';
import { moveTable } from './bossScript';
import { createLanternVolley, lanternAimRadii, lanternTuning, shardLocal, shardPath, shardRadius, splitLantern, volleyTimeScale } from './lanternVolley';

describe('一紅一白', () => {
  it('一階單盞；二階固定雙燈同時出發、白燈晚 320 ms 抵達', () => {
    expect(createLanternVolley(640, 160, 1, 1000, 1280).white).toBeUndefined();
    const { red, white } = createLanternVolley(640, 160, 2, 1000, 1280);
    expect(red.duration).toBe(1650);
    expect(white?.born).toBe(red.born);
    expect(white?.duration).toBe(1970);
  });

  it('雙燈會交換左右位置，交會時仍留有至少 80 px 的辨認空間', () => {
    for (const x of [550, 640, 750]) {
      const { red, white } = createLanternVolley(x, 160, 2, 0, 1280);
      let crossed = false;
      for (let ms = 0; ms <= red.duration; ms += 5) {
        const r = lanternPath(red, ms / red.duration, 1280, 720);
        const w = lanternPath(white!, ms / white!.duration, 1280, 720);
        crossed ||= r.x > w.x;
        expect(Math.hypot(r.x - w.x, r.y - w.y)).toBeGreaterThan(80);
      }
      expect(crossed).toBe(true);
    }
  });

  it('一階照原速，二階雙燈在近身區減速並使用較大的描邊判定', () => {
    const single = createLanternVolley(640, 160, 1, 0, 1280).red;
    const { red, white } = createLanternVolley(640, 160, 2, 0, 1280);
    expect(volleyTimeScale(1300, single)).toBe(1);
    expect(volleyTimeScale(900, red, white)).toBe(1);
    expect(volleyTimeScale(1000, red, white)).toBeLessThan(1);
    expect(volleyTimeScale(1450, red, white)).toBeLessThan(volleyTimeScale(1000, red, white));
    expect(volleyTimeScale(1969, undefined, white)).toBeCloseTo(0.34);
    expect(volleyTimeScale(1970, undefined, white)).toBe(1);
    expect(lanternAimRadii(red, red.duration * 0.75).x)
      .toBeGreaterThan(lanternAimRadii(single, single.duration * 0.75).x + 15);
  });
});

describe('分裂小燈', () => {
  const shards = splitLantern({ x: 500, y: 300 }, 0.4, 1, 1000, 1280);

  // [舊代碼備查 2026-12-04] it('…第二盞晚 120 ms') … expect(shards[1].orb.duration).toBe(1020);
  // 規則變更（製作者 2026-12-04 選 0.4 秒並同意修改本測試）：兩盞幾乎同時撲來打不完，間隔 120 → 400 ms。
  it('裂成左右兩盞，重新計時 0.9 秒，第二盞晚 400 ms', () => {
    expect(shards.map((s) => s.side)).toEqual([-1, 1]);
    expect(shards[0].orb.duration).toBe(900);
    expect(shards[1].orb.duration).toBe(1300);
  });

  it('兩盞傷害加起來等於一盞大燈', () => {
    expect(lanternTuning.shardDamage * 2).toBe(moveTable.lantern.damage);
  });

  it('二階小紅燈從分裂點出發，分往白燈路線左側的上下落點', () => {
    const [upper, lower] = splitLantern({ x: 700, y: 400 }, 0.8, 2, 1000, 1280);
    expect(shardPath(upper, 0, 720)).toEqual({ x: 700, y: 400 });
    expect(shardPath(lower, 0, 720)).toEqual({ x: 700, y: 400 });
    expect(shardPath(upper, 0.5, 720).x).toBeLessThan(590);
    expect(shardPath(lower, 0.5, 720).x).toBeLessThan(590);
    expect(shardPath(lower, 0.5, 720).y - shardPath(upper, 0.5, 720).y).toBeGreaterThan(150);
  });

  it('剛裂開時大小接著大燈（× 0.6），不會突然縮成最小', () => {
    expect(shardRadius(shards[0], 1000)).toBeCloseTo(lanternRadiusAt(0.4) * 0.6);
    expect(shardRadius(shards[0], 1900)).toBeCloseTo(lanternRadiusAt(1) * 0.6);
  });

  it('從命中點出發、中途往外散、最後落在各自的落點', () => {
    const [left, right] = shards;
    expect(shardPath(left, 0, 720)).toEqual({ x: 500, y: 300 });
    expect(shardPath(left, 0.5, 720).x).toBeLessThan(shardPath(right, 0.5, 720).x - 150);
    const end = shardPath(right, 1, 720);
    expect(end.x).toBeCloseTo(640 + 90);
    expect(end.y).toBeCloseTo(720 * 0.66);
    expect(shardLocal(left, 5000)).toBe(1);
  });
});
