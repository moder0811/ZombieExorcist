// 陰界倖存戰原型：色塊測試房（docs/24 第 1–3 步，docs/25 為 Claude 回覆）。
// 場景用 Graphics 畫色塊；道士與跳屍用 Codex 交付的 32 × 48 像素站姿（docs/24〈已交付的站姿試作〉），
// 以 2 倍整數放大、鄰近取樣（像素保持方塊邊緣）。圖檔讀不到時退回色塊，測試不中斷。
// 逐格跑步與起跳／滯空／落地圖由 Codex 補，到了再換成動畫；目前用「壓扁、抬高、閃框」表現跳屍三個狀態。
// 操作：鍵盤 WASD／方向鍵移動；手機在畫面任意處按住拖曳（浮動搖桿）。攻擊全自動。
// 測試用切換：[1][2][3] 或點右上角標籤，切換紅線選法（走近優先／對照組自動／按鈕鎖定）；[R] 重來。
import Phaser from 'phaser';
import {
  atExit, coffinExit, createZombie, hopHeight, joystickVector, keyboardVector, lineModes, moveInRoom, nearestKnot, pickTarget, room,
  stepZombie, survivorTuning as T, type LineMode, type Target, type Vec, type Zombie,
} from './survivorRules';
import { facingOf, jiangshiFrame, taoistFrame, type Facing } from './survivorAnim';

/**
 * 從鬼新娘戰被拖進來時帶的資料（scene.launch 的第二個參數）。沒有這份資料就是 survivor.html 的獨立測試房。
 * hp／maxHp 用喜堂的氣血單位（新手 250、挑戰 150），出來時把剩下的氣血交回去。
 */
export type SurvivorTheme = 'bride' | 'puppet';
export type SurvivorEntry = { hp: number; maxHp: number; theme?: SurvivorTheme; onExit: (result: { win: boolean; hp: number }) => void };

/** 嵌入模式下，勝負字幕停留多久才回喜堂。 */
const exitDelayMs = 1600;

type Talisman = { pos: Vec; vel: Vec; target: Target; born: number };
type Ring = { x: number; y: number; at: number; color: number };
type Hud = { box: Phaser.Geom.Rectangle; label: string };

const W = room.width;
const H = room.height;
const modeNames: Record<LineMode, string> = { near: '走近優先', auto: '對照組：自動', button: '按鈕鎖定' };

export class SurvivorScene extends Phaser.Scene {
  private g!: Phaser.GameObjects.Graphics;
  private ui!: Phaser.GameObjects.Graphics;
  /** 疊在角色上面的特效層（符咒、命中圈）。 */
  private top!: Phaser.GameObjects.Graphics;
  /** 像素站姿圖層；沒有圖時為 undefined，改畫色塊。殭屍圖依 id 對應，死了就銷毀。 */
  private playerSprite?: Phaser.GameObjects.Image;
  private zombieSprites = new Map<number, Phaser.GameObjects.Image>();
  private useSprites = false;
  private coffinSeals: Phaser.GameObjects.Text[][] = [];
  private texts: Record<'hp' | 'line' | 'mode' | 'hint' | 'button' | 'result' | 'help' | 'float', Phaser.GameObjects.Text> =
    {} as never;
  private keys!: Record<'up' | 'down' | 'left' | 'right' | 'w' | 'a' | 's' | 'd', Phaser.Input.Keyboard.Key>;

  private now = 0;
  private player: Vec = { ...room.playerStart };
  private facing: Vec = { x: 0, y: -1 };
  /** 像素圖的朝向、是否在移動、累計跑步時間（決定跑步格）。 */
  private face: Facing = 'down';
  private moving = false;
  private runMs = 0;
  private hp = T.playerHp;
  private maxHp = T.playerHp;
  /** 從喜堂／紙紮坊進來時的資料；undefined 代表獨立測試房。 */
  private entry?: SurvivorEntry;
  private theme: SurvivorTheme = 'bride';
  /** 嵌入模式：已經把結果交回喜堂了（避免重複呼叫）。 */
  private exited = false;
  private hurtAt = -10000;
  private hits = 0;
  private zombies: Zombie[] = [];
  private coffinGraphics: Phaser.GameObjects.Graphics[] = [];
  private awakenings: { coffin: number; opensAt: number; zombie: Zombie }[] = [];
  private nextId = 1;
  private spawnAt = 0;
  private talismans: Talisman[] = [];
  private nextFire = 0;
  private rings: Ring[] = [];
  // [舊代碼備查 2026-12-04] private lineHp = T.lineHp; private lineHitAt = -10000;（出口一條線）
  // 紅線分三結（docs/25 第 2 題 C）：每個結各自的耐打度與最後被打中的時間（被打中時抖一下）。
  private knots = room.knots.map(() => T.knotHp);
  private knotHitAt = room.knots.map(() => -10000);
  private lockedUntil = 0;
  private mode: LineMode = 'near';
  private result?: { win: boolean; at: number };
  private floatText?: { text: string; at: number };
  /** 浮動搖桿：哪一根手指、從哪裡按下、目前拖到哪。 */
  private stick?: { id: number; start: Vec; cur: Vec };
  private modeChip: Hud = { box: new Phaser.Geom.Rectangle(W - 250, 18, 232, 40), label: '' };
  private lineButton: Hud = { box: new Phaser.Geom.Rectangle(W - 230, H - 150, 190, 110), label: '斷開紅線' };

  constructor() {
    super('survivor');
  }

  /** Phaser 在 create() 之前呼叫；scene.launch 傳進來的資料在這裡收。獨立測試頁沒有資料，data 是空物件。 */
  init(data?: Partial<SurvivorEntry>) {
    this.entry = data && typeof data.onExit === 'function' ? data as SurvivorEntry : undefined;
    const urlTheme = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('stage') === 'puppet'
      ? 'puppet' : 'bride';
    this.theme = data?.theme ?? urlTheme;
    this.lineButton.label = this.theme === 'puppet' ? '鎖定線軸' : '斷開紅線';
    this.exited = false;
  }

  preload() {
    this.load.image('px-taoist', 'art/pixel-taoist-idle.png');
    this.load.image('px-jiangshi', 'art/pixel-jiangshi-idle.png');
    // 2026-12-04 Codex 交付的精靈圖表：每格 32 × 48、無間隔（docs/24〈已交付的移動動畫〉）。
    this.load.spritesheet('px-taoist-run', 'art/pixel-taoist-run.png', { frameWidth: 32, frameHeight: 48 });
    this.load.spritesheet('px-jiangshi-hop', 'art/pixel-jiangshi-hop.png', { frameWidth: 32, frameHeight: 48 });
  }

  create() {
    this.g = this.add.graphics();
    this.top = this.add.graphics().setDepth(5000);
    this.ui = this.add.graphics().setDepth(10000);
    // 角色與棺材依腳底 y 設 depth（下面的蓋住上面的）。棺材各自一個 Graphics，才能插在角色之間排序。
    this.coffinGraphics = room.obstacles.map((o) => this.add.graphics().setDepth(o.y + o.h));
    this.coffinSeals = this.theme === 'bride' ? room.obstacles.map((o) =>
      ['福', '壽'].map((glyph) => this.add.text(0, 0, glyph, {
        fontFamily: 'PMingLiU, "Microsoft JhengHei", serif',
        fontSize: '21px', fontStyle: 'bold', color: '#f6d47c', stroke: '#2d0c0d', strokeThickness: 2,
        resolution: 2,
      }).setOrigin(0.5).setDepth(o.y + o.h + 0.1))) : [];
    this.useSprites = this.textures.exists('px-taoist') && this.textures.exists('px-jiangshi');
    if (this.useSprites) {
      // 鄰近取樣：放大時不做模糊內插，像素維持方塊（只對這兩張圖設定，不影響文字）。
      for (const key of ['px-taoist', 'px-jiangshi', 'px-taoist-run', 'px-jiangshi-hop']) {
        if (this.textures.exists(key)) this.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
      }
      // 原點放在腳底：圖高 48、腳底下留 2 像素，所以 y 原點 = 46 / 48。
      this.playerSprite = this.add.image(0, 0, 'px-taoist').setOrigin(0.5, 46 / 48).setScale(2);
    }
    const font = { fontFamily: '"Microsoft JhengHei","PingFang TC",sans-serif', color: '#f1ead9' };
    this.texts.hp = this.add.text(28, 20, '', { ...font, fontSize: '22px' }).setDepth(10001);
    this.texts.line = this.add.text(W / 2, 22, '', { ...font, fontSize: '22px', color: '#ffb4a8' }).setOrigin(0.5, 0).setDepth(10001);
    this.texts.mode = this.add.text(this.modeChip.box.centerX, this.modeChip.box.centerY, '', { ...font, fontSize: '18px' })
      .setOrigin(0.5).setDepth(10001);
    this.texts.hint = this.add.text(0, 0, '斷開紅線', { ...font, fontSize: '20px', color: '#ffd0c4', stroke: '#2a0d0d', strokeThickness: 4 })
      .setOrigin(0.5).setDepth(10001);
    this.texts.button = this.add.text(this.lineButton.box.centerX, this.lineButton.box.centerY, '斷開紅線\n[E]',
      { ...font, fontSize: '24px', align: 'center', color: '#fff0e8' }).setOrigin(0.5).setDepth(10001);
    this.texts.result = this.add.text(W / 2, H / 2, '', { ...font, fontSize: '40px', align: 'center', stroke: '#000', strokeThickness: 6 })
      .setOrigin(0.5).setDepth(10002);
    this.texts.help = this.add.text(28, H - 34, 'WASD／方向鍵移動 · 手機按住任意處拖曳 · 攻擊自動 · [1][2][3] 換紅線選法 · [R] 重來',
      { ...font, fontSize: '15px', color: '#b9ad97' }).setDepth(10001);
    this.texts.float = this.add.text(0, 0, '', { ...font, fontSize: '26px', color: '#ffe0a2', stroke: '#421c23', strokeThickness: 5 })
      .setOrigin(0.5).setDepth(10002);

    const kb = this.input.keyboard!;
    const K = Phaser.Input.Keyboard.KeyCodes;
    this.keys = kb.addKeys({ up: K.UP, down: K.DOWN, left: K.LEFT, right: K.RIGHT, w: K.W, a: K.A, s: K.S, d: K.D }) as never;
    kb.on('keydown-E', () => this.pressLine());
    kb.on('keydown-SPACE', () => this.pressLine());
    // 測試用切換只在獨立測試房開放；從喜堂進來時固定「走近優先」、不能重來。
    if (!this.entry) {
      kb.on('keydown-ONE', () => this.setMode('near'));
      kb.on('keydown-TWO', () => this.setMode('auto'));
      kb.on('keydown-THREE', () => this.setMode('button'));
      kb.on('keydown-R', () => this.restart());
    } else {
      this.texts.help.setText('WASD／方向鍵移動 · 滑鼠或手指按住拖曳 · 攻擊自動 · 斬斷三個紅線結，從上方門口逃出');
    }

    // 多點觸控：搖桿只認第一根按下的手指；另一根手指可以同時按「斷開紅線」鈕。
    this.input.addPointer(2);
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.pointerDown(p));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (this.stick && p.id === this.stick.id) this.stick.cur = { x: p.x, y: p.y };
    });
    const release = (p: Phaser.Input.Pointer) => { if (this.stick && p.id === this.stick.id) this.stick = undefined; };
    this.input.on('pointerup', release);
    this.input.on('pointerupoutside', release);
    this.restart();
    // 給瀏覽器自動測試用（只在開發版）：可讀狀態、手動推進。
    if (import.meta.env.DEV) (window as unknown as { __survivor?: SurvivorScene }).__survivor = this;
  }

  /** 重開一局：所有狀態回到初始值。新增欄位時記得在這裡重設。 */
  private restart() {
    this.now = 0;
    this.player = { ...room.playerStart };
    // [舊代碼備查 2026-12-04] this.hp = T.playerHp;（只有獨立測試房，固定 100）
    this.maxHp = this.entry?.maxHp ?? T.playerHp;
    this.hp = this.entry?.hp ?? T.playerHp;
    this.mode = 'near';
    this.hurtAt = -10000;
    this.hits = 0;
    this.zombies = [];
    this.awakenings = [];
    this.zombieSprites.forEach((s) => s.destroy());
    this.zombieSprites.clear();
    this.talismans = [];
    this.rings = [];
    this.knots = room.knots.map(() => T.knotHp);
    this.knotHitAt = room.knots.map(() => -10000);
    this.lockedUntil = 0;
    this.result = undefined;
    const intro = this.theme === 'puppet' ? '紙紮絲獄 · 擊破三顆線軸，再走向出口'
      : '被拖入陰界——斬斷三個紅線結，從門口逃出！';
    this.floatText = this.entry ? { text: intro, at: 0 } : undefined;
    this.stick = undefined;
    this.nextFire = 400;
    for (let i = 0; i < T.startZombies; i++) this.spawn(i * 220);
    this.spawnAt = T.spawnEveryMs;
  }

  private setMode(mode: LineMode) {
    this.mode = mode;
    this.lockedUntil = 0;
  }

  /** 手指或滑鼠按下：先看是不是點到介面鈕，不是的話就當搖桿圓心。 */
  private pointerDown(p: Phaser.Input.Pointer) {
    if (this.result) { if (!this.entry) this.restart(); return; }
    if (!this.entry && this.modeChip.box.contains(p.x, p.y)) {
      this.setMode(lineModes[(lineModes.indexOf(this.mode) + 1) % lineModes.length]);
      return;
    }
    if (this.lineButtonVisible() && this.lineButton.box.contains(p.x, p.y)) { this.pressLine(); return; }
    if (!this.stick) this.stick = { id: p.id, start: { x: p.x, y: p.y }, cur: { x: p.x, y: p.y } };
  }

  private lineButtonVisible() {
    return this.mode === 'button' && !this.result && nearestKnot(this.player, this.knots, T.lineButtonRange) !== undefined;
  }

  /** 按鈕模式：按下後鎖定紅線一段時間。 */
  private pressLine() {
    if (this.lineButtonVisible()) this.lockedUntil = this.now + T.lineLockMs;
  }

  /** 斷結時讓三具棺材依序打開，各出一隻伏兵。 */
  private ambush(knotIndex: number) {
    room.obstacles.forEach((_, i) => this.queueCoffin((knotIndex + i) % room.obstacles.length, i * T.coffinStaggerMs));
  }

  /** 一般補怪優先使用空閒且離玩家遠的棺材。 */
  private spawn(offsetMs = 0) {
    const choices = room.obstacles.map((coffin, i) => {
      const exit = coffinExit(coffin);
      return { i, distance: Math.hypot(exit.x - this.player.x, exit.y - this.player.y) };
    }).sort((a, b) => b.distance - a.distance);
    const available = choices.find(({ i }) => !this.awakenings.some((entry) => entry.coffin === i));
    this.queueCoffin((available ?? choices[0]).i, offsetMs);
  }

  private queueCoffin(coffin: number, delayMs: number) {
    const opensAt = this.awakenings.reduce((soonest, entry) =>
      entry.coffin === coffin ? Math.max(soonest, entry.opensAt + T.coffinRiseMs + T.coffinStaggerMs) : soonest, this.now + delayMs);
    const zombie = createZombie(this.nextId++, coffinExit(room.obstacles[coffin]), opensAt + T.coffinRiseMs);
    this.awakenings.push({ coffin, opensAt, zombie });
  }

  update(_time: number, deltaMs: number) {
    const dt = Math.min(50, deltaMs);
    if (!this.result) this.tick(dt);
    else if (this.entry && !this.exited && this.now - this.result.at >= exitDelayMs) {
      // 嵌入模式：字幕停一下再回喜堂。先停掉自己，再通知喜堂恢復。
      this.exited = true;
      const { onExit } = this.entry;
      const result = { win: this.result.win, hp: this.hp };
      this.scene.stop();
      onExit(result);
      return;
    }
    if (this.result) this.now += dt; // 結果畫面也讓時間往前走，上面的延遲才算得到
    this.draw();
  }

  /** 一幀的遊戲邏輯：移動 → 跳屍 → 生怪 → 自動擲符 → 符咒飛行與命中 → 勝負。 */
  private tick(dt: number) {
    this.now += dt;
    const k = this.keys;
    const kv = keyboardVector({ up: k.up.isDown || k.w.isDown, down: k.down.isDown || k.s.isDown,
      left: k.left.isDown || k.a.isDown, right: k.right.isDown || k.d.isDown });
    const v = this.stick ? joystickVector(this.stick.start, this.stick.cur) : kv;
    if (v.x || v.y) this.facing = { ...v };
    this.face = facingOf(v, this.face);
    this.moving = !!(v.x || v.y);
    this.runMs = this.moving ? this.runMs + dt * Math.hypot(v.x, v.y) : 0;
    const step = (T.playerSpeed * dt) / 1000;
    this.player = moveInRoom(this.player, { x: v.x * step, y: v.y * step }, T.playerRadius);

    this.awakenings = this.awakenings.filter(({ opensAt, zombie }) => {
      if (this.now < opensAt + T.coffinRiseMs) return true;
      zombie.phaseAt = this.now;
      this.zombies.push(zombie);
      return false;
    });
    for (const z of this.zombies) {
      if (stepZombie(z, this.player, this.now) === 'landed') {
        this.rings.push({ x: z.pos.x, y: z.pos.y, at: this.now, color: 0xd9f99d });
        const d = Math.hypot(z.pos.x - this.player.x, z.pos.y - this.player.y);
        if (d <= T.contactRadius && this.now - this.hurtAt >= T.invulnMs) this.hurt();
      }
    }

    if (this.now >= this.spawnAt) {
      this.spawnAt = this.now + T.spawnEveryMs;
      if (this.zombies.length + this.awakenings.length < T.maxZombies) this.spawn();
    }

    if (this.now >= this.nextFire) {
      const target = pickTarget(this.player, this.zombies, this.knots, this.mode, this.now, this.lockedUntil);
      if (target) {
        this.nextFire = this.now + T.fireIntervalMs;
        const to = this.targetPos(target)!;
        const d = Math.hypot(to.x - this.player.x, to.y - this.player.y) || 1;
        this.talismans.push({ pos: { x: this.player.x, y: this.player.y - 20 }, born: this.now, target,
          vel: { x: ((to.x - this.player.x) / d) * T.talismanSpeed, y: ((to.y - this.player.y) / d) * T.talismanSpeed } });
      }
    }

    // 符咒追蹤目標：目標還在就每幀轉向它；目標沒了就直線飛，0.9 秒後消失。
    this.talismans = this.talismans.filter((t) => {
      const to = this.targetPos(t.target);
      if (to) {
        const d = Math.hypot(to.x - t.pos.x, to.y - t.pos.y) || 1;
        if (d <= T.talismanHitRadius) { this.landHit(t.target, to); return false; }
        t.vel = { x: ((to.x - t.pos.x) / d) * T.talismanSpeed, y: ((to.y - t.pos.y) / d) * T.talismanSpeed };
      }
      t.pos = { x: t.pos.x + (t.vel.x * dt) / 1000, y: t.pos.y + (t.vel.y * dt) / 1000 };
      return this.now - t.born < 900;
    });

    if (atExit(this.player, this.knots)) this.result = { win: true, at: this.now };
    if (this.hp <= 0) this.result = { win: false, at: this.now };
  }

  /** 目標此刻的位置；殭屍死了或結斷了回傳 undefined。結打的是結球中心（地面往上 18 px）。 */
  private targetPos(t: Target): Vec | undefined {
    // [舊代碼備查 2026-12-04] if (t.kind === 'line') return this.lineHp > 0 ? { x: room.exit.x, y: room.exit.y + 6 } : undefined;
    if (t.kind === 'knot') {
      const k = room.knots[t.index];
      return this.knots[t.index] > 0 ? { x: k.x, y: k.y - 18 } : undefined;
    }
    const z = this.zombies.find((zz) => zz.id === t.id);
    return z && z.hp > 0 ? { x: z.pos.x, y: z.pos.y - 22 - hopHeight(z, this.now) } : undefined;
  }

  /** 符咒命中：殭屍扣血（歸零就移除），紅線扣一段（斷了就開門）。 */
  private landHit(t: Target, at: Vec) {
    // [舊代碼備查 2026-12-04] 單一紅線：lineHp--，歸零時浮字「紅線斷了！出口開啟」。
    if (t.kind === 'knot') {
      if (this.knots[t.index] <= 0) return;
      this.knots[t.index]--;
      this.knotHitAt[t.index] = this.now;
      this.rings.push({ x: at.x, y: at.y, at: this.now, color: 0xff6b5b });
      if (this.knots[t.index] === 0) {
        const left = this.knots.filter((hp) => hp > 0).length;
        this.rings.push({ x: at.x, y: at.y, at: this.now + 80, color: 0xffffff });
        if (this.theme === 'puppet') {
          this.hp = Math.min(this.maxHp, this.hp + 10);
          this.floatText = { text: left ? `線軸已破 · 還有 ${left} 顆` : '三軸皆斷 · 出口開啟', at: this.now };
        } else {
          this.floatText = { text: left ? `斷了一結（還剩 ${left} 結）——有東西來了！` : '紅線全斷！出口開啟', at: this.now };
        }
        this.ambush(t.index);
      }
      return;
    }
    const z = this.zombies.find((zz) => zz.id === t.id);
    if (!z) return;
    z.hp--;
    this.rings.push({ x: at.x, y: at.y, at: this.now, color: z.hp > 0 ? 0xffe08a : 0xffffff });
    if (z.hp <= 0) {
      this.zombies = this.zombies.filter((zz) => zz !== z);
      this.zombieSprites.get(z.id)?.destroy();
      this.zombieSprites.delete(z.id);
    }
  }

  private hurt() {
    // [舊代碼備查 2026-12-04] this.hp = Math.max(0, this.hp - T.contactDamage);（固定扣 10，氣血上限 100）
    // 從喜堂進來時氣血上限是 250／150，按比例放大，讓「被壓一次扣一成」的手感和測試房一致。
    this.hp = Math.max(0, this.hp - T.contactDamage * (this.maxHp / T.playerHp));
    this.hurtAt = this.now;
    this.hits++;
    this.cameras.main.shake(140, 0.006);
  }

  // ---------- 繪製 ----------

  private draw() {
    const g = this.g.clear();
    const ui = this.ui.clear();
    const fx = this.top.clear();
    this.drawRoom(g);
    room.obstacles.forEach((coffin, i) => {
      const entry = this.awakenings.find((item) => item.coffin === i && this.now >= item.opensAt);
      const progress = entry ? (this.now - entry.opensAt) / T.coffinRiseMs : 0;
      const open = Math.sin(Math.PI * Phaser.Math.Clamp(progress, 0, 1)) ** 0.65;
      this.drawCoffin(this.coffinGraphics[i].clear(), coffin, open, this.coffinSeals[i]);
      if (!entry || progress < 0.18) return;
      const rise = (progress - 0.18) / 0.82;
      const y = Phaser.Math.Linear(coffin.y + coffin.h * 0.55, entry.zombie.pos.y, rise) - Math.sin(Math.PI * rise) * 29;
      this.drawZombie(this.coffinGraphics[i], entry.zombie, { y, opacity: Math.min(1, rise * 3), depth: coffin.y + coffin.h + 1 });
    });
    // [舊代碼備查 2026-12-04] 舊版把玩家、殭屍、棺材依 y 排序後全畫進同一個 Graphics。
    // 換成像素圖後，圖片和 Graphics 是不同物件，改用 depth = 腳底 y 讓 Phaser 排前後；棺材在 create() 各自一層。
    this.drawPlayer(g);
    for (const z of this.zombies) this.drawZombie(g, z);
    for (const t of this.talismans) {
      const a = Math.atan2(t.vel.y, t.vel.x);
      fx.lineStyle(3, 0xffd76b, 0.35).lineBetween(t.pos.x, t.pos.y, t.pos.x - Math.cos(a) * 26, t.pos.y - Math.sin(a) * 26);
      fx.fillStyle(0xffd76b, 1).fillRect(t.pos.x - 5, t.pos.y - 8, 10, 16);
      fx.fillStyle(0xb3261e, 1).fillRect(t.pos.x - 2, t.pos.y - 5, 4, 10);
    }
    this.rings = this.rings.filter((r) => {
      const age = (this.now - r.at) / 320;
      if (age >= 1) return false;
      if (age < 0) return true; // 排在稍後才出現的圈（例如斷結時延後 80 ms 的白圈），時間到了才畫
      fx.lineStyle(3 * (1 - age), r.color, 1 - age).strokeEllipse(r.x, r.y, 20 + age * 70, 10 + age * 35);
      return true;
    });
    this.drawHud(ui);
  }

  /** 房間：後牆（上緣＋正面）、地磚、出口與封印線結（支援鬼新娘喜堂／花娘紙紮絲獄雙主題）。 */
  private drawRoom(g: Phaser.GameObjects.Graphics) {
    const f = room.floor;
    const isPuppet = this.theme === 'puppet';
    g.fillStyle(isPuppet ? 0x0b0714 : 0x0c1213, 1).fillRect(0, 0, W, H);
    g.fillStyle(isPuppet ? 0x1e1330 : 0x2a2320, 1).fillRect(f.x - 30, 70, f.w + 60, 30);
    g.fillStyle(isPuppet ? 0x291a40 : 0x3b302a, 1).fillRect(f.x - 30, 100, f.w + 60, f.y - 100);
    g.fillStyle(isPuppet ? 0x160e26 : 0x1f2a28, 1).fillRect(f.x, f.y, f.w, f.h);
    g.lineStyle(1, isPuppet ? 0x322152 : 0x2b3a37, 1);
    for (let x = f.x; x <= f.x + f.w; x += 53) g.lineBetween(x, f.y, x, f.y + f.h);
    for (let y = f.y; y <= f.y + f.h; y += 50) g.lineBetween(f.x, y, f.x + f.w, y);
    g.lineStyle(4, isPuppet ? 0x4c1d95 : 0x0a0f0f, 1).strokeRect(f.x, f.y, f.w, f.h);
    // 出口：牆上一道門洞。還有結沒斷時門洞是暗色，全斷了透出青光。
    const ex = room.exit;
    const left = this.knots.filter((hp) => hp > 0).length;
    const open = left === 0;
    g.fillStyle(open ? 0x7ee0c8 : (isPuppet ? 0x180a26 : 0x1a0c0c), open ? 0.85 : 1).fillRect(ex.x - ex.width / 2, 104, ex.width, f.y - 104);
    if (open) {
      g.fillStyle(0x7ee0c8, 0.18 + Math.sin(this.now / 160) * 0.08).fillEllipse(ex.x, f.y + 18, ex.width * 1.3, 50);
      return;
    }
    const lineColor = isPuppet ? 0xa855f7 : 0xe23b3b;
    const cordColor = isPuppet ? 0x9333ea : 0xc42a2a;
    const outerKnot = isPuppet ? 0x4c1d95 : 0x7a1010;
    const rimColor = isPuppet ? 0xfacc15 : 0xffb0a0;
    for (let i = 0; i < left; i++) {
      const y = 124 + i * 13;
      g.lineStyle(3, lineColor, 1).beginPath().moveTo(ex.x - ex.width / 2, y);
      for (let s = 1; s <= 6; s++) g.lineTo(ex.x - ex.width / 2 + (ex.width * s) / 6, y + (s % 2 ? 7 : -3));
      g.strokePath();
    }
    const door = { x: ex.x, y: f.y - 6 };
    room.knots.forEach((k, i) => {
      if (this.knots[i] <= 0) return;
      const shake = this.now - this.knotHitAt[i] < 160 ? Math.sin(this.now / 12) * 5 : 0;
      const ball = { x: k.x + shake, y: k.y - 18 };
      const c = { x: (door.x + ball.x) / 2, y: Math.max(door.y, ball.y) + 60 };
      g.lineStyle(2.5, cordColor, 0.9).beginPath().moveTo(door.x, door.y);
      for (let s = 1; s <= 16; s++) {
        const t = s / 16;
        const u = 1 - t;
        g.lineTo(u * u * door.x + 2 * u * t * c.x + t * t * ball.x, u * u * door.y + 2 * u * t * c.y + t * t * ball.y);
      }
      g.strokePath();
      g.fillStyle(0x000000, 0.35).fillEllipse(k.x, k.y + 2, 34, 12);
      if (isPuppet) {
        g.fillStyle(outerKnot, 1).fillRect(ball.x - 11, ball.y - 13, 22, 26);
        g.fillStyle(lineColor, 1).fillRect(ball.x - 8, ball.y - 10, 16, 20);
        g.lineStyle(2, rimColor, 0.85);
        for (let row = -7; row <= 8; row += 5) {
          g.lineBetween(ball.x - 8, ball.y + row, ball.x + 8, ball.y + row - 4);
        }
        g.fillStyle(rimColor, 1).fillRect(ball.x - 16, ball.y - 16, 32, 5)
          .fillRect(ball.x - 16, ball.y + 11, 32, 5);
      } else {
        g.fillStyle(outerKnot, 1).fillCircle(ball.x, ball.y, 17);
        g.fillStyle(lineColor, 1).fillCircle(ball.x, ball.y, 11);
        g.lineStyle(2, rimColor, 0.9).strokeCircle(ball.x, ball.y, 17);
      }
      for (let p = 0; p < T.knotHp; p++) {
        g.fillStyle(p < this.knots[i] ? (isPuppet ? 0xfacc15 : 0xff6b5b) : 0x3a1414, 1).fillRect(ball.x - 19 + p * 10, ball.y - 32, 8, 5);
      }
    });
    g.fillStyle(lineColor, 1).fillCircle(door.x, door.y, 6);
  }

  /** 棺材／紙紮竹架（依關卡主題切換色調）。 */
  private drawCoffin(g: Phaser.GameObjects.Graphics, o: { x: number; y: number; w: number; h: number }, open: number,
    seals?: Phaser.GameObjects.Text[]) {
    g.fillStyle(0x000000, 0.3).fillEllipse(o.x + o.w / 2, o.y + o.h + 4, o.w * 1.1, 18);
    const lidY = o.y - 6 - Math.round(open * 28);
    if (!seals) {
      g.fillStyle(0x241338, 1).fillRect(o.x, o.y + o.h - 22, o.w, 22);
      g.fillStyle(0x140b24, 1).fillRect(o.x, o.y - 6, o.w, o.h - 16);
      g.fillStyle(0x8f64c6, open * 0.48).fillRect(o.x + 8, o.y + 4, o.w - 16, o.h - 28);
      g.fillStyle(0x3b1f5e, 1).fillRect(o.x, lidY, o.w, o.h - 16);
      g.lineStyle(2, 0xd4af37, 1).strokeRect(o.x, lidY, o.w, o.h - 16);
      return;
    }

    const { x, y, w, h } = o;
    const silhouette = (top: number, inset = 0) => [
      { x: x + 2 + inset, y: top + 8 + inset }, { x: x + 14, y: top + 2 + inset },
      { x: x + w - 17, y: top + 7 + inset }, { x: x + w - 2 - inset, y: top + 12 + inset },
      { x: x + w - 2 - inset, y: top + 32 - inset }, { x: x + w - 17, y: top + 36 - inset },
      { x: x + 14, y: top + 39 - inset }, { x: x + 2 + inset, y: top + 33 - inset },
    ];
    g.fillStyle(0x311313, 1).fillRect(x + 2, y + 18, w - 4, h - 18);
    g.fillStyle(0x140a11, 1).fillPoints(silhouette(y - 5), true);
    g.fillStyle(0xd24a39, open * 0.6).fillEllipse(x + w / 2, y + 15, w * 0.72, 24);
    g.fillStyle(0x4a1918, 1).fillRect(x + 6, y + h - 16, w - 12, 11);
    g.fillStyle(0x9b5538, 1).fillRect(x + 7, y + h - 6, w - 14, 3);

    const lid = silhouette(lidY);
    g.fillStyle(0x4f1c1b, 1).fillPoints(lid, true);
    g.fillStyle(0x753025, 1).fillPoints(silhouette(lidY, 4), true);
    g.lineStyle(2, 0xc08048, 0.9).strokePoints(lid, true);
    g.fillStyle(0xa75539, 0.65).fillRect(x + 33, lidY + 16, w - 64, 3)
      .fillRect(x + 34, lidY + 26, w - 67, 2);
    seals.forEach((seal, i) => {
      const cx = i === 0 ? x + 19 : x + w - 18;
      const cy = lidY + 21;
      g.fillStyle(0xb87539, 1).fillRect(cx - 12, cy - 12, 24, 24);
      g.fillStyle(0x631716, 1).fillRect(cx - 10, cy - 10, 20, 20);
      seal.setPosition(cx, cy);
    });
  }

  /** 道士色塊：青色衣襬、黑帽。受擊後無敵期間閃爍。 */
  private drawPlayer(g: Phaser.GameObjects.Graphics) {
    const { x, y } = this.player;
    const blink = this.now - this.hurtAt < T.invulnMs && Math.floor(this.now / 70) % 2 === 0;
    g.fillStyle(0x000000, 0.35).fillEllipse(x, y + 2, 34, 12);
    if (this.playerSprite) {
      // [舊代碼備查 2026-12-04] if (this.facing.x) this.playerSprite.setFlipX(this.facing.x < 0);（只有站姿，左右靠翻轉）
      // 跑步圖表到了：依朝向與跑步時間選格（survivorAnim.taoistFrame）。跑步時間乘上搖桿力道，輕推時腳步也放慢。
      const f = taoistFrame(this.face, this.moving, this.runMs);
      if (f.sheet === 'run' && this.textures.exists('px-taoist-run')) this.playerSprite.setTexture('px-taoist-run', f.frame);
      else this.playerSprite.setTexture('px-taoist');
      this.playerSprite.setFlipX(f.flipX).setPosition(x, y).setDepth(y).setVisible(!blink);
      return;
    }
    if (blink) return;
    g.fillStyle(0x2fb3a3, 1).fillRect(x - 14, y - 40, 28, 40);
    g.fillStyle(0x1b6f66, 1).fillRect(x - 14, y - 12, 28, 12);
    g.fillStyle(0xf0d9b5, 1).fillRect(x - 8, y - 50, 16, 12);
    g.fillStyle(0x161616, 1).fillRect(x - 11, y - 56, 22, 7);
    // 面向箭頭：讓色塊也看得出往哪走。
    g.fillStyle(0xe8fff9, 0.9).fillTriangle(x + this.facing.x * 26, y - 20 + this.facing.y * 26,
      x + this.facing.y * 6, y - 20 - this.facing.x * 6, x - this.facing.y * 6, y - 20 + this.facing.x * 6);
  }

  /**
   * 跳屍色塊：灰綠身體、平伸雙手、高帽。
   * 三種狀態一眼分得出：休息（站直）、蹲（壓扁＋黃框閃，這是起跳預告）、空中（升高、影子變小、落點畫紅圈）。
   */
  private drawZombie(g: Phaser.GameObjects.Graphics, z: Zombie, rising?: { y: number; opacity: number; depth: number }) {
    const h = hopHeight(z, this.now);
    const crouch = z.phase === 'crouch';
    const { x } = z.pos;
    const y = rising?.y ?? z.pos.y - h;
    const shadow = 1 - h / (T.hop.height * 1.6);
    if (!rising) g.fillStyle(0x000000, 0.35).fillEllipse(z.pos.x, z.pos.y + 2, 36 * shadow, 12 * shadow);
    if (z.phase === 'air') g.lineStyle(2, 0xff6b5b, 0.8).strokeEllipse(z.to.x, z.to.y + 2, 52, 22);
    if (this.useSprites) {
      let sprite = this.zombieSprites.get(z.id);
      if (!sprite) {
        sprite = this.add.image(0, 0, 'px-jiangshi').setOrigin(0.5, 46 / 48);
        this.zombieSprites.set(z.id, sprite);
      }
      // 蹲：縱向壓到 0.8、橫向撐到 1.1（像要彈起來），並閃黃色；空中：照高度抬起。
      const flash = crouch && Math.floor(this.now / 60) % 2 === 0;
      // [舊代碼備查 2026-12-04] .setScale(crouch ? 2.2 : 2, crouch ? 1.6 : 2)——沒有跳躍圖時用壓扁表示蹲。
      // 跳躍圖表到了：屈身／蹬地／滯空／落地各用一格（survivorAnim.jiangshiFrame），比例固定 2 倍。
      const f = jiangshiFrame(z, this.now);
      if (f.sheet === 'hop' && this.textures.exists('px-jiangshi-hop')) sprite.setTexture('px-jiangshi-hop', f.frame);
      else sprite.setTexture('px-jiangshi');
      sprite.setPosition(x, y).setDepth(rising?.depth ?? z.pos.y).setAlpha(rising?.opacity ?? 1).setScale(2).setFlipX(this.player.x < x);
      if (flash) sprite.setTint(0xffe066);
      else if (this.theme === 'puppet') sprite.setTint(0xd8b4fe);
      else sprite.clearTint();
      if (this.theme === 'puppet') {
        this.top.lineStyle(1.5, 0xa855f7, 0.45).lineBetween(x - 10, y - 82, x - 10, y - 140).lineBetween(x + 10, y - 82, x + 10, y - 140);
      }
      if (z.hp < T.zombieHp) this.top.fillStyle(0xffe08a, 1).fillRect(x - 15, y - 100, 30 * (z.hp / T.zombieHp), 4);
      return;
    }
    const bodyH = crouch ? 30 : 42;
    const alpha = rising?.opacity ?? 1;
    g.fillStyle(0x6f8f7a, alpha).fillRect(x - 15, y - bodyH, 30, bodyH);
    g.fillStyle(0x4c6655, alpha).fillRect(x - 15, y - 10, 30, 10);
    g.fillStyle(0x9fc3a8, alpha).fillRect(x - 28, y - bodyH + 8, 56, 7);
    g.fillStyle(0x23201d, alpha).fillRect(x - 9, y - bodyH - 16, 18, 16);
    if (crouch && Math.floor(this.now / 60) % 2 === 0) g.lineStyle(3, 0xffe066, 1).strokeRect(x - 18, y - bodyH - 18, 36, bodyH + 20);
    if (z.hp < T.zombieHp) g.fillStyle(0xffe08a, 1).fillRect(x - 15, y - bodyH - 24, 30 * (z.hp / T.zombieHp), 4);
  }

  private drawHud(ui: Phaser.GameObjects.Graphics) {
    ui.fillStyle(0x101817, 0.85).fillRect(24, 50, 220, 12);
    ui.fillStyle(0x82ad90, 1).fillRect(24, 50, 220 * Math.max(0, this.hp / this.maxHp), 12);
    this.texts.hp.setText(`氣血 ${this.hp}　受擊 ${this.hits}`);
    // [舊代碼備查 2026-12-04] `牽魂紅線 ${this.lineHp} / ${T.lineHp}`
    const knotsLeft = this.knots.filter((hp) => hp > 0).length;
    this.texts.line.setText(knotsLeft ? `${this.theme === 'puppet' ? '紫金線軸' : '紅線結'} ${knotsLeft} / ${room.knots.length}` : '出口開啟');
    const chip = this.modeChip.box;
    this.texts.mode.setVisible(!this.entry);
    if (!this.entry) ui.fillStyle(0x101817, 0.9).fillRoundedRect(chip.x, chip.y, chip.width, chip.height, 8);
    if (!this.entry) ui.lineStyle(1.5, 0xcabca3, 0.5).strokeRoundedRect(chip.x, chip.y, chip.width, chip.height, 8);
    this.texts.mode.setText(`紅線選法：${modeNames[this.mode]}`);

    // 靠近某個結時，在玩家頭上提示（走近優先模式下等於告訴玩家「已經在打結了」）。
    const near = !this.result && nearestKnot(this.player, this.knots, T.lineButtonRange) !== undefined;
    const attacking = pickTarget(this.player, this.zombies, this.knots, this.mode, this.now, this.lockedUntil)?.kind === 'knot';
    this.texts.hint.setVisible(near).setPosition(this.player.x, this.player.y - 82)
      .setText(this.theme === 'puppet'
        ? (attacking ? '擊破線軸中…' : this.mode === 'button' ? '按「鎖定線軸」' : '再靠近線軸')
        : (attacking ? '斷開紅線中…' : this.mode === 'button' ? '按「斷開紅線」' : '再靠近紅線結'));

    const showButton = this.lineButtonVisible();
    this.texts.button.setVisible(showButton);
    if (showButton) {
      const b = this.lineButton.box;
      const locked = this.now < this.lockedUntil;
      ui.fillStyle(locked ? 0x8a1f1f : 0x3a1212, 0.92).fillRoundedRect(b.x, b.y, b.width, b.height, 16);
      ui.lineStyle(3, 0xff8a78, 1).strokeRoundedRect(b.x, b.y, b.width, b.height, 16);
    }

    if (this.stick) {
      const { start, cur } = this.stick;
      const d = Math.hypot(cur.x - start.x, cur.y - start.y);
      const k = d > T.joystickRadius ? T.joystickRadius / d : 1;
      ui.lineStyle(2, 0xf1ead9, 0.35).strokeCircle(start.x, start.y, T.joystickRadius);
      // [舊代碼備查 2026-12-04] 搖桿頭半徑 26（配外圈 70）；外圈縮成 40 後頭也縮成 16，才看得出推到哪。
      ui.fillStyle(0xf1ead9, 0.35).fillCircle(start.x + (cur.x - start.x) * k, start.y + (cur.y - start.y) * k, 16);
    }

    const ft = this.floatText;
    if (ft && this.now - ft.at < 1400) {
      this.texts.float.setVisible(true).setText(ft.text).setPosition(W / 2, 250 - (this.now - ft.at) / 40);
    } else this.texts.float.setVisible(false);

    if (this.result) {
      ui.fillStyle(0x000000, 0.6).fillRect(0, 0, W, H);
      const secs = (this.result.at / 1000).toFixed(1);
      if (this.entry) {
        this.texts.result.setVisible(true).setText(this.result.win
          ? `走出陰界！
氣血 ${Math.ceil(this.hp)} · 回到${this.theme === 'puppet' ? '紙紮坊' : '喜堂'}…`
          : '魂魄被留在陰界……');
        return;
      }
      this.texts.result.setVisible(true).setText(this.result.win
        ? `出門成功\n用時 ${secs} 秒 · 受擊 ${this.hits} 次\n\n點一下或按 [R] 重來`
        : `被困在陰界\n撐了 ${secs} 秒\n\n點一下或按 [R] 重來`);
    } else this.texts.result.setVisible(false);
  }
}
