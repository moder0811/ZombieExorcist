// 多元化大招註冊表與子彈時間一筆劃結印系統（預留未來「天師鬥殭屍」獨立通關模式逐一解鎖新大招）
import type Phaser from 'phaser';

export type UltimateId = 'five_elements_star' | 'bagua_thunder_seal';

export interface GestureNode {
  x: number;
  y: number;
  sealChar: string;
  elementLabel: string;
  color: number;
}

export interface UltimateDef {
  id: UltimateId;
  name: string;
  spiritCost: number;
  durationMs: number;
  bulletTimeScale: number;
  fullDamage: number;
  partialDamage: number;
  nodes: GestureNode[];
}

/**
 * 5 節點五芒星一筆劃順序：1 臨(火) -> 2 兵(金) -> 3 鬥(木) -> 4 者(土) -> 5 陣(水)
 * 依照經典五芒星畫法排列，滑鼠或手指一筆劃過去剛好連成發光五芒星大陣！
 */
const PENTAGRAM_NODES: GestureNode[] = [
  { x: 640, y: 195, sealChar: '臨', elementLabel: '火', color: 0xf97316 },
  { x: 745, y: 505, sealChar: '兵', elementLabel: '金', color: 0xfacc15 },
  { x: 470, y: 315, sealChar: '鬥', elementLabel: '木', color: 0x34d399 },
  { x: 810, y: 315, sealChar: '者', elementLabel: '土', color: 0xfbbf24 },
  { x: 535, y: 505, sealChar: '陣', elementLabel: '水', color: 0x38bdf8 },
];

export const ULTIMATE_REGISTRY: Record<UltimateId, UltimateDef> = {
  five_elements_star: {
    id: 'five_elements_star',
    name: '五行天雷焚婚陣',
    spiritCost: 80,
    durationMs: 3600,
    bulletTimeScale: 0.14,
    fullDamage: 360,
    partialDamage: 140,
    nodes: PENTAGRAM_NODES,
  },
  bagua_thunder_seal: {
    id: 'bagua_thunder_seal',
    name: '九字八卦鎮魂印',
    spiritCost: 90,
    durationMs: 3600,
    bulletTimeScale: 0.14,
    fullDamage: 410,
    partialDamage: 160,
    nodes: PENTAGRAM_NODES,
  },
};

export interface BulletTimeGestureState {
  active: boolean;
  ultId: UltimateId;
  startedAt: number;
  expiresAt: number;
  connectedCount: number;
  pointerX: number;
  pointerY: number;
  trail: Array<{ x: number; y: number }>;
}

export interface UltimateExplosionFx {
  born: number;
  duration: number;
  fullPower: boolean;
}

export function createIdleGestureState(): BulletTimeGestureState {
  return {
    active: false,
    ultId: 'five_elements_star',
    startedAt: 0,
    expiresAt: 0,
    connectedCount: 0,
    pointerX: 640,
    pointerY: 360,
    trail: [],
  };
}

export function startBulletTimeGesture(
  state: BulletTimeGestureState,
  ultId: UltimateId,
  realMs: number,
): void {
  const def = ULTIMATE_REGISTRY[ultId];
  state.active = true;
  state.ultId = ultId;
  state.startedAt = realMs;
  state.expiresAt = realMs + def.durationMs;
  state.connectedCount = 0;
  state.trail = [];
}

/**
 * 檢查座標是否劃過下一個目標節點（半徑 48px 寬容判定，手機與滑鼠皆順手）。
 * 回傳：'hit' (剛連中一點) | 'complete' (全部 5 點連完!) | 'none'
 */
export function advanceGestureAt(
  state: BulletTimeGestureState,
  x: number,
  y: number,
): 'none' | 'hit' | 'complete' {
  if (!state.active) return 'none';
  state.pointerX = x;
  state.pointerY = y;
  state.trail.push({ x, y });
  if (state.trail.length > 26) state.trail.shift();

  const nodes = ULTIMATE_REGISTRY[state.ultId].nodes;
  if (state.connectedCount >= nodes.length) return 'none';
  const target = nodes[state.connectedCount];
  if (Math.hypot(x - target.x, y - target.y) <= 52) {
    state.connectedCount++;
    return state.connectedCount >= nodes.length ? 'complete' : 'hit';
  }
  return 'none';
}

/**
 * 在子彈時間內繪製五芒星結印陣法、已連接靈線、目標節點脈衝與剩餘時間條。
 */
export function drawBulletTimeGesture(
  fx: Phaser.GameObjects.Graphics,
  nodeLabels: Phaser.GameObjects.Text[],
  state: BulletTimeGestureState,
  realMs: number,
): void {
  if (!state.active) {
    nodeLabels.forEach((lbl) => lbl.setVisible(false));
    return;
  }
  const def = ULTIMATE_REGISTRY[state.ultId];
  const nodes = def.nodes;
  const remain = Math.max(0, state.expiresAt - realMs);
  const ratio = remain / def.durationMs;

  // 子彈時間暗色結界遮罩
  fx.fillStyle(0x090514, 0.54).fillRect(0, 0, 1280, 720);

  // 背景八卦大圓環 + 倒數進度弧
  fx.lineStyle(2, 0xfbbf24, 0.22).strokeCircle(640, 365, 210);
  fx.lineStyle(4, 0xfacc15, 0.85).beginPath();
  fx.arc(640, 365, 222, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio, false);
  fx.strokePath();

  // 虛線預告未連線路徑
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i];
    const b = nodes[i + 1];
    if (i < state.connectedCount - 1) {
      fx.lineStyle(5, 0xfef08a, 0.95).lineBetween(a.x, a.y, b.x, b.y);
      fx.lineStyle(10, 0xf59e0b, 0.3).lineBetween(a.x, a.y, b.x, b.y);
    } else {
      fx.lineStyle(1.5, 0x94a3b8, 0.35).lineBetween(a.x, a.y, b.x, b.y);
    }
  }
  // 最後一點連回第一點的五芒星閉合線（全連前先以虛光顯示）
  if (state.connectedCount >= nodes.length) {
    fx.lineStyle(5, 0xfef08a, 0.95).lineBetween(
      nodes[nodes.length - 1].x, nodes[nodes.length - 1].y,
      nodes[0].x, nodes[0].y,
    );
  }

  // 玩家手指／滑鼠靈力拖尾
  if (state.trail.length >= 2) {
    for (let i = 1; i < state.trail.length; i++) {
      const p0 = state.trail[i - 1];
      const p1 = state.trail[i];
      fx.lineStyle(3.5, 0x38bdf8, i / state.trail.length).lineBetween(p0.x, p0.y, p1.x, p1.y);
    }
  }

  // 繪製 5 個法印節點與文字
  const pulse = 1 + Math.sin(realMs * 0.015) * 0.14;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const done = i < state.connectedCount;
    const isNext = i === state.connectedCount;
    const r = isNext ? 30 * pulse : 24;

    if (isNext) {
      fx.lineStyle(3, 0xfef08a, 0.9).strokeCircle(node.x, node.y, r + 9);
    }
    fx.fillStyle(done ? 0xf59e0b : isNext ? node.color : 0x1e293b, done ? 0.92 : 0.8)
      .fillCircle(node.x, node.y, r);
    fx.lineStyle(2.2, done ? 0xffffff : node.color, 0.95).strokeCircle(node.x, node.y, r);

    const lbl = nodeLabels[i];
    if (lbl) {
      lbl.setVisible(true)
        .setPosition(node.x, node.y)
        .setText(`${i + 1}.${node.sealChar}`)
        .setColor(done ? '#09090b' : isNext ? '#ffffff' : '#cbd5e1')
        .setScale(isNext ? 1.12 : 1);
    }
  }
}

/**
 * 繪製「五行天雷焚婚陣」全螢幕爆發光柱與八卦法陣。
 */
export function drawUltimateExplosion(
  fx: Phaser.GameObjects.Graphics,
  burst: UltimateExplosionFx,
  now: number,
): boolean {
  const progress = (now - burst.born) / burst.duration;
  if (progress >= 1) return true;
  const fade = 1 - progress;
  const cx = 650;
  const cy = 540;

  if (burst.fullPower) {
    fx.fillStyle(0xfef08a, 0.24 * fade).fillRect(0, 0, 1280, 720);
    // 地面展開巨型八卦金陣
    fx.lineStyle(4 * fade, 0xfacc15, fade).strokeEllipse(cx, cy, 420 + progress * 160, 120 + progress * 40);
    fx.lineStyle(2.5 * fade, 0x38bdf8, fade * 0.9).strokeEllipse(cx, cy, 310 + progress * 120, 88 + progress * 30);
    // 五道屬性天雷光柱齊轟鬼新娘
    const colors = [0xf97316, 0xfacc15, 0x34d399, 0xa855f7, 0x38bdf8];
    for (let i = 0; i < 5; i++) {
      const px = cx - 120 + i * 60 + Math.sin(progress * 10 + i) * 8;
      const w = (26 - progress * 14);
      fx.fillStyle(colors[i], 0.48 * fade).fillRect(px - w / 2, 0, w, 620);
      fx.fillStyle(0xffffff, 0.65 * fade).fillRect(px - w * 0.22, 0, w * 0.44, 620);
    }
  } else {
    // 殘印三才震擊
    fx.lineStyle(5 * fade, 0x38bdf8, fade).strokeCircle(cx, 380, 70 + progress * 340);
  }
  return false;
}
