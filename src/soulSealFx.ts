import type Phaser from 'phaser';

type Point = { x: number; y: number };

const jade = 0x83f7cf;
const cinnabar = 0xd96d46;
const paper = 0xffcd83;

export function drawSoulSeal(
  fx: Phaser.GameObjects.Graphics, { x, y }: Point, now: number,
  exposedUntil: number, duration: number, hitAt: number,
) {
  if (!exposedUntil) return;

  const remaining = exposedUntil - now;
  if (remaining <= 0) {
    const closing = (now - exposedUntil) / 240;
    if (closing >= 1) return;
    const fade = (1 - closing) ** 2;
    fx.lineStyle(2.4, paper, fade).strokeCircle(x, y, Math.max(2, 39 * fade));
    fx.fillStyle(jade, fade * 0.6).fillCircle(x, y, 6 * fade);
    return;
  }

  const elapsed = duration - remaining;
  const burst = Math.min(1, elapsed / 520);
  const hit = Math.max(0, 1 - (now - hitAt) / 165);
  const warning = remaining < 980;
  const phase = now / 1000;
  const breath = 0.5 + Math.sin(phase * (warning ? 12 : 4.8)) * 0.5;
  const color = warning ? paper : jade;
  const reveal = Math.min(1, elapsed / 120);
  const radius = 34 + 3 * breath + hit * 5;
  const rotation = phase * 0.43;

  for (const layer of [1.44, 1.10, 0.74]) {
    fx.fillStyle(color, reveal * (0.045 + hit * 0.025)).fillCircle(x, y, radius * layer);
  }

  fx.lineStyle(2, color, 0.82 * reveal);
  for (let i = 0; i < 4; i++) {
    const arc = rotation + i * Math.PI / 2;
    fx.beginPath().arc(x, y, radius, arc + 0.17, arc + 1.30).strokePath();
    const ix = Math.cos(arc);
    const iy = Math.sin(arc);
    fx.lineBetween(x + ix * (radius - 7), y + iy * (radius - 7),
      x + ix * (radius + 6), y + iy * (radius + 6));
  }

  fx.lineStyle(2, color, 0.92 * reveal).beginPath()
    .arc(x, y, 46, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * remaining / duration).strokePath();

  if (burst < 1) {
    const fade = (1 - burst) ** 1.5;
    fx.lineStyle(2.5, jade, fade * 0.86).strokeCircle(x, y, 19 + burst * 86);
    fx.lineStyle(1.4, paper, fade * 0.72).strokeCircle(x, y, 14 + burst * 112);
    for (let i = 0; i < 14; i++) {
      const angle = i * 2.39996 + burst * 0.27;
      const distance = 15 + burst * (48 + (i * 13) % 51);
      const px = x + Math.cos(angle) * distance;
      const py = y + Math.sin(angle) * distance + 27 * burst ** 2;
      fx.fillStyle(i % 3 === 0 ? cinnabar : paper, fade);
      fx.fillTriangle(px - 5, py + 1, px + 4, py - 4, px + 2, py + 3);
    }
  }
}