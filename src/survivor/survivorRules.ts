// 陰界倖存戰原型：單房間規則（docs/24 交接、docs/25 Claude 回覆）。
// 比喻：像《吸血鬼倖存者》縮成一個房間——玩家只管走位，攻擊自動發射；差別是這裡要「破開出口的紅線」才算過關。
// 本檔只放純資料與純函式，不碰 Phaser，方便單元測試。所有數值都是試玩假設，見 survivorTuning 的註解。
// 自學關鍵字：AABB 碰撞、軸分離移動（axis-separated movement）、虛擬搖桿（floating joystick）、有限狀態機（FSM）。

export type Vec = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };

/**
 * 房間配置（1280 × 720 畫面座標）。地板是可走範圍；棺材是擋路的障礙；出口在上牆正中，被紅線封住。
 * 畫面做成「俯視略帶角度」：牆只畫上緣與正面，所以地板上緣（y = 170）就是可走範圍的頂端。
 */
export const room = {
  width: 1280,
  height: 720,
  floor: { x: 110, y: 170, w: 1060, h: 500 } as Rect,
  obstacles: [
    { x: 300, y: 300, w: 120, h: 54 },
    { x: 860, y: 300, w: 120, h: 54 },
    { x: 560, y: 470, w: 160, h: 54 },
  ] as Rect[],
  /** 出口中心（紅線所在處），以及走進去算「出門」的判定半徑。 */
  exit: { x: 640, y: 178, width: 130 },
  // [舊代碼備查 2026-12-04] playerStart: { x: 640, y: 600 }、spawns 在四角。
  // 改成「紅線分三結」（docs/25 第 2 題 C）：玩家從房間中央出發；三個結在左上、右上、下方中央，要繞一圈才打得完；
  // 殭屍改從四邊中段附近出生，不會一出生就疊在結上。
  playerStart: { x: 640, y: 410 } as Vec,
  /** 三個紅線結的位置。每個結牽一條紅線到出口，玩家順著線就找得到。 */
  knots: [{ x: 175, y: 235 }, { x: 1105, y: 235 }, { x: 640, y: 635 }] as Vec[],
  /** 殭屍出生點：離玩家最遠的那幾個優先。 */
  spawns: [
    { x: 170, y: 620 }, { x: 1110, y: 620 }, { x: 420, y: 215 }, { x: 860, y: 215 },
  ] as Vec[],
};

/**
 * 試玩假設（全部待製作者試玩後調整）。
 * - 移動：320 px/s，約 3.3 秒橫越地板，是跳屍平均速度的 2.1 倍。
 *   [舊代碼備查 2026-12-04] 260 px/s（約 4.1 秒橫越）：跳屍提速到約 155 px/s 後，鍵盤試玩覺得遲緩。
 * - 搖桿：手指或滑鼠按下處為圓心，拉 40 px 達全速，10 px 內不動（避免手抖就亂走）。
 *   [舊代碼備查 2026-12-04] 拉 70 px 才全速：滑鼠隨手拖 20 px 只有 17% 速度，試玩覺得遲緩。
 * - 自動擲符：每 0.55 秒一張，射程 460 px，追蹤目標；殭屍 2 下死。
 * - 跳屍：停 0.4 秒 → 蹲（預告）0.28 秒 → 空中 0.42 秒，一跳最遠 170 px（平均約 155 px/s）。落地時 30 px 內被壓到扣 10。
 *   [舊代碼備查 2026-12-04] 停 0.65 秒、一跳 130 px（約 96 px/s）：道士 260 px/s 邊走邊打，殭屍追不上，實測 0 受擊。
 * - 斷結伏兵（docs/25 殭屍壓力第 1 題 C）：每斷一個結，在玩家周圍 260 px 冒出 3 隻，不受同屏上限限制。
 * - 受擊後 0.7 秒無敵，避免同一隻連續壓兩次。
 * - 生怪：開場 3 隻，之後每 4 秒補 1 隻，同屏最多 5 隻。
 * - 紅線：分三個結，各 4 下（共 12 下，約 6.6 秒的擲符量，加上跑圖約 12 秒）。三種選結方式見 LineMode。
 *   [舊代碼備查 2026-12-04] 舊版只有出口一條紅線、5 下斷開；實測 4 秒就出門、0 受擊，沒有壓力。
 */
export const survivorTuning = {
  // [舊代碼備查 2026-12-04] playerSpeed: 260,
  playerSpeed: 320,
  playerRadius: 16,
  playerHp: 100,
  // [舊代碼備查 2026-12-04] joystickRadius: 70,
  joystickRadius: 40,
  joystickDeadZone: 10,
  fireIntervalMs: 550,
  fireRange: 460,
  talismanSpeed: 950,
  talismanHitRadius: 24,
  zombieHp: 2,
  zombieRadius: 18,
  // [舊代碼備查 2026-12-04] hop: { restMs: 650, crouchMs: 280, airMs: 420, distance: 130, height: 46 },
  hop: { restMs: 400, crouchMs: 280, airMs: 420, distance: 170, height: 46 },
  contactRadius: 30,
  contactDamage: 10,
  invulnMs: 700,
  startZombies: 3,
  spawnEveryMs: 4000,
  maxZombies: 5,
  // [舊代碼備查 2026-12-04] lineHp: 5,（出口一條線）
  knotHp: 4,
  /** 「走近優先」：玩家離某個結這麼近時，自動擲符改打那個結。 */
  linePriorityRange: 170,
  /** 「按鈕鎖定」：離紅線這麼近時出現「斷開紅線」鈕，按下後鎖定紅線 lineLockMs。 */
  lineButtonRange: 230,
  lineLockMs: 1500,
  /** 斷結伏兵：隻數、離玩家多遠冒出來（夠遠才不會貼臉，至少要跳兩下才碰得到）。 */
  ambush: { count: 3, radius: 260 },
};

/**
 * 紅線的選線方式（docs/24 第 3 步要比較的三種）：
 * - near：走近優先。離紅線夠近，自動擲符就改打紅線（只靠走位，手機最省事）。預設。
 * - auto：紅線只是另一個目標，跟殭屍比遠近。用來重現「被最近的殭屍搶走」的問題，當對照組。
 * - button：靠近時出現按鈕，按了鎖定紅線一段時間（最明確，但要多一根手指）。
 */
export type LineMode = 'near' | 'auto' | 'button';
export const lineModes: LineMode[] = ['near', 'auto', 'button'];

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);

/** 圓（以正方形近似）是否和矩形重疊。r 是半邊長。 */
function overlaps(p: Vec, r: number, box: Rect) {
  return p.x + r > box.x && p.x - r < box.x + box.w && p.y + r > box.y && p.y - r < box.y + box.h;
}

/**
 * 移動並處理碰撞：先動 x、撞到就退回；再動 y、撞到就退回（軸分離移動）。
 * 好處：斜著撞到棺材時會沿著邊滑過去，而不是整個卡住。最後夾在地板內，所以永遠走不出房間。
 * @param r 角色半徑（以正方形近似）。
 */
export function moveInRoom(pos: Vec, delta: Vec, r: number): Vec {
  const f = room.floor;
  let next = { x: clamp(pos.x + delta.x, f.x + r, f.x + f.w - r), y: pos.y };
  if (room.obstacles.some((o) => overlaps(next, r, o))) next = { x: pos.x, y: pos.y };
  const tryY = { x: next.x, y: clamp(pos.y + delta.y, f.y + r, f.y + f.h - r) };
  if (!room.obstacles.some((o) => overlaps(tryY, r, o))) next = tryY;
  return next;
}

/**
 * 浮動虛擬搖桿：手指按下的位置當圓心，拖曳方向就是移動方向。
 * 回傳長度 0–1 的向量：死區內為 0，拉滿 joystickRadius 為 1。
 * 為什麼用浮動而不是固定在角落：攻擊是自動的，整個畫面都能當搖桿，單手哪裡按都行。
 */
export function joystickVector(start: Vec, current: Vec): Vec {
  const dx = current.x - start.x;
  const dy = current.y - start.y;
  const len = Math.hypot(dx, dy);
  const { joystickDeadZone: dead, joystickRadius: max } = survivorTuning;
  if (len <= dead) return { x: 0, y: 0 };
  const mag = Math.min(1, (len - dead) / (max - dead));
  return { x: (dx / len) * mag, y: (dy / len) * mag };
}

/** 鍵盤方向（WASD 或方向鍵）轉成長度 ≤ 1 的向量；斜走不會比直走快。 */
export function keyboardVector(keys: { up: boolean; down: boolean; left: boolean; right: boolean }): Vec {
  const x = Number(keys.right) - Number(keys.left);
  const y = Number(keys.down) - Number(keys.up);
  const len = Math.hypot(x, y);
  return len ? { x: x / len, y: y / len } : { x: 0, y: 0 };
}

export type HopPhase = 'rest' | 'crouch' | 'air';
export type Zombie = { id: number; pos: Vec; from: Vec; to: Vec; phase: HopPhase; phaseAt: number; hp: number };

/** 新建一隻跳屍，先站著休息；phaseAt 錯開一點，免得整群同步跳。 */
export function createZombie(id: number, at: Vec, now: number, offsetMs = 0): Zombie {
  return { id, pos: { ...at }, from: { ...at }, to: { ...at }, phase: 'rest', phaseAt: now + offsetMs, hp: survivorTuning.zombieHp };
}

/**
 * 推進一隻跳屍的狀態機：休息 → 蹲（預告）→ 空中 → 落地回到休息。
 * 起跳那一刻才鎖定落點（玩家當下的位置，最遠 hop.distance），所以玩家看到蹲下就走開，就能躲掉。
 * @returns 'landed' 表示這一步剛落地（呼叫端據此判定壓到玩家、播落地震波）。
 */
export function stepZombie(z: Zombie, player: Vec, now: number): 'landed' | undefined {
  const hop = survivorTuning.hop;
  if (z.phase === 'rest' && now - z.phaseAt >= hop.restMs) {
    z.phase = 'crouch';
    z.phaseAt = now;
  } else if (z.phase === 'crouch' && now - z.phaseAt >= hop.crouchMs) {
    const d = dist(z.pos, player);
    const reach = Math.min(hop.distance, d);
    const dir = d > 0 ? { x: (player.x - z.pos.x) / d, y: (player.y - z.pos.y) / d } : { x: 0, y: 0 };
    z.from = { ...z.pos };
    // 被棺材擋住時繞路：依序試正前方、偏 ±45°、±90°，取第一個能跳出六成距離的方向。
    // （瀏覽器實測：只跳正前方的話，殭屍會卡在棺材後面原地蹦。）
    z.to = moveInRoom(z.pos, { x: dir.x * reach, y: dir.y * reach }, survivorTuning.zombieRadius);
    for (const turn of [Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2]) {
      if (dist(z.to, z.pos) >= reach * 0.6) break;
      const c = Math.cos(turn);
      const sn = Math.sin(turn);
      const d2 = { x: dir.x * c - dir.y * sn, y: dir.x * sn + dir.y * c };
      z.to = moveInRoom(z.pos, { x: d2.x * reach, y: d2.y * reach }, survivorTuning.zombieRadius);
    }
    z.phase = 'air';
    z.phaseAt = now;
  } else if (z.phase === 'air') {
    const t = Math.min(1, (now - z.phaseAt) / hop.airMs);
    z.pos = { x: z.from.x + (z.to.x - z.from.x) * t, y: z.from.y + (z.to.y - z.from.y) * t };
    if (t >= 1) {
      z.phase = 'rest';
      z.phaseAt = now;
      return 'landed';
    }
  }
  return undefined;
}

/** 空中高度（只用來畫，判定一律看地面位置）：拋物線 4h·t(1−t)。 */
export function hopHeight(z: Zombie, now: number) {
  if (z.phase !== 'air') return 0;
  const t = Math.min(1, (now - z.phaseAt) / survivorTuning.hop.airMs);
  return 4 * survivorTuning.hop.height * t * (1 - t);
}

// [舊代碼備查 2026-12-04] export type Target = { kind: 'zombie'; id: number } | { kind: 'line' };（只有一條線，不需要編號）
export type Target = { kind: 'zombie'; id: number } | { kind: 'knot'; index: number };

/** 範圍內最近、還沒斷的結；沒有就回傳 undefined。knots 是每個結剩下的耐打度。 */
export function nearestKnot(player: Vec, knots: number[], range: number): number | undefined {
  let best: number | undefined;
  let bestD = Infinity;
  knots.forEach((hp, i) => {
    const d = dist(player, room.knots[i]);
    if (hp > 0 && d <= range && d < bestD) { bestD = d; best = i; }
  });
  return best;
}

/**
 * 自動擲符要打誰。射程外的不算；斷掉的結不算。
 * [舊代碼備查 2026-12-04] 舊版第三個參數是單一 lineHp、紅線只在出口一個點，回傳 { kind: 'line' }；
 * 改成三個結後換成 knots 陣列，並回傳要打第幾個結。三種選法的規則不變，只是「紅線」換成「最近的結」。
 * @param knots 每個結剩下的耐打度。@param lockedUntil 「按鈕鎖定」模式下，鎖定紅線到哪個時間點。
 */
export function pickTarget(
  player: Vec, zombies: Zombie[], knots: number[], mode: LineMode, now: number, lockedUntil: number,
): Target | undefined {
  const range = survivorTuning.fireRange;
  if (mode === 'near') {
    const k = nearestKnot(player, knots, survivorTuning.linePriorityRange);
    if (k !== undefined) return { kind: 'knot', index: k };
  }
  if (mode === 'button' && now < lockedUntil) {
    const k = nearestKnot(player, knots, range);
    if (k !== undefined) return { kind: 'knot', index: k };
  }
  let best: Target | undefined;
  let bestD = Infinity;
  for (const z of zombies) {
    const d = dist(player, z.pos);
    if (z.hp > 0 && d <= range && d < bestD) { bestD = d; best = { kind: 'zombie', id: z.id }; }
  }
  // 對照組 auto：結和殭屍一起比遠近（這就是「選線被最近的殭屍搶走」的原因）。
  if (mode === 'auto') {
    const k = nearestKnot(player, knots, range);
    if (k !== undefined && dist(player, room.knots[k]) < bestD) return { kind: 'knot', index: k };
  }
  return best;
}

// [舊代碼備查 2026-12-04] nearLine(player, lineHp, range)：判斷玩家是否在出口紅線附近。
// 三個結之後改用 nearestKnot(player, knots, range) !== undefined，一個函式同時回答「近不近」和「哪一個」。

/** 三個結全斷之後，玩家走進出口範圍就算出門。出口判定是上牆正中、寬 exit.width 的一段，往下 40 px。 */
export function atExit(player: Vec, knots: number[]) {
  // [舊代碼備查 2026-12-04] return lineHp <= 0 && …（單一紅線）
  return knots.every((hp) => hp <= 0) && Math.abs(player.x - room.exit.x) <= room.exit.width / 2 && player.y <= room.floor.y + 40;
}

/**
 * 斷結伏兵的出生點：以玩家為圓心、半徑 radius，平均分 count 個方向（3 隻就是每 120° 一隻）。
 * 某個方向撞牆或棺材時，夾回地板內再檢查；離玩家太近（不到半徑的 0.7 倍）或壓在棺材上，就把方向轉 30° 再試，最多轉一圈。
 * 為什麼平均分方向：伏兵從三面包過來，玩家得選一個缺口突圍，而不是單純往反方向跑。
 * @param firstAngle 第一隻的方向（弧度），由呼叫端決定，方便測試與讓每次伏兵的缺口不一樣。
 */
export function ambushSpots(player: Vec, count: number, radius: number, firstAngle = 0): Vec[] {
  const f = room.floor;
  const r = survivorTuning.zombieRadius;
  const spots: Vec[] = [];
  for (let i = 0; i < count; i++) {
    for (let turn = 0; turn < 12; turn++) {
      const a = firstAngle + (i * Math.PI * 2) / count + (turn * Math.PI) / 6;
      const p = {
        x: clamp(player.x + Math.cos(a) * radius, f.x + r, f.x + f.w - r),
        y: clamp(player.y + Math.sin(a) * radius, f.y + r, f.y + f.h - r),
      };
      const ok = dist(p, player) >= radius * 0.7 && !room.obstacles.some((o) => overlaps(p, r, o))
        && spots.every((q) => dist(p, q) >= r * 3);
      if (ok) { spots.push(p); break; }
    }
  }
  return spots;
}
