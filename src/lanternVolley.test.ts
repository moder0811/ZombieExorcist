// EN-02 分裂燈與一紅一白的測試。
import { describe, expect, it } from 'vitest';
import { lanternRadiusAt } from './lanternFx';
import { moveTable } from './bossScript';
import { lanternTuning, rollVolley, shardLocal, shardPath, shardRadius, splitLantern } from './lanternVolley';

describe('一紅一白', () => {
  it('一階永遠單盞；二階骰到 < 35% 才出一紅一白', () => {
    expect(rollVolley(1, () => 0)).toBe('single');
    expect(rollVolley(2, () => 0.34)).toBe('pair');
    expect(rollVolley(2, () => 0.35)).toBe('single');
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
