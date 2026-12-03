import type Phaser from 'phaser';

type Point = { x: number; y: number };
const segments = 14;
const silk = 0x972844;
const fold = 0xdc4d62;
const gold = 0xeab578;
export const rushMs = 255;
export const ribbonSlowFactor = 0.23;

export function ribbonJourney(millisecondsRemaining: number) {
  return Math.max(0, 1 - millisecondsRemaining / rushMs);
}

function path(start: Point, progress: number): Point {
  return {
    x: start.x + (640 - start.x) * progress ** 1.7 + Math.sin(Math.PI * progress) * 26,
    y: start.y + (465 - start.y) * progress ** 1.65 - Math.sin(Math.PI * progress) * 37,
  };
}

export function ribbonCounterPoint(start: Point, remaining: number) {
  return path(start, ribbonJourney(remaining));
}

export function drawRibbonCounter(
  fx: Phaser.GameObjects.Graphics, point: Point, remaining: number, hits: number,
) {
  const life = Math.max(0, Math.min(1, remaining / rushMs));
  const red = Math.round(110 + (1 - life) * 145);
  const green = Math.round(228 - (1 - life) * 151);
  const color = (red << 16) + (green << 8) + 111;
  const outer = 42 + life * 35;
  fx.lineStyle(7, 0x28131c, 0.87).strokeCircle(point.x, point.y, outer);
  fx.lineStyle(3.6, color, 0.98).strokeCircle(point.x, point.y, outer);
  fx.lineStyle(2, color, 0.75).strokeCircle(point.x, point.y, 41);
  for (let i = 0; i < 2; i++) {
    const offset = -Math.PI / 2 + i * Math.PI;
    fx.lineStyle(4, i < hits ? 0xfff6cf : 0x775065, 0.95).beginPath()
      .arc(point.x, point.y, 34, offset + 0.12, offset + Math.PI - 0.12).strokePath();
  }
}

export function drawRibbonStrike(
  fx: Phaser.GameObjects.Graphics, start: Point, remaining: number, now: number,
) {
  if (remaining > rushMs) {
    const t = now / 1000;
    const wave = Math.sin(t * 14);
    fx.lineStyle(5, silk, 0.86).beginPath()
      .arc(start.x, start.y, 51 + wave * 5, -1.1, 1.35).strokePath();
    fx.lineStyle(1.6, gold, 0.68).beginPath()
      .arc(start.x, start.y, 55 + wave * 5, -0.94, 1.18).strokePath();
    return;
  }

  const journey = ribbonJourney(remaining);
  const fade = 1 - Math.max(0, -remaining) / 180;
  if (fade <= 0) return;
  const tail = Math.max(0, journey - (0.45 + 0.27 * Math.min(1, journey)));
  const makeSection = (progress: number, taper: number) => {
    const p = path(start, progress);
    const ahead = path(start, progress + 0.015);
    const angle = Math.atan2(ahead.y - p.y, ahead.x - p.x) + Math.PI / 2;
    const radius = (4 + 55 * Math.min(1.22, progress) ** 2) * taper;
    return { x: p.x, y: p.y, u: radius * Math.cos(angle), v: radius * Math.sin(angle) };
  };
  let previous = makeSection(tail, 0.22);
  for (let i = 1; i <= segments; i++) {
    const ratio = i / segments;
    const progress = tail + (journey - tail) * ratio;
    const taper = 0.22 + 0.78 * Math.sin(ratio * Math.PI * 0.82);
    const current = makeSection(progress, taper);
    const a = previous;
    const b = current;
    fx.fillStyle(silk, fade * (0.64 + 0.28 * ratio));
    fx.fillTriangle(a.x - a.u, a.y - a.v, b.x - b.u, b.y - b.v, a.x + a.u, a.y + a.v);
    fx.fillTriangle(a.x + a.u, a.y + a.v, b.x - b.u, b.y - b.v, b.x + b.u, b.y + b.v);
    fx.fillStyle(fold, fade * 0.67);
    fx.fillTriangle(a.x, a.y, b.x, b.y, b.x + b.u * 0.57, b.y + b.v * 0.57);
    fx.fillTriangle(a.x, a.y, b.x + b.u * 0.57, b.y + b.v * 0.57, a.x + a.u * 0.57, a.y + a.v * 0.57);
    fx.lineStyle(2.4, gold, fade * (0.42 + 0.43 * ratio)).lineBetween(a.x - a.u, a.y - a.v, b.x - b.u, b.y - b.v);
    previous = current;
  }
}