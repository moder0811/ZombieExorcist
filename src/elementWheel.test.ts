import { describe, expect, it } from 'vitest';
import { pickSector, releaseAction, shouldOpen, wheelTuning } from './elementWheel';

describe('換符扇形選單', () => {
  it('往左、左上、上分別選到火、雷、風', () => {
    expect(pickSector(-60, 0)).toBe('fire');
    expect(pickSector(-42, -42)).toBe('thunder');
    expect(pickSector(0, -60)).toBe('wind');
  });

  it('稍微偏一點仍選到最近的格子', () => {
    expect(pickSector(-60, -15)).toBe('fire');
    expect(pickSector(-15, -60)).toBe('wind');
  });

  it('沒甩出 flickPx 還在中心區，不選', () => {
    expect(pickSector(-wheelTuning.flickPx + 1, 0)).toBeUndefined();
  });

  it('往右下角拉回去等於取消', () => {
    expect(pickSector(40, 40)).toBeUndefined();
    expect(pickSector(60, 0)).toBeUndefined();
  });

  it('按住滿 holdMs 或甩出 flickPx 才展開', () => {
    expect(shouldOpen(wheelTuning.holdMs - 1, 0, 0)).toBe(false);
    expect(shouldOpen(wheelTuning.holdMs, 0, 0)).toBe(true);
    expect(shouldOpen(50, -wheelTuning.flickPx, 0)).toBe(true);
  });

  it('沒展開就放開算輕點；展開後依方向選或取消', () => {
    expect(releaseAction(false, 0, 0)).toEqual({ kind: 'tap' });
    expect(releaseAction(true, -60, 0)).toEqual({ kind: 'pick', element: 'fire' });
    expect(releaseAction(true, 0, 0)).toEqual({ kind: 'cancel' });
    expect(releaseAction(true, 50, 50)).toEqual({ kind: 'cancel' });
  });
});
