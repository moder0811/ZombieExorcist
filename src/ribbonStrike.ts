// 紅袖逼近的繪製：起手 → 袖口朝鏡頭放大 → 子彈時間弱點圈 → 擊破碎片或重傷紅閃。
// 2026-12-03 改版：舊版是一條 255 ms 飛過畫面的紅綢，新版做成「袖口撲到臉上」的壓迫感。
// 分段時間與數值在 bossScript.ts 的 ribbonTiming，本檔只負責算位置和畫圖。
// 自學關鍵字：透視投影（perspective projection，近大遠小 = 1/z）、easing、Phaser Graphics。
import type Phaser from 'phaser';
import type { RibbonStage } from './bossScript';

type Point = { x: number; y: number };
export type Cuff = { x: number; y: number; r: number };
export type RibbonShatter = { x: number; y: number; r: number; at: number };

const silk = 0x972844;
const fold = 0xdc4d62;
const gold = 0xeab578;
const depthDark = 0x1c0a12;

/** 袖口逼近的終點：畫面中央偏上，留出下方給手和劍。 */
const target: Point = { x: 610, y: 360 };
/** 袖口在新娘身邊時的半徑（像素）。 */
const baseRadius = 18;
/** 逼近結束時的「距離」。半徑 = baseRadius / z，z 越小越近越大；0.08 → 約 225 px。 */
const nearZ = 0.08;
/** 子彈時間內再往前壓一點，最後到 0.068 → 約 265 px，直徑約佔畫面高度七成。 */
const finalZ = 0.068;

/**
 * 算出袖口目前的位置與半徑。
 * 原理：近大遠小。物體在螢幕上的大小跟距離成反比，所以讓距離 z 從 1 線性縮到 nearZ，
 * 半徑取 baseRadius / z。z 線性變小時，1/z 會越後面長得越快，正好就是「越後面越有魄力」。
 * 參數 start 是新娘肩膀的位置；progress 是該段進度 0→1；now 用來加一點擺動。
 */
export function cuffAt(start: Point, stage: RibbonStage, progress: number, now: number): Cuff {
  const t = now / 1000;
  if (stage === 'windup') {
    return { x: start.x + Math.sin(t * 9) * 4, y: start.y - progress * 22, r: baseRadius };
  }
  if (stage === 'approach') {
    const z = 1 - (1 - nearZ) * progress;
    // 位置也用「深度」來插值：遠的時候貼著新娘，近的時候才快速衝到畫面中央。
    const pull = (1 - z) / (1 - nearZ);
    const sway = Math.sin(progress * Math.PI) * 60;
    return {
      x: start.x + (target.x - start.x) * pull + sway,
      y: start.y - 22 + (target.y - start.y + 22) * pull - Math.sin(progress * Math.PI) * 40,
      r: baseRadius / z,
    };
  }
  const z = nearZ - (nearZ - finalZ) * progress;
  return {
    x: target.x + Math.sin(t * 2.3) * 10,
    y: target.y + Math.sin(t * 3.1) * 7,
    r: baseRadius / z,
  };
}

/** 弱點圈的位置：在袖口內側緩慢繞圈，讓玩家要跟著瞄，不是定點按就好。 */
export function weakPointAt(cuff: Cuff, now: number): Point {
  const t = now / 1000;
  return { x: cuff.x + Math.cos(t * 5.2) * cuff.r * 0.28, y: cuff.y + Math.sin(t * 4.1) * cuff.r * 0.2 };
}

/** 從肩膀拉到袖口的那段紅綢：沿彎曲路徑由細到粗的三角形帶。 */
function drawSleeveBand(fx: Phaser.GameObjects.Graphics, start: Point, cuff: Cuff, alpha: number) {
  const segments = 16;
  const at = (k: number): Point => ({
    x: start.x + (cuff.x - start.x) * k + Math.sin(k * Math.PI) * 70,
    y: start.y + (cuff.y - start.y) * k - Math.sin(k * Math.PI) * 50,
  });
  let prev = at(0);
  let prevW = 5;
  for (let i = 1; i <= segments; i++) {
    const k = i / segments;
    const p = at(k);
    const w = 5 + cuff.r * 0.82 * k ** 2.2;
    const angle = Math.atan2(p.y - prev.y, p.x - prev.x) + Math.PI / 2;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    fx.fillStyle(silk, alpha * (0.7 + 0.25 * k));
    fx.fillTriangle(prev.x - c * prevW, prev.y - s * prevW, p.x - c * w, p.y - s * w, prev.x + c * prevW, prev.y + s * prevW);
    fx.fillTriangle(prev.x + c * prevW, prev.y + s * prevW, p.x - c * w, p.y - s * w, p.x + c * w, p.y + s * w);
    fx.fillStyle(fold, alpha * 0.55);
    fx.fillTriangle(prev.x, prev.y, p.x, p.y, p.x + c * w * 0.5, p.y + s * w * 0.5);
    fx.lineStyle(2, gold, alpha * 0.5 * k).lineBetween(prev.x - c * prevW, prev.y - s * prevW, p.x - c * w, p.y - s * w);
    prev = p;
    prevW = w;
  }
}

/**
 * 產生一圈「斜放、邊緣有布波浪」的橢圓頂點。
 * rx / ry 是兩軸半徑，tilt 是傾斜角（弧度），wave 是波浪幅度比例，phase 讓波浪隨時間飄動。
 * Phaser 的 fillEllipse 不能旋轉，所以自己算點再用 fillPoints 畫多邊形。
 */
function clothRing(x: number, y: number, rx: number, ry: number, tilt: number, wave: number, phase: number) {
  const pts: Phaser.Types.Math.Vector2Like[] = [];
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  for (let i = 0; i < 48; i++) {
    const a = i / 48 * Math.PI * 2;
    const k = 1 + wave * Math.sin(a * 7 + phase) + wave * 0.5 * Math.sin(a * 3 - phase * 0.7);
    const px = Math.cos(a) * rx * k;
    const py = Math.sin(a) * ry * k;
    pts.push({ x: x + px * c - py * s, y: y + px * s + py * c });
  }
  return pts;
}

/**
 * 袖口開口：外圈是有波浪的紅綢布邊，內側是往深處偏移的暗色洞口，看起來像一截朝鏡頭伸來的袖筒。
 * 洞口往「肩膀方向」（右上）偏，暗示袖子的另一端還連在新娘身上。
 * [舊代碼備查 2026-12-03] 初版用三層正橢圓 fillEllipse 疊出袖口，實跑截圖像一個平面的紅色甜甜圈，沒有立體感。
 */
function drawCuff(fx: Phaser.GameObjects.Graphics, cuff: Cuff, now: number, alpha: number) {
  const { x, y, r } = cuff;
  const t = now / 1000;
  const tilt = -0.32 + Math.sin(t * 1.7) * 0.05;
  fx.fillStyle(0x5e1426, alpha * 0.95).fillPoints(clothRing(x + r * 0.1, y - r * 0.06, r * 1.12, r * 0.94, tilt, 0.05, t * 4), true);
  fx.fillStyle(silk, alpha).fillPoints(clothRing(x, y, r * 1.05, r * 0.88, tilt, 0.045, t * 5), true);
  fx.fillStyle(fold, alpha * 0.55).fillPoints(clothRing(x - r * 0.04, y + r * 0.05, r * 0.98, r * 0.8, tilt, 0.03, t * 5 + 1), true);
  // 洞口兩層：外層暗紅、內層近黑，越內越往右上偏，做出袖筒的深度。
  fx.fillStyle(0x2a0b15, alpha).fillPoints(clothRing(x + r * 0.05, y - r * 0.03, r * 0.74, r * 0.58, tilt, 0.025, t * 3), true);
  fx.fillStyle(depthDark, alpha).fillPoints(clothRing(x + r * 0.16, y - r * 0.1, r * 0.48, r * 0.36, tilt, 0.02, t * 3), true);
  fx.lineStyle(Math.max(2, r * 0.03), gold, alpha * 0.9).strokePoints(clothRing(x, y, r * 0.8, r * 0.64, tilt, 0.025, t * 3), true);
  // 金線繡紋：沿外圈的短弧，間隔排列。
  for (let i = 0; i < 12; i++) {
    const a0 = i / 12 * Math.PI * 2 + t * 0.3;
    const p = clothRing(x, y, r * 0.93, r * 0.77, tilt, 0, 0)[Math.floor(((a0 / (Math.PI * 2)) % 1) * 48)];
    fx.fillStyle(gold, alpha * 0.75).fillCircle(p.x, p.y, Math.max(1.5, r * 0.022));
  }
}

/** 起手：肩膀處的紅綢漩渦與袖口紅光，提示「要來了」。 */
function drawWindup(fx: Phaser.GameObjects.Graphics, start: Point, progress: number, now: number) {
  const t = now / 1000;
  const wave = Math.sin(t * 14);
  fx.lineStyle(5, silk, 0.86).beginPath().arc(start.x, start.y, 51 + wave * 5, -1.1, 1.35).strokePath();
  fx.lineStyle(1.6, gold, 0.68).beginPath().arc(start.x, start.y, 55 + wave * 5, -0.94, 1.18).strokePath();
  fx.fillStyle(0xff3355, 0.18 + 0.3 * progress).fillCircle(start.x, start.y - progress * 22, 26 + progress * 18);
}

/** 四周泛紅：用幾層半透明粗框疊出暗角，越逼近越紅。 */
export function drawRedVignette(fx: Phaser.GameObjects.Graphics, intensity: number, w: number, h: number) {
  if (intensity <= 0) return;
  for (let i = 0; i < 6; i++) {
    const inset = i * 28;
    fx.lineStyle(56, 0x7a0a1c, intensity * 0.16 * (1 - i / 6)).strokeRect(inset - 28, inset - 28, w - inset * 2 + 56, h - inset * 2 + 56);
  }
}

/**
 * 畫紅袖本體。stage 與 progress 來自 bossScript.ribbonStage()。
 * 回傳目前的袖口，main.ts 用它決定弱點圈位置。
 */
export function drawRibbonSleeve(
  fx: Phaser.GameObjects.Graphics, start: Point, stage: RibbonStage, progress: number, now: number,
): Cuff {
  const cuff = cuffAt(start, stage, progress, now);
  if (stage === 'windup') {
    drawWindup(fx, start, progress, now);
    return cuff;
  }
  drawSleeveBand(fx, start, cuff, 1);
  drawCuff(fx, cuff, now, 1);
  return cuff;
}

/**
 * 子彈時間的弱點圈：金色符印，外圈是倒數弧（剩多少時間就剩多少弧），內圈分段顯示已打中幾下。
 * timeLeft 為 0–1，hits / needed 為已打中與需要的次數，radius 是判定半徑（觸控模式較大）。
 */
export function drawWeakPoint(
  fx: Phaser.GameObjects.Graphics, p: Point, timeLeft: number, hits: number, needed: number, radius: number, now: number,
) {
  const pulse = 1 + Math.sin(now / 1000 * 30) * 0.05;
  const urgent = timeLeft < 0.35;
  const ring = urgent ? 0xff6b6b : 0xffe08a;
  fx.fillStyle(0xfff3c4, 0.16).fillCircle(p.x, p.y, radius * pulse);
  fx.lineStyle(6, 0x28131c, 0.85).strokeCircle(p.x, p.y, radius * 1.18);
  fx.lineStyle(4, ring, 0.98).beginPath()
    .arc(p.x, p.y, radius * 1.18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * timeLeft).strokePath();
  const gap = 0.16;
  const span = Math.PI * 2 / needed;
  for (let i = 0; i < needed; i++) {
    const a0 = -Math.PI / 2 + i * span + gap / 2;
    fx.lineStyle(5, i < hits ? 0xfff6cf : 0x7a4e5f, 0.95).beginPath()
      .arc(p.x, p.y, radius * 0.78, a0, a0 + span - gap).strokePath();
  }
  fx.lineStyle(2, ring, 0.9).lineBetween(p.x - radius * 0.35, p.y, p.x + radius * 0.35, p.y);
  fx.lineStyle(2, ring, 0.9).lineBetween(p.x, p.y - radius * 0.35, p.x, p.y + radius * 0.35);
}

/** 擊破：袖口碎成布片往外飛、金光擴散，約 520 ms。 */
export function drawRibbonShatter(fx: Phaser.GameObjects.Graphics, s: RibbonShatter, now: number) {
  const age = (now - s.at) / 520;
  if (age < 0 || age >= 1) return;
  const fade = (1 - age) ** 1.4;
  fx.lineStyle(6 * fade, 0xffe9b0, fade).strokeCircle(s.x, s.y, s.r * (0.6 + age * 0.9));
  for (let i = 0; i < 18; i++) {
    const a = i * 0.349 + (i % 3) * 0.2;
    const dist = s.r * (0.5 + age * (1.1 + (i % 4) * 0.25));
    const px = s.x + Math.cos(a) * dist;
    const py = s.y + Math.sin(a) * dist + age * age * 120;
    const size = s.r * 0.12 * fade;
    fx.fillStyle(i % 2 ? silk : fold, fade);
    fx.fillTriangle(px, py, px + Math.cos(a + 2) * size, py + Math.sin(a + 2) * size, px + Math.cos(a - 1.3) * size, py + Math.sin(a - 1.3) * size);
  }
}

/** 沒擊破被打中：整個畫面紅閃一下再淡出，約 420 ms。 */
export function drawRibbonFailFlash(fx: Phaser.GameObjects.Graphics, sinceMs: number, w: number, h: number) {
  const age = sinceMs / 420;
  if (age < 0 || age >= 1) return;
  fx.fillStyle(0xb3122e, 0.42 * (1 - age) ** 1.6).fillRect(0, 0, w, h);
}

// [舊代碼備查 2026-12-03] 以下是舊版「紅綢橫掃」，紅綢在最後 255 ms 沿路徑飛向畫面下方、反擊圈打 2 下擊退。
// 換掉原因：飛行時間太短、最寬只有約 55 px，沒有逼近的壓迫感；倒數只是一行小字。
// 新寫法改成以「深度 z」驅動的袖口放大（1/z 近大遠小），並把子彈時間改用實際秒數設計，手機也來得及瞄。
// const segments = 14;
// export const rushMs = 255;
// export const ribbonSlowFactor = 0.23;
// export function ribbonJourney(millisecondsRemaining: number) {
//   return Math.max(0, 1 - millisecondsRemaining / rushMs);
// }
// function path(start: Point, progress: number): Point {
//   return {
//     x: start.x + (640 - start.x) * progress ** 1.7 + Math.sin(Math.PI * progress) * 26,
//     y: start.y + (465 - start.y) * progress ** 1.65 - Math.sin(Math.PI * progress) * 37,
//   };
// }
// export function ribbonCounterPoint(start: Point, remaining: number) {
//   return path(start, ribbonJourney(remaining));
// }
// export function drawRibbonCounter(fx, point: Point, remaining: number, hits: number) {
//   const life = Math.max(0, Math.min(1, remaining / rushMs));
//   const red = Math.round(110 + (1 - life) * 145);
//   const green = Math.round(228 - (1 - life) * 151);
//   const color = (red << 16) + (green << 8) + 111;
//   const outer = 42 + life * 35;
//   fx.lineStyle(7, 0x28131c, 0.87).strokeCircle(point.x, point.y, outer);
//   fx.lineStyle(3.6, color, 0.98).strokeCircle(point.x, point.y, outer);
//   fx.lineStyle(2, color, 0.75).strokeCircle(point.x, point.y, 41);
//   for (let i = 0; i < 2; i++) {
//     const offset = -Math.PI / 2 + i * Math.PI;
//     fx.lineStyle(4, i < hits ? 0xfff6cf : 0x775065, 0.95).beginPath()
//       .arc(point.x, point.y, 34, offset + 0.12, offset + Math.PI - 0.12).strokePath();
//   }
// }
// export function drawRibbonStrike(fx, start: Point, remaining: number, now: number) {
//   if (remaining > rushMs) { /* 肩膀處紅綢漩渦，已移到新版 drawWindup() */ return; }
//   const journey = ribbonJourney(remaining);
//   const fade = 1 - Math.max(0, -remaining) / 180;
//   if (fade <= 0) return;
//   const tail = Math.max(0, journey - (0.45 + 0.27 * Math.min(1, journey)));
//   // 沿 path() 取 14 段，每段半徑 (4 + 55 * min(1.22, progress)^2) * taper，用三角形帶畫出紅綢，
//   // 中線補 fold 色布褶、外緣描 gold 金邊。完整舊檔備份於 git 提交 db8385c 的 src/ribbonStrike.ts。
// }
