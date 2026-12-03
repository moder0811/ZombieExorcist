import { describe, expect, it } from 'vitest';
import {
  beginNextMove, cancelMove, createScript, dueMove, finishMove, moveTable, scriptTiming, sequences, startTurn,
  type BossScript, type Phase,
} from './bossScript';

/** 模擬沒有任何打斷的情況下，連續出 n 招並回傳招式順序。 */
function runMoves(script: BossScript, phase: Phase, count: number, start: number) {
  const played: string[] = [];
  let now = start;
  while (played.length < count) {
    const move = beginNextMove(script, phase, now, false);
    if (move) {
      played.push(move);
      now = script.moveAt;
      expect(dueMove(script, now - 1)).toBeUndefined();
      expect(dueMove(script, now)).toBe(move);
      finishMove(script, phase, now);
    } else {
      now = script.nextMove;
    }
  }
  return { played, now };
}

describe('鬼新娘出招排程', () => {
  it('開戰後 1350ms 才出第一招，前搖依出招表', () => {
    const script = createScript();
    expect(beginNextMove(script, 1, 1349, false)).toBeUndefined();
    expect(beginNextMove(script, 1, 1350, false)).toBe('lantern');
    expect(script.moveAt).toBe(1350 + moveTable.lantern.lead[1]);
  });

  it('一階固定循環，招式間隔 1820ms', () => {
    const script = createScript();
    const { played } = runMoves(script, 1, 7, 0);
    expect(played).toEqual([...sequences[1], 'lantern', 'charge']);
    expect(script.nextMove - script.moveAt).toBe(scriptTiming.recoveryMs[1]);
  });

  it('二階沿用累加的 pattern，間隔縮短為 1180ms，鈴擊前搖縮短', () => {
    const script = createScript();
    runMoves(script, 1, 5, 0);
    const { played } = runMoves(script, 2, 4, script.nextMove);
    expect(played).toEqual(['lantern', 'charge', 'bell', 'ribbon']);
    expect(moveTable.bell.lead[2]).toBeLessThan(moveTable.bell.lead[1]);
    expect(script.nextMove - script.moveAt).toBe(scriptTiming.recoveryMs[2]);
  });

  it('紅魂燈還在飛時不出下一招', () => {
    const script = createScript();
    expect(beginNextMove(script, 1, 5000, true)).toBeUndefined();
    expect(script.move).toBe('idle');
  });

  it('打斷後提前回到空檔，等待指定的恢復時間', () => {
    const script = createScript();
    beginNextMove(script, 1, 1350, false);
    cancelMove(script, 1500, scriptTiming.interruptRecoveryMs);
    expect(script.move).toBe('idle');
    expect(dueMove(script, 99999)).toBeUndefined();
    expect(beginNextMove(script, 1, 1500 + scriptTiming.interruptRecoveryMs - 1, false)).toBeUndefined();
    expect(beginNextMove(script, 1, 1500 + scriptTiming.interruptRecoveryMs, false)).toBe('charge');
  });

  it('轉階段停拍結束時回報 turn，期間不出招', () => {
    const script = createScript();
    startTurn(script, 4000);
    expect(beginNextMove(script, 2, 9999, false)).toBeUndefined();
    expect(dueMove(script, 4000 + scriptTiming.turnMs - 1)).toBeUndefined();
    expect(dueMove(script, 4000 + scriptTiming.turnMs)).toBe('turn');
  });
});
