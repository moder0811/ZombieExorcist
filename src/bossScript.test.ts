import { describe, expect, it } from 'vitest';
import {
  beginNextMove, cancelMove, createScript, dueMove, finishMove, moveTable, ribbonCounterGameMs, ribbonStage,
  ribbonTiming, scriptTiming, sequences, shouldQueueCurse, startTurn,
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

describe('紅袖逼近的分段', () => {
  const total = ribbonTiming.windupMs + ribbonTiming.approachMs + ribbonCounterGameMs;

  it('前搖等於三段加總，傷害為重傷 40', () => {
    expect(moveTable.ribbon.lead[1]).toBe(total);
    expect(moveTable.ribbon.lead[2]).toBe(total);
    expect(moveTable.ribbon.damage).toBe(40);
    expect(moveTable.ribbon.damage).toBeGreaterThan(moveTable.charge.damage);
  });

  it('依剩餘時間依序是起手、逼近、子彈時間', () => {
    expect(ribbonStage(total)?.stage).toBe('windup');
    expect(ribbonStage(ribbonCounterGameMs + ribbonTiming.approachMs + 1)?.stage).toBe('windup');
    expect(ribbonStage(ribbonCounterGameMs + ribbonTiming.approachMs)?.stage).toBe('approach');
    expect(ribbonStage(ribbonCounterGameMs + 1)?.stage).toBe('approach');
    expect(ribbonStage(ribbonCounterGameMs)?.stage).toBe('counter');
    expect(ribbonStage(0)).toBeUndefined();
  });

  it('子彈時間開始時，倒數剩下的實際時間等於設定的 2 秒', () => {
    expect(ribbonStage(ribbonCounterGameMs)?.realLeftMs).toBe(ribbonTiming.counterRealMs);
    expect(ribbonStage(ribbonCounterGameMs / 2)?.realLeftMs).toBe(ribbonTiming.counterRealMs / 2);
  });

  it('逼近進度從 0 走到 1', () => {
    expect(ribbonStage(ribbonCounterGameMs + ribbonTiming.approachMs)?.progress).toBeCloseTo(0);
    expect(ribbonStage(ribbonCounterGameMs + 1)?.progress).toBeCloseTo(1, 2);
  });
});

// 2026-12-04 新增：EN-01 百鬼迎親插隊。
import { interjectMove } from './bossScript';
describe('插隊出招（百鬼迎親）', () => {
  it('空檔時立刻開始、不推進固定循環；出招中不能插隊', () => {
    const script = createScript();
    expect(interjectMove(script, 'rage', 1, 100)).toBe(true);
    expect(script.move).toBe('rage');
    expect(script.moveAt).toBe(100 + moveTable.rage.lead[1]);
    expect(script.pattern).toBe(0);
    expect(interjectMove(script, 'rage', 1, 200)).toBe(false);
  });

  it('百鬼迎親不在固定循環裡', () => {
    expect(sequences[1].includes('rage')).toBe(false);
    expect(sequences[2].includes('rage')).toBe(false);
  });
});

describe('終極詛咒觸發門檻', () => {
  it('二階、血量 30% 以下、這場還沒放過才排入', () => {
    expect(shouldQueueCurse(2, 720, 2400, false)).toBe(true);
    expect(shouldQueueCurse(2, 721, 2400, false)).toBe(false);
    expect(shouldQueueCurse(1, 500, 2400, false)).toBe(false);
    expect(shouldQueueCurse(2, 500, 2400, true)).toBe(false);
    expect(shouldQueueCurse(2, 0, 2400, false)).toBe(false);
  });
});
