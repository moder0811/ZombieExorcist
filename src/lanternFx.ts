// 紅魂燈的飛行路徑、大小與繪製（飛行、未格擋撞上鏡頭、被格擋彈開、被擊落四種狀態）。
import type Phaser from 'phaser';
import { guardStop, type GuardContact } from './guardContact';

/**
 * 魂燈的飛行資料。toX（2026-12-04 新增，EN-02）：落點的 x，不給就是畫面正中央。
 * 一紅一白同時飛時各偏一邊，才不會在最後疊成一團分不出來。
 */
export type Orb = { x: number; y: number; born: number; duration: number; fromX: number; fromY: number; toX?: number; orbitSide?: -1 | 1 };
export type Burst = { x: number; y: number; at: number };

const gold = 0xffcf7a;

/**
 * 魂燈半徑隨飛行進度放大，最後一段用七次方急遽變大，做出「衝到臉上」的感覺。
 * progress 0 時半徑 15，1 時 128。
 */
export function lanternRadius(orb: Orb, now: number) {
  const progress = Math.min(1, (now - orb.born) / orb.duration);
  return lanternRadiusAt(progress);
}

/** 依飛行進度（0–1）算魂燈半徑；拆出來讓分裂小燈能接著大燈當下的大小繼續放大。 */
export function lanternRadiusAt(progress: number) {
  return 15 + progress ** 2 * 39 + progress ** 7 * 74;
}

/** 魂燈從鈴口飛向畫面下方中央（width/2, height*0.66）的位置，前段等速、後段加速。 */
export function lanternPath(orb: Orb, progress: number, width: number, height: number) {
  const distance = 0.7 * progress + 0.3 * progress ** 3;
  // 交旋幅度在起終點歸零，兩燈交叉時用高度差保留辨認空間。
  const orbit = (orb.orbitSide ?? 0) * Math.sin(Math.PI * progress);
  const angle = Math.PI + (progress - 0.5) * 1.7 * Math.PI;
  return {
    // [舊代碼備查 2026-12-04] x: orb.fromX + (width / 2 - orb.fromX) * distance,（落點固定在正中央）
    x: orb.fromX + ((orb.toX ?? width / 2) - orb.fromX) * distance + orbit * 165 * Math.cos(angle),
    y: orb.fromY + (height * 0.66 - orb.fromY) * distance ** 1.16 + orbit * 105 * Math.sin(angle),
  };
}

export type LanternView = {
  orb?: Orb;
  /** 是否為白魂燈（2026-12-03 新增）。白燈無火，尾焰與光暈改用冷白色，不畫紅橘火光。 */
  white?: boolean;
  arrival?: Burst;
  burst?: Burst;
  contact?: GuardContact;
  timeMs: number;
  realMs: number;
  width: number;
  height: number;
};

/**
 * 繪製魂燈與它的尾焰、撞擊和碎片。回傳已經播完、可以清掉的效果，
 * 讓呼叫端更新自己的狀態（這個函式不直接改場景欄位）。
 */
export function drawLantern(fx: Phaser.GameObjects.Graphics, sprite: Phaser.GameObjects.Image, view: LanternView) {
  const { orb, arrival, burst, contact, timeMs, realMs, width, height } = view;
  // 配色表：紅燈是火，白燈是冷光紙燈（GB-09：靠輪廓與顏色兩條線索區分，靜音也分得出）。
  const palette = view.white
    ? { tail: 0xcfe3ee, ember: 0xf1f7fb, haloOuter: 0x8fa9ba, haloInner: 0xdbeafe }
    : { tail: 0xe85243, ember: 0xffab6f, haloOuter: 0xb5353a, haloInner: 0xff502b };
  const finished = { arrival: false, burst: false };
  sprite.setVisible(!!orb).setAlpha(1);
  if (orb) {
    const radius = lanternRadius(orb, timeMs);
    const distance = Math.min(1, (timeMs - orb.born) / orb.duration);
    const age = (timeMs - orb.born) / 1000;
    let tailX = orb.x;
    let tailY = orb.y;
    for (let i = 1; i <= 8; i++) {
      const sample = Math.max(0, distance - i * 0.017);
      const path = lanternPath(orb, sample, width, height);
      const x = path.x + Math.sin(age * 13 - i * 0.7) * i * 0.85;
      const y = path.y;
      // [舊代碼備查 2026-12-03] 顏色寫死 0xe85243（尾焰）、0xffab6f（火星），白燈也拖著紅色火尾。改讀 palette。
      fx.lineStyle(Math.max(1, radius * 0.16 - i * 0.4), palette.tail, 0.40 - i * 0.04).lineBetween(tailX, tailY, x, y);
      fx.fillStyle(palette.ember, 0.42 - i * 0.04).fillCircle(x - i * 1.2, y - i * 2.4, 1 + radius * 0.035);
      tailX = x;
      tailY = y;
    }
    // [舊代碼備查 2026-12-03] 光暈寫死 0xb5353a、0xff502b，改讀 palette。
    fx.fillStyle(palette.haloOuter, 0.17).fillCircle(orb.x, orb.y, radius * 1.55);
    fx.fillStyle(palette.haloInner, 0.12).fillCircle(orb.x, orb.y, radius * 1.25);
    sprite.setPosition(orb.x, orb.y).setDisplaySize(radius * 3, radius * 3).setRotation(Math.sin(age * 10) * 0.13);
  }
  if (!orb && arrival) {
    const t = Math.max(0, (timeMs - arrival.at) / 195);
    if (t >= 1) finished.arrival = true;
    else {
      const size = 384 + t * 158;
      const x = arrival.x + t * 17;
      const y = arrival.y - t * 32;
      sprite.setVisible(true).setPosition(x, y).setDisplaySize(size, size).setRotation(t * 0.08).setAlpha(1 - t * t);
      fx.fillStyle(0xf05140, 0.22 * (1 - t)).fillCircle(x, y, size * 0.38);
    }
  }
  if (!orb && contact?.source === 'lantern') {
    const age = realMs - contact.at;
    const hold = guardStop(contact.perfect);
    if (age < hold + 250) {
      const slide = Math.max(0, (age - hold) / 250);
      const size = 270 - 125 * slide;
      sprite.setVisible(true).setPosition(contact.x + slide * 238, contact.y + slide * 28)
        .setDisplaySize(size, size).setRotation(0.19 + slide * 0.7).setAlpha(1 - slide ** 1.45);
    }
  }
  if (!burst) return finished;
  // 2026-12-04：碎裂畫法拆成 drawLanternBurst，分裂小燈被射落時也共用（縮小版）。
  if (!drawLanternBurst(fx, burst, timeMs)) finished.burst = true;
  return finished;
}

/**
 * 魂燈被擊落的碎裂：一圈火環往外擴、13 片碎紙往外噴再往下掉，約 390 ms。
 * @param scale 大小倍率（分裂小燈用 0.6）。@returns 還在播回傳 true，播完回傳 false。
 */
export function drawLanternBurst(fx: Phaser.GameObjects.Graphics, burst: Burst, timeMs: number, scale = 1) {
  const progress = (timeMs - burst.at) / 390;
  if (progress < 0 || progress >= 1) return false;
  const life = 1 - progress;
  fx.lineStyle(2, 0xff9b52, life).strokeCircle(burst.x, burst.y, (12 + progress * 60) * scale);
  for (let i = 0; i < 13; i++) {
    // 2.39996 弧度約等於黃金角（137.5°），碎片方向不會排成整齊的放射狀。
    const angle = i * 2.39996 + progress * 0.25;
    const travel = (12 + i * 1.8) * (0.4 + progress * 2.7) * scale;
    const x = burst.x + Math.cos(angle) * travel;
    const y = burst.y + Math.sin(angle) * travel + progress ** 2 * 36;
    fx.fillStyle(i % 3 === 0 ? gold : 0xa32d39, life).fillTriangle(x - 4, y - 1, x + 6, y - 4 + progress * 10, x + 2, y + 3);
  }
  return true;
}

/** 蓄力時鈴口的黑霧逆流、倒數外圈與破咒進度刻度。`life` 為剩餘時間比例（1 → 0）。 */
export function drawChargeRing(
  fx: Phaser.GameObjects.Graphics, bell: { x: number; y: number }, life: number, now: number, hits: number, needed: number,
) {
  const { x, y } = bell;
  const color = life > 0.3 ? 0xffdd76 : 0xff8c68;
  const phase = now / 1000;
  for (let i = 0; i < 20; i++) {
    const flow = (phase * 1.8 + i / 20) % 1;
    const angle = i * 2.4 + flow * 0.65;
    const radius = 22 + (1 - flow) * 162;
    fx.fillStyle(i % 4 === 0 ? 0x8054a2 : 0x281439, Math.sin(flow * Math.PI) * 0.73);
    fx.fillCircle(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius * 0.83, 4 + 12 * (1 - flow));
  }
  const outer = 46 + life * 45;
  fx.lineStyle(6, 0x201321, 0.86).strokeCircle(x, y, outer);
  fx.lineStyle(3.5, color, 0.93).strokeCircle(x, y, outer);
  fx.lineStyle(2, color, 0.52 + Math.sin(phase * 15) * 0.18).strokeCircle(x, y, 45);
  for (let i = 0; i < needed; i++) {
    const angle = -Math.PI / 2 + i * Math.PI * 2 / needed;
    fx.lineStyle(5, i < hits ? 0xf5ffe1 : 0x62405a, 0.98).beginPath().arc(x, y, 38, angle + 0.09, angle + 0.86).strokePath();
  }
}
