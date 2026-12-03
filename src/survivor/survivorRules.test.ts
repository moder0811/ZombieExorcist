// 陰界倖存戰原型規則測試（docs/25 的完成條件 1–3）。
import { describe, expect, it } from 'vitest';
import {
  ambushSpots, atExit, createZombie, joystickVector, keyboardVector, moveInRoom, nearestKnot, pickTarget, room, stepZombie, survivorTuning,
} from './survivorRules';

const r = survivorTuning.playerRadius;

describe('移動與房間邊界', () => {
  it('不管往哪裡推，角色都走不出地板', () => {
    let p = { ...room.playerStart };
    for (let i = 0; i < 200; i++) p = moveInRoom(p, { x: -50, y: 50 }, r);
    expect(p.x).toBe(room.floor.x + r);
    expect(p.y).toBe(room.floor.y + room.floor.h - r);
  });

  it('撞到棺材會停在邊上；斜著撞會沿邊滑過去', () => {
    const box = room.obstacles[0];
    const left = { x: box.x - r - 1, y: box.y + box.h / 2 };
    const pushed = moveInRoom(left, { x: 20, y: 0 }, r);
    expect(pushed.x).toBe(left.x);
    const slid = moveInRoom(left, { x: 20, y: 10 }, r);
    expect(slid.x).toBe(left.x);
    expect(slid.y).toBe(left.y + 10);
  });
});

describe('操作', () => {
  // 2026-12-04 規則改變：全速距離 70 → 40 px（使用者用滑鼠拖曳覺得遲緩）。
  // [舊代碼備查 2026-12-04] 舊版斷言「拖 40 px 為半速」：(40−10)/(70−10)=0.5；新規則下拖 40 px 已是全速，半速點改為 25 px。
  it('浮動搖桿：死區內不動，拉滿 40 px 全速，方向正確', () => {
    expect(joystickVector({ x: 0, y: 0 }, { x: 8, y: 0 })).toEqual({ x: 0, y: 0 });
    const full = joystickVector({ x: 100, y: 100 }, { x: 100, y: 300 });
    expect(full.x).toBeCloseTo(0);
    expect(full.y).toBeCloseTo(1);
    expect(Math.hypot(...Object.values(joystickVector({ x: 0, y: 0 }, { x: 25, y: 0 })))).toBeCloseTo(0.5);
    expect(Math.hypot(...Object.values(joystickVector({ x: 0, y: 0 }, { x: 40, y: 0 })))).toBeCloseTo(1);
  });

  it('鍵盤斜走不會比直走快', () => {
    const v = keyboardVector({ up: true, down: false, left: false, right: true });
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(1);
  });
});

describe('跳屍', () => {
  it('休息 → 蹲 → 空中 → 落地，落點是起跳當下玩家的方向、最遠 130 px', () => {
    const z = createZombie(1, { x: 300, y: 600 }, 0);
    const player = { x: 900, y: 600 };
    const { restMs, crouchMs, airMs, distance } = survivorTuning.hop;
    stepZombie(z, player, restMs);
    expect(z.phase).toBe('crouch');
    stepZombie(z, player, restMs + crouchMs);
    expect(z.phase).toBe('air');
    expect(z.to.x).toBeCloseTo(300 + distance);
    // 起跳後玩家走開，落點不會跟著改：這就是「看到蹲下就躲」的空間。
    expect(stepZombie(z, { x: 300, y: 200 }, restMs + crouchMs + airMs)).toBe('landed');
    expect(z.pos.x).toBeCloseTo(300 + distance);
  });

  it('正前方被棺材擋住時會斜跳繞路，不會卡在原地', () => {
    const box = room.obstacles[0];
    const z = createZombie(1, { x: box.x - 30, y: box.y + box.h / 2 }, 0);
    const player = { x: box.x + box.w + 200, y: box.y + box.h / 2 };
    stepZombie(z, player, 1000);
    stepZombie(z, player, 2000);
    expect(Math.hypot(z.to.x - z.pos.x, z.to.y - z.pos.y)).toBeGreaterThan(survivorTuning.hop.distance * 0.6);
  });

  it('玩家就在旁邊時只跳到玩家位置，不會跳過頭', () => {
    const z = createZombie(1, { x: 600, y: 600 }, 0);
    stepZombie(z, { x: 650, y: 600 }, 1000);
    stepZombie(z, { x: 650, y: 600 }, 2000);
    expect(z.to.x).toBeCloseTo(650);
  });
});

// 紅線分三結（docs/25 第 2 題 C）。這段測試在本次原型中寫成、尚未提交過，隨規則一起從單一紅線改寫成三個結。
describe('自動擲符與紅線結', () => {
  const full = () => room.knots.map(() => survivorTuning.knotHp);
  const k0 = room.knots[0];
  const nearK0 = { x: k0.x + 60, y: k0.y + 90 };
  const zombieCloser = [createZombie(7, { x: nearK0.x + 30, y: nearK0.y + 20 }, 0)];

  it('三個結都在地板上、彼此相隔夠遠（逼玩家跑圖）', () => {
    expect(room.knots).toHaveLength(3);
    for (const k of room.knots) {
      expect(k.x).toBeGreaterThan(room.floor.x);
      expect(k.x).toBeLessThan(room.floor.x + room.floor.w);
      expect(k.y).toBeGreaterThan(room.floor.y);
      expect(k.y).toBeLessThan(room.floor.y + room.floor.h);
    }
    for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) {
      expect(Math.hypot(room.knots[a].x - room.knots[b].x, room.knots[a].y - room.knots[b].y)).toBeGreaterThan(500);
    }
  });

  it('對照組 auto：殭屍比結近，結就被搶走（docs/24 第 3 步要避免的狀況）', () => {
    expect(pickTarget(nearK0, zombieCloser, full(), 'auto', 0, 0)).toEqual({ kind: 'zombie', id: 7 });
  });

  it('near（預設）：走到某個結 170 px 內，自動改打那個結', () => {
    expect(pickTarget(nearK0, zombieCloser, full(), 'near', 0, 0)).toEqual({ kind: 'knot', index: 0 });
    const far = { x: k0.x + 300, y: k0.y + 200 };
    expect(pickTarget(far, [createZombie(7, { x: far.x + 30, y: far.y }, 0)], full(), 'near', 0, 0))
      .toEqual({ kind: 'zombie', id: 7 });
  });

  it('button：鎖定期間打最近的結，鎖定過了就回到打殭屍', () => {
    expect(pickTarget(nearK0, zombieCloser, full(), 'button', 1000, 2500)).toEqual({ kind: 'knot', index: 0 });
    expect(pickTarget(nearK0, zombieCloser, full(), 'button', 3000, 2500)).toEqual({ kind: 'zombie', id: 7 });
  });

  it('斷掉的結不再是目標，也不算「靠近」', () => {
    const knots = full();
    knots[0] = 0;
    expect(pickTarget(nearK0, [], knots, 'near', 0, 0)).toBeUndefined();
    expect(nearestKnot(nearK0, knots, survivorTuning.lineButtonRange)).toBeUndefined();
    expect(nearestKnot(nearK0, full(), survivorTuning.lineButtonRange)).toBe(0);
  });

  it('三個結全斷才能出門；斷兩個還不行', () => {
    const door = { x: room.exit.x, y: room.floor.y + r };
    expect(atExit(door, full())).toBe(false);
    expect(atExit(door, [0, 0, 1])).toBe(false);
    expect(atExit(door, [0, 0, 0])).toBe(true);
    expect(atExit(room.playerStart, [0, 0, 0])).toBe(false);
  });

  it('射程外的殭屍不會被選', () => {
    const z = [createZombie(1, { x: room.playerStart.x - 600, y: room.playerStart.y }, 0)];
    expect(pickTarget(room.playerStart, z, full(), 'near', 0, 0)).toBeUndefined();
  });
});

describe('斷結伏兵', () => {
  const { count, radius } = survivorTuning.ambush;
  const inFloor = (p: { x: number; y: number }) =>
    p.x >= room.floor.x && p.x <= room.floor.x + room.floor.w && p.y >= room.floor.y && p.y <= room.floor.y + room.floor.h;
  const onCoffin = (p: { x: number; y: number }) =>
    room.obstacles.some((o) => p.x > o.x && p.x < o.x + o.w && p.y > o.y && p.y < o.y + o.h);

  it('房間中央：3 隻平均圍在玩家周圍', () => {
    const spots = ambushSpots(room.playerStart, count, radius);
    expect(spots).toHaveLength(count);
    // 靠牆那一隻會被夾回地板內，所以距離在半徑的 0.7–1 倍之間，不一定剛好等於半徑。
    for (const p of spots) {
      const d = Math.hypot(p.x - room.playerStart.x, p.y - room.playerStart.y);
      expect(d).toBeGreaterThanOrEqual(radius * 0.7);
      expect(d).toBeLessThanOrEqual(radius + 0.001);
    }
  });

  it('在每個結旁邊斷結（貼牆角）：伏兵都在地板內、不壓棺材、不貼臉', () => {
    for (const k of room.knots) {
      const player = { x: k.x + 60, y: k.y + 90 };
      for (const a of [0, 1.1, 2.2, 3.3]) {
        const spots = ambushSpots(player, count, radius, a);
        expect(spots.length).toBeGreaterThanOrEqual(2);
        for (const p of spots) {
          expect(inFloor(p)).toBe(true);
          expect(onCoffin(p)).toBe(false);
          expect(Math.hypot(p.x - player.x, p.y - player.y)).toBeGreaterThanOrEqual(radius * 0.7);
        }
      }
    }
  });
});
