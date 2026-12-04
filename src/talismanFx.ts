// 實體飛符投射物與風／雷／火三屬性符咒特效：取代原本單調的直線光點，讓黃符紙真正旋轉飛出並炸出屬性符陣。
import type Phaser from 'phaser';

export type TalismanElement = 'fire' | 'thunder' | 'wind' | 'basic';

export interface TalismanSpec {
  id: TalismanElement;
  label: string;
  badge: string;
  spiritCost: number;
  cooldownMs: number;
  shieldMultiplier: number;
  breakHits: number;
  color: number;
  glowColor: number;
  accentHex: string;
}

export const TALISMAN_SPECS: Record<TalismanElement, TalismanSpec> = {
  fire: {
    id: 'fire',
    label: '火符',
    badge: '🔥 火符 [1/2/3]',
    spiritCost: 4,
    cooldownMs: 185,
    shieldMultiplier: 1.35,
    breakHits: 1,
    color: 0xff6b35,
    glowColor: 0xfef08a,
    accentHex: '#fb923c',
  },
  thunder: {
    id: 'thunder',
    label: '雷符',
    badge: '⚡ 雷符 [1/2/3]',
    spiritCost: 6,
    cooldownMs: 215,
    shieldMultiplier: 1.0,
    breakHits: 2,
    color: 0xc084fc,
    glowColor: 0x38bdf8,
    accentHex: '#c084fc',
  },
  wind: {
    id: 'wind',
    label: '風符',
    badge: '🌪️ 風符 [1/2/3]',
    spiritCost: 3,
    cooldownMs: 138,
    shieldMultiplier: 1.0,
    breakHits: 1,
    color: 0x34d399,
    glowColor: 0xa7f3d0,
    accentHex: '#34d399',
  },
  basic: {
    id: 'basic',
    // [舊代碼備查 2026-12-04] label: '聚氣符', badge: '📜 聚氣符（咒力低）',
    // 聚氣符只在咒力不足時自動出現、傷害七成二，玩家無法主動選。2026-12-04 恢復為可主動選的「鎮魂符」：
    // 開戰預設、不耗咒力、全額傷害、沒有特殊效果；咒力不足時元素符也改擲它（ME-03、ME-06）。
    label: '鎮魂符',
    badge: '📜 鎮魂符 [Q]',
    spiritCost: 0,
    cooldownMs: 210,
    shieldMultiplier: 0.72,
    breakHits: 1,
    color: 0xfcd34d,
    glowColor: 0xfffbeb,
    accentHex: '#fde047',
  },
};

export interface FlyingTalisman {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  born: number;
  duration: number;
  element: TalismanElement;
  spinSign: number;
}

export interface ElementalBurst {
  x: number;
  y: number;
  born: number;
  duration: number;
  element: TalismanElement;
}

/**
 * 繪製正在空中旋轉飛向目標的實體黃符紙與屬性粒子拖尾。
 * 越靠近目標時符紙會依透視自然縮小，產生第一人稱投擲的縱深感。
 */
export function drawFlyingTalismans(
  fx: Phaser.GameObjects.Graphics,
  projectiles: FlyingTalisman[],
  now: number,
): void {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    const progress = (now - p.born) / p.duration;
    if (progress >= 1) {
      projectiles.splice(i, 1);
      continue;
    }
    const spec = TALISMAN_SPECS[p.element];
    const x = p.fromX + (p.toX - p.fromX) * progress;
    const y = p.fromY + (p.toY - p.fromY) * progress - Math.sin(progress * Math.PI) * 18;
    const perspective = 1.15 - progress * 0.62;
    const angle = progress * 11 * p.spinSign;

    // 屬性拖尾粒子
    for (let t = 1; t <= 4; t++) {
      const tp = Math.max(0, progress - t * 0.065);
      const tx = p.fromX + (p.toX - p.fromX) * tp;
      const ty = p.fromY + (p.toY - p.fromY) * tp - Math.sin(tp * Math.PI) * 18;
      const alpha = (1 - progress * 0.5) * (0.55 - t * 0.11);
      fx.fillStyle(spec.color, Math.max(0, alpha));
      if (p.element === 'thunder' && t < 4) {
        const jx = Math.sin(now * 0.08 + t * 2) * 8;
        const jy = Math.cos(now * 0.07 + t * 3) * 6;
        fx.lineStyle(2, spec.glowColor, alpha * 1.4).lineBetween(x, y, tx + jx, ty + jy);
      } else {
        fx.fillCircle(tx, ty, (7 - t * 1.1) * perspective);
      }
    }

    // 旋轉黃符紙（矩形頂點手動旋轉，不需額外建立 Sprite）
    const hw = 7 * perspective;
    const hh = 17 * perspective;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const pts = [
      { x: x + (-hw * cos - -hh * sin), y: y + (-hw * sin + -hh * cos) },
      { x: x + (hw * cos - -hh * sin), y: y + (hw * sin + -hh * cos) },
      { x: x + (hw * cos - hh * sin), y: y + (hw * sin + hh * cos) },
      { x: x + (-hw * cos - hh * sin), y: y + (-hw * sin + hh * cos) },
    ];
    // 外層屬性靈光
    fx.fillStyle(spec.color, 0.36).fillCircle(x, y, 16 * perspective);
    // 黃符紙本體
    fx.fillStyle(0xfef08a, 0.96).fillPoints(pts, true);
    fx.lineStyle(1.4, spec.color, 0.95).strokePoints(pts, true, true);
    // 符紙中央朱砂符文線
    fx.lineStyle(1.6, 0xdc2626, 0.9).lineBetween(
      x - hh * 0.55 * sin, y + hh * 0.55 * cos,
      x + hh * 0.55 * sin, y - hh * 0.55 * cos,
    );
  }
}

/**
 * 繪製符咒命中後的屬性爆裂（火符十字焰、雷符閃電鏈、風符旋風圈）。
 */
export function drawElementalBursts(
  fx: Phaser.GameObjects.Graphics,
  bursts: ElementalBurst[],
  now: number,
): void {
  for (let i = bursts.length - 1; i >= 0; i--) {
    const b = bursts[i];
    const progress = (now - b.born) / b.duration;
    if (progress >= 1) {
      bursts.splice(i, 1);
      continue;
    }
    const spec = TALISMAN_SPECS[b.element];
    const fade = 1 - progress;
    const radius = 14 + progress * 44;

    fx.lineStyle(2.4 * fade, spec.color, fade).strokeCircle(b.x, b.y, radius);
    if (b.element === 'fire') {
      fx.fillStyle(0xf97316, 0.45 * fade).fillCircle(b.x, b.y, radius * 0.55);
      for (let k = 0; k < 4; k++) {
        const a = k * (Math.PI / 2) + progress * 1.4;
        fx.lineStyle(2.5, 0xfef08a, fade).lineBetween(
          b.x + Math.cos(a) * 6, b.y + Math.sin(a) * 6,
          b.x + Math.cos(a) * (radius * 1.15), b.y + Math.sin(a) * (radius * 1.15),
        );
      }
    } else if (b.element === 'thunder') {
      for (let k = 0; k < 5; k++) {
        const a = k * 1.25 + b.born * 0.01;
        const mx = b.x + Math.cos(a + 0.3) * (radius * 0.55);
        const my = b.y + Math.sin(a + 0.3) * (radius * 0.55);
        const ex = b.x + Math.cos(a) * (radius * 1.35);
        const ey = b.y + Math.sin(a) * (radius * 1.35);
        fx.lineStyle(2.2, 0xe9d5ff, fade).lineBetween(b.x, b.y, mx, my);
        fx.lineStyle(1.6, 0x38bdf8, fade).lineBetween(mx, my, ex, ey);
      }
    } else if (b.element === 'wind') {
      fx.lineStyle(2, 0x6ee7b7, fade).strokeEllipse(b.x, b.y, radius * 2.1, radius * 0.9);
      fx.lineStyle(1.5, 0xffffff, fade * 0.8).strokeEllipse(b.x, b.y, radius * 0.9, radius * 2.1);
    }
  }
}
