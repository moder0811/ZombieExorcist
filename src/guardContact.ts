import type Phaser from 'phaser';

export type GuardSource = 'lantern' | 'ribbon' | 'bell' | 'charge';
export type GuardContact = {
  at: number;
  x: number;
  y: number;
  source: GuardSource;
  perfect: boolean;
};

export function guardQuality(held: boolean, heldForMs: number) {
  if (!held) return 'none';
  return heldForMs >= 0 && heldForMs <= 165 ? 'perfect' : 'normal';
}

export const guardStop = (perfect: boolean) => perfect ? 185 : 145;
export const guardEffectMs = 980;

export function drawGuardContact(fx: Phaser.GameObjects.Graphics, contact: GuardContact, now: number) {
  const { x, y, at, perfect, source } = contact;
  const elapsed = now - at;
  const hold = guardStop(perfect);
  if (elapsed < 0 || elapsed >= guardEffectMs) return;
  const color = perfect ? 0xd8ffef : 0xffcc83;
  const travel = Math.max(0, (elapsed - hold) / (guardEffectMs - hold));
  const fade = (1 - travel) ** 1.65;
  const radius = elapsed < hold ? 26 + elapsed / hold * 9 : 35 + travel * 95;

  fx.fillStyle(color, fade * (elapsed < hold ? .20 : .085)).fillCircle(x, y, radius * 1.38);
  fx.lineStyle(elapsed < hold ? 4 : 2, color, fade * .86).strokeCircle(x, y, radius);
  for (let i = 0; i < 8; i++) {
    const angle = 0.19 + i * Math.PI / 4;
    const span = 15 + 56 * travel;
    fx.lineStyle(2.5, color, fade * .94).lineBetween(
      x + Math.cos(angle) * radius, y + Math.sin(angle) * radius,
      x + Math.cos(angle) * (radius + span), y + Math.sin(angle) * (radius + span),
    );
  }
  if (elapsed <= hold) return;

  const fragmentColor = source === 'lantern' || source === 'ribbon' ? 0xcc4859 : 0x9862be;
  for (let i = 0; i < 21; i++) {
    const angle = i * 2.39996;
    const px = x + travel * (74 + Math.cos(angle) * (38 + i * 4));
    const py = y + travel * Math.sin(angle) * (30 + i * 3) + travel ** 2 * 38;
    const spread = 3.4 + i % 4;
    const spin = angle + i * travel * 0.18;
    const vx = Math.cos(spin) * spread;
    const vy = Math.sin(spin) * spread;
    fx.fillStyle(i % 3 === 0 ? color : fragmentColor, fade);
    fx.fillTriangle(px + vx, py + vy, px - vx, py - vy, px - vy * .8, py + vx * .8);
  }
}