import type Phaser from 'phaser';

type Point = { x: number; y: number };
// 2026-12-04 新增 parade：百鬼迎親的紙紮童僕與紙花轎（EN-01）。
export type AimTarget = 'none' | 'blocked' | 'body' | 'veil' | 'bell' | 'core' | 'lantern' | 'ribbon' | 'parade';

const colors = {
  none: 0xf1ebdc, blocked: 0xa285bc, body: 0xffe1a3, veil: 0xffa9d0,
  bell: 0xffce67, core: 0x82f9d1, lantern: 0xff9d84, ribbon: 0x9dffd2, parade: 0xffb36b,
};
const ink = 0x101819;

/**
 * 畫準星。準星本身的顏色代表「底下是什麼目標」（例如紫色是打了無效），所以符種不改準星顏色，
 * 而是在右下角加一顆小圓點（elementColor），玩家視線留在準星上也知道現在擲的是哪種符（2026-12-04，ME-06）。
 */
export function drawCombatSight(
  gfx: Phaser.GameObjects.Graphics, origin: Point, point: Point,
  target: AimTarget, showGuide: boolean, hit: boolean, elementColor?: number,
) {
  const { x, y } = point;
  const dx = x - origin.x;
  const dy = y - origin.y;
  const distance = Math.hypot(dx, dy);
  const color = colors[target];
  const radius = target === 'none' ? 13 : 16;
  if (showGuide && distance > radius + 28) {
    const rx = dx / distance;
    const ry = dy / distance;
    for (let offset = 12; offset < distance - radius - 9; offset += 19) {
      const length = Math.min(8, distance - radius - 9 - offset);
      const opacity = 0.20 + 0.44 * offset / distance;
      const sx = origin.x + rx * offset;
      const sy = origin.y + ry * offset;
      gfx.lineStyle(4, ink, opacity).lineBetween(sx, sy, sx + rx * length, sy + ry * length);
      gfx.lineStyle(1.5, color, opacity).lineBetween(sx, sy, sx + rx * length, sy + ry * length);
    }
  }

  for (const angle of [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2]) {
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const outer = radius + 7;
    gfx.lineStyle(4, ink, 0.9).lineBetween(x + radius * ux, y + radius * uy, x + outer * ux, y + outer * uy);
    gfx.lineStyle(2, color, 0.96).lineBetween(x + radius * ux, y + radius * uy, x + outer * ux, y + outer * uy);
  }
  gfx.fillStyle(ink, 0.95).fillCircle(x, y, 3.8);
  gfx.fillStyle(color, 1).fillCircle(x, y, 1.9);

  if (elementColor !== undefined) {
    // 位置在右下 45 度、準星外框之外，不會和上下左右四條刻線重疊。
    const px = x + radius + 6;
    const py = y + radius + 6;
    gfx.fillStyle(ink, 0.9).fillCircle(px, py, 5.5);
    gfx.fillStyle(elementColor, 1).fillCircle(px, py, 3.8);
  }

  if (target === 'bell' || target === 'core' || target === 'ribbon') {
    gfx.lineStyle(1.5, color, 0.95);
    for (const side of [-1, 1]) {
      gfx.lineBetween(x + side * 8, y - 5, x + side * 12, y);
      gfx.lineBetween(x + side * 12, y, x + side * 8, y + 5);
    }
  }
  if (target === 'lantern') gfx.lineStyle(1.5, color, 0.85).strokeCircle(x, y, 9);
  if (hit) {
    gfx.lineStyle(2.5, 0xfff0c4, 0.95);
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) gfx.lineBetween(x + 6 * sx, y + 6 * sy, x + 11 * sx, y + 11 * sy);
    }
  }
}