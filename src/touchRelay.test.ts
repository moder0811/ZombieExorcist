import { expect, it } from 'vitest';
import { pickRelayButton } from './touchControls';

// 版面示意：格擋在左（100–176），擲符在右（200–284），同一高度。
const boxes = {
  guard: { left: 100, top: 200, right: 176, bottom: 276 },
  fire: { left: 200, top: 196, right: 284, bottom: 280 },
};

it('按著擲符滑到格擋上就改成格擋，滑回來又恢復擲符', () => {
  expect(pickRelayButton(240, 240, boxes, 'fire')).toBe('fire');
  expect(pickRelayButton(140, 240, boxes, 'fire')).toBe('guard');
  expect(pickRelayButton(240, 240, boxes, 'guard')).toBe('fire');
});

it('滑出兩顆按鈕之外時維持原本那顆，不會突然放開', () => {
  expect(pickRelayButton(140, 400, boxes, 'guard')).toBe('guard');
  expect(pickRelayButton(500, 240, boxes, 'fire')).toBe('fire');
});

it('兩顆中間的交界處維持原狀，不會來回跳', () => {
  expect(pickRelayButton(188, 240, boxes, 'fire')).toBe('fire');
  expect(pickRelayButton(188, 240, boxes, 'guard')).toBe('guard');
});
