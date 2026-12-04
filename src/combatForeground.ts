import Phaser from 'phaser';

export const combatArt = {
  sword: { width: 385, height: 257, originX: 0.73, originY: 0.86 },
  hand: { width: 345, height: 230, originX: 0.14, originY: 0.87 },
  boss: { width: 327.68, height: 491.52, centerX: 650, feetY: 599, sway: { 1: 52, 2: 81 } },
  throwKickMs: 106,
};

/** 桃木劍入鏡、橫掃、架勢與撞擊反彈。 */
export function combatSwordPose(now: number, warding: boolean, guardStart: number, rise: number, impactAt: number) {
  const elapsed = now - guardStart;
  const hit = Math.max(0, 1 - (now - impactAt) / 220);
  const rebound = hit * Math.cos((1 - hit) * Math.PI * 2);
  const rest = { x: 1130, y: 784, angle: -0.08 };
  const ready = { x: 1050, y: 668, angle: 0.34 };
  let from = rest;
  let to = ready;
  let progress = rise;

  if (warding && elapsed < 320) {
    const windup = { x: 752, y: 700, angle: -0.32 };
    const finish = { x: 1164, y: 658, angle: 1.18 };
    const atWindup = elapsed < 74;
    const atSweep = elapsed < 246;
    from = atWindup ? rest : atSweep ? windup : finish;
    to = atWindup ? windup : atSweep ? finish : ready;
    const fraction = atWindup ? elapsed / 74 : atSweep ? (elapsed - 74) / 172 : (elapsed - 246) / 74;
    progress = Phaser.Math.Easing.Sine.InOut(Phaser.Math.Clamp(fraction, 0, 1));
  }

  return {
    x: Phaser.Math.Linear(from.x, to.x, progress) + rebound * 32,
    y: Phaser.Math.Linear(from.y, to.y, progress) + rebound * 25,
    angle: Phaser.Math.Linear(from.angle, to.angle, progress) + rebound * 0.24,
  };
}

export function combatThrowPose(flick: number, rise: number) {
  return { x: 90 + flick * 52, y: 812 - rise * 77 - flick * 35, angle: 0.10 - flick * 0.30 };
}

export function combatThrowOrigin(hand: ReturnType<typeof combatThrowPose>) {
  return {
    x: hand.x + 258 * Math.cos(hand.angle) + 158 * Math.sin(hand.angle),
    y: hand.y + 258 * Math.sin(hand.angle) - 158 * Math.cos(hand.angle),
  };
}
