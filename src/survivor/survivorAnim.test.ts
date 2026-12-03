// 像素動畫選格測試。
import { describe, expect, it } from 'vitest';
import { facingOf, jiangshiFrame, landHoldMs, runFrameMs, taoistFrame } from './survivorAnim';
import { createZombie, survivorTuning } from './survivorRules';

describe('道士跑步', () => {
  it('朝向依主要方向決定；停下時保留上一個朝向', () => {
    expect(facingOf({ x: 0.9, y: 0.3 }, 'down')).toBe('right');
    expect(facingOf({ x: -0.2, y: -0.9 }, 'down')).toBe('up');
    expect(facingOf({ x: 0, y: 0 }, 'left')).toBe('left');
  });

  it('三列格序：朝下 0–3、朝右 4–7、朝上 8–11，朝左鏡射朝右', () => {
    expect(taoistFrame('down', true, 0).frame).toBe(0);
    expect(taoistFrame('down', true, runFrameMs * 3).frame).toBe(3);
    expect(taoistFrame('right', true, runFrameMs * 5).frame).toBe(5);
    expect(taoistFrame('left', true, 0)).toEqual({ sheet: 'run', frame: 4, flipX: true });
    expect(taoistFrame('up', true, runFrameMs * 2).frame).toBe(10);
  });

  it('停下時朝下用站姿，其他方向暫用該列第 1 格', () => {
    expect(taoistFrame('down', false, 999).sheet).toBe('idle');
    expect(taoistFrame('up', false, 999)).toEqual({ sheet: 'run', frame: 8, flipX: false });
  });
});

describe('跳屍跳躍', () => {
  it('屈身 → 蹬地 → 滯空 → 落地 → 站姿', () => {
    const z = createZombie(1, { x: 300, y: 400 }, 0);
    const { airMs } = survivorTuning.hop;
    z.phase = 'crouch';
    expect(jiangshiFrame(z, 0)).toEqual({ sheet: 'hop', frame: 0 });
    z.phase = 'air'; z.phaseAt = 1000;
    expect(jiangshiFrame(z, 1000 + airMs * 0.1).frame).toBe(1);
    expect(jiangshiFrame(z, 1000 + airMs * 0.6).frame).toBe(2);
    z.phase = 'rest'; z.phaseAt = 2000;
    expect(jiangshiFrame(z, 2000 + landHoldMs - 1).frame).toBe(3);
    expect(jiangshiFrame(z, 2000 + landHoldMs).sheet).toBe('idle');
  });
});
