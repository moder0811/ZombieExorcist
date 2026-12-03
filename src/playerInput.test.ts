import { expect, it } from 'vitest';
import { PlayerInput } from './playerInput';

it('格擋只在按下那一刻記時間，非戰鬥時一律放開', () => {
  const input = new PlayerInput();
  input.mouseButtons = 2;
  input.sync(true, 100, 200);
  expect(input.warding).toBe(true);
  expect(input.guardPressedAt).toBe(200);
  input.sync(true, 300, 400);
  expect(input.guardPressedAt).toBe(200);
  input.touchButtons = 1;
  input.sync(false, 500, 600);
  expect(input.held).toBe(false);
  expect(input.warding).toBe(false);
});

it('滑鼠與觸控按鍵合併判斷', () => {
  const input = new PlayerInput();
  input.mouseButtons = 1;
  input.touchButtons = 2;
  input.sync(true, 0, 0);
  expect(input.held).toBe(true);
  expect(input.warding).toBe(true);
});
