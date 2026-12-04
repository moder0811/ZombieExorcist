// 《紙偶夜行：紙紮花娘》主戰鬥場景（Phaser 3.90.0）。
// 玩法核心：
// 1. 左鍵／點擊射出符咒（1/2/3 或 Q 切換鎮魂／火／雷／風符）：火符燒紙身與紅線 1.5 倍、雷符打魂印 1.6 倍、風符掃傷相鄰牽線。
// 2. 右鍵（或右下格擋鈕）舉劍格擋：精準格擋「青金靈燈」可直接彈反飛回花娘身上，瞬間炸斷 1 條牽線並造成 95 點重創！
// 3. 4 條紅絲牽線全斷後，花娘失衡露出胸口「紙心魂印」6.5 秒（2 倍暴擊）。半血進入二階「斷線覺醒」。

import Phaser from 'phaser';
import { drawCombatSight, type AimTarget } from '../combatSight';
import { drawGuardContact, guardQuality, guardStop, type GuardContact } from '../guardContact';
import { HitFeedback } from '../hitFeedback';
import { resolvePlayerHit } from '../playerHit';
import { PlayerInput } from '../playerInput';
import { healPlayer, inEllipse, type DifficultyMode } from '../rules';
import { Sfx } from '../sfx';
import { drawSoulSeal } from '../soulSealFx';
import { cycleTarget, defaultElemental, defaultTalisman, keyTarget, resolveThrow, type ElementalTalisman } from '../talismanChoice';
import {
  drawElementalBursts,
  drawFlyingTalismans,
  TALISMAN_SPECS,
  type ElementalBurst,
  type FlyingTalisman,
  type TalismanElement,
} from '../talismanFx';
import { createWard, stepWard, type Ward } from '../ward';
import { PuppetAudio } from './puppetAudio';
import {
  applyParryReflect,
  applyPuppetShot,
  createPuppetBoss,
  intactThreadCount,
  puppetDifficultyModes,
  puppetTuning,
  refreshPuppetThreads,
  type PuppetBossState,
  type PuppetThread,
} from './puppetRules';

const W = 1280;
const H = 720;

interface LanternProjectile {
  id: number;
  kind: 'red' | 'cyanParry';
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  born: number;
  duration: number;
  hp: number;
}

interface ReflectedOrb {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  born: number;
  duration: number;
}

interface RibbonAttack {
  born: number;
  windupMs: number;
  resolved: boolean;
}

class PuppetStageScene extends Phaser.Scene {
  private readonly audio = new PuppetAudio();
  private readonly sfx = new Sfx();
  private readonly inputState = new PlayerInput();

  private difficulty: DifficultyMode = 'novice';
  private stageState: 'title' | 'battle' | 'victory' | 'defeat' = 'title';
  private boss: PuppetBossState = createPuppetBoss();
  private ward: Ward = createWard();
  private playerHp = 250;
  private maxPlayerHp = 250;
  private spirit = 40;
  private readonly maxSpirit = 100;

  private selectedTalisman: TalismanElement = defaultTalisman;
  private lastElemental: ElementalTalisman = defaultElemental;
  private lastShotAt = 0;
  private hitStopUntil = 0;
  private battleStartAt = 0;
  private lastClock = 0;

  // 統計數據（結算畫面用）
  private stats = { snaps: 0, parries: 0, hits: 0, guards: 0, perfectGuards: 0 };

  // 畫面物件與圖層
  private bgImage!: Phaser.GameObjects.Image;
  private bossSprite!: Phaser.GameObjects.Image;
  private fxBack!: Phaser.GameObjects.Graphics;
  private fxFront!: Phaser.GameObjects.Graphics;
  private sightGfx!: Phaser.GameObjects.Graphics;
  private hudText!: Phaser.GameObjects.Text;
  private tipText!: Phaser.GameObjects.Text;
  private feedback!: HitFeedback;

  // 投射物與特效清單
  private projectiles: FlyingTalisman[] = [];
  private bursts: ElementalBurst[] = [];
  private lanterns: LanternProjectile[] = [];
  private reflects: ReflectedOrb[] = [];
  private ribbons: RibbonAttack[] = [];
  private guardContacts: GuardContact[] = [];
  private nextLanternAt = 0;
  private nextRibbonAt = 0;
  private nextId = 1;

  private pointerX = W / 2;
  private pointerY = H * 0.42;
  private coreHitAt = -1000;
  private bossFlashUntil = 0;
  private bossCenterX = W / 2;
  private bossCenterY = 395;

  // 覆蓋層（標題與結算）
  private overlayContainer!: Phaser.GameObjects.Container;

  constructor() {
    super('PuppetStage');
  }

  preload() {
    this.load.image('puppet-bg', 'assets/puppet/puppet-stage-bg.png');
    this.load.image('maiden-p1', 'assets/puppet/paper-maiden-phase1.png');
    this.load.image('maiden-p2', 'assets/puppet/paper-maiden-phase2.png');
  }

  create() {
    this.input.mouse?.disableContextMenu();

    // 背景
    this.bgImage = this.add.image(W / 2, H / 2, 'puppet-bg').setDisplaySize(W, H).setDepth(0);
    // 壓暗中央背景一點，讓紅衣花娘與青玉魂印更跳出來
    this.add.rectangle(W / 2, H / 2, W, H, 0x090407, 0.28).setDepth(0.2);

    this.fxBack = this.add.graphics().setDepth(1);
    this.bossSprite = this.add.image(W / 2, 405, 'maiden-p1').setScale(0.66).setDepth(1.5);
    this.fxFront = this.add.graphics().setDepth(2.5);
    this.sightGfx = this.add.graphics().setDepth(5);
    this.feedback = new HitFeedback(this);

    // 頂部 HUD 狀態列
    this.hudText = this.add.text(24, 16, '', {
      fontFamily: 'Microsoft JhengHei, sans-serif',
      fontSize: '16px',
      fontStyle: 'bold',
      color: '#f8ecd7',
      stroke: '#1a0a0d',
      strokeThickness: 4,
    }).setDepth(6);

    this.tipText = this.add.text(W / 2, H - 30, '', {
      fontFamily: 'Microsoft JhengHei, sans-serif',
      fontSize: '15px',
      fontStyle: 'bold',
      color: '#ffe5a3',
      stroke: '#16090b',
      strokeThickness: 4,
    }).setOrigin(0.5).setDepth(6);

    // 滑鼠與鍵盤事件
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      this.pointerX = p.x;
      this.pointerY = p.y;
    });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.pointerX = p.x;
      this.pointerY = p.y;
      if (this.stageState !== 'battle') return;
      this.inputState.mouseButtons = p.buttons;
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      this.inputState.mouseButtons = p.buttons;
    });

    this.input.keyboard?.on('keydown', (e: KeyboardEvent) => {
      if (this.stageState !== 'battle') return;
      if (e.key === '1') this.switchTalisman('fire');
      else if (e.key === '2') this.switchTalisman('thunder');
      else if (e.key === '3') this.switchTalisman('wind');
      else if (e.key.toLowerCase() === 'q') this.selectedTalisman = cycleTarget(this.selectedTalisman);
      else if (e.key.toLowerCase() === 'm') this.audio.setMuted(true);
    });

    this.buildTitleOverlay();
  }

  private switchTalisman(el: ElementalTalisman) {
    this.lastElemental = el;
    this.selectedTalisman = keyTarget(this.selectedTalisman, el);
  }

  private buildTitleOverlay() {
    this.overlayContainer?.destroy();
    const box = this.add.container(0, 0).setDepth(10);
    box.add(this.add.rectangle(W / 2, H / 2, W, H, 0x070306, 0.72));

    box.add(this.add.text(W / 2, 130, '紙偶夜行｜紙紮花娘', {
      fontFamily: 'Microsoft JhengHei, sans-serif',
      fontSize: '46px',
      fontStyle: 'bold',
      color: '#ffe2c2',
      stroke: '#2a0912',
      strokeThickness: 7,
    }).setOrigin(0.5));

    box.add(this.add.text(W / 2, 225,
      '「紅絲未斷，她只是提線木偶；紅絲全斷，才是花娘甦醒之時。」\n'
      + '• 左鍵擲符（1 火符燒線 / 2 雷符轟魂印 / 3 風符掃線 / Q 輪切）\n'
      + '• 右鍵橫劍格擋：精準擋下「青金靈燈」可直接彈反炸斷紅線！', {
        fontFamily: 'Microsoft JhengHei, sans-serif',
        fontSize: '18px',
        color: '#f2d9c2',
        align: 'center',
        lineSpacing: 10,
      }).setOrigin(0.5));

    const makeBtn = (x: number, y: number, label: string, bg: number, onClick: () => void) => {
      const rect = this.add.rectangle(x, y, 250, 56, bg, 0.94).setStrokeStyle(2, 0xf7c588).setInteractive({ useHandCursor: true });
      const txt = this.add.text(x, y, label, {
        fontFamily: 'Microsoft JhengHei, sans-serif', fontSize: '20px', fontStyle: 'bold', color: '#fff5e4',
      }).setOrigin(0.5);
      rect.on('pointerover', () => rect.setFillStyle(0x8e2438, 1));
      rect.on('pointerout', () => rect.setFillStyle(bg, 0.94));
      rect.on('pointerdown', onClick);
      box.add([rect, txt]);
    };

    makeBtn(W / 2 - 145, 385, '新手模式（250 氣血）', 0x611927, () => this.startBattle('novice'));
    makeBtn(W / 2 + 145, 385, '挑戰模式（150 氣血）', 0x45121d, () => this.startBattle('challenge'));
    makeBtn(W / 2, 475, '返回「鬼新娘」關卡', 0x221c24, () => { window.location.href = 'index.html'; });

    this.overlayContainer = box;
  }

  private showEndOverlay(win: boolean) {
    this.stageState = win ? 'victory' : 'defeat';
    this.audio.stopBgm();
    this.inputState.reset();
    this.overlayContainer?.destroy();
    const box = this.add.container(0, 0).setDepth(10);
    box.add(this.add.rectangle(W / 2, H / 2, W, H, 0x070306, 0.78));

    const sec = ((this.lastClock - this.battleStartAt) / 1000).toFixed(1);
    box.add(this.add.text(W / 2, 165, win ? '紅絲盡斷｜鎮魂成功' : '燈滅魂散｜再戰一場', {
      fontFamily: 'Microsoft JhengHei, sans-serif',
      fontSize: '42px',
      fontStyle: 'bold',
      color: win ? '#9df5d3' : '#ff9288',
      stroke: '#1d070c',
      strokeThickness: 6,
    }).setOrigin(0.5));

    box.add(this.add.text(W / 2, 265,
      `${puppetDifficultyModes[this.difficulty].label}　｜　用時 ${sec} 秒　｜　斷線 ${this.stats.snaps}　｜　彈反靈燈 ${this.stats.parries}\n`
      + `受擊 ${this.stats.hits}　｜　格擋 ${this.stats.guards}（精準 ${this.stats.perfectGuards}）`, {
        fontFamily: 'Microsoft JhengHei, sans-serif',
        fontSize: '20px',
        color: '#f5e7d2',
        align: 'center',
        lineSpacing: 12,
      }).setOrigin(0.5));

    const retryRect = this.add.rectangle(W / 2 - 135, 395, 220, 52, 0x611927, 0.95).setStrokeStyle(2, 0xf7c588).setInteractive({ useHandCursor: true });
    const retryTxt = this.add.text(W / 2 - 135, 395, '再戰紙紮花娘', {
      fontFamily: 'Microsoft JhengHei, sans-serif', fontSize: '19px', fontStyle: 'bold', color: '#fff5e4',
    }).setOrigin(0.5);
    retryRect.on('pointerdown', () => this.startBattle(this.difficulty));

    const backRect = this.add.rectangle(W / 2 + 135, 395, 220, 52, 0x221c24, 0.95).setStrokeStyle(2, 0xb8a290).setInteractive({ useHandCursor: true });
    const backTxt = this.add.text(W / 2 + 135, 395, '回鬼新娘關卡', {
      fontFamily: 'Microsoft JhengHei, sans-serif', fontSize: '19px', fontStyle: 'bold', color: '#f2e6d8',
    }).setOrigin(0.5);
    backRect.on('pointerdown', () => { window.location.href = 'index.html'; });

    box.add([retryRect, retryTxt, backRect, backTxt]);
    this.overlayContainer = box;
  }

  private startBattle(mode: DifficultyMode) {
    this.difficulty = mode;
    this.overlayContainer?.destroy();
    this.stageState = 'battle';
    this.boss = createPuppetBoss();
    this.ward = createWard();
    this.maxPlayerHp = puppetDifficultyModes[mode].maxPlayerHp;
    this.playerHp = this.maxPlayerHp;
    this.spirit = 45;
    this.selectedTalisman = defaultTalisman;
    this.lastElemental = defaultElemental;
    this.stats = { snaps: 0, parries: 0, hits: 0, guards: 0, perfectGuards: 0 };
    this.projectiles = [];
    this.bursts = [];
    this.lanterns = [];
    this.reflects = [];
    this.ribbons = [];
    this.guardContacts = [];
    this.feedback.reset();
    this.inputState.reset();
    this.bossSprite.setTexture('maiden-p1').setPosition(W / 2, 405).setRotation(0).setScale(0.66).clearTint();

    const now = this.time.now;
    this.battleStartAt = now;
    this.lastClock = now;
    this.nextLanternAt = now + 1300;
    this.nextRibbonAt = now + 3600;
    this.audio.startBgm(() => this.boss.phase);
  }

  /** 取得花娘某條牽線目前在畫面上真正的下端掛點座標（隨花娘左右飄移與傾斜跟著移動）。 */
  private threadBottomPos(t: PuppetThread): { x: number; y: number } {
    const cos = Math.cos(this.bossSprite.rotation);
    const sin = Math.sin(this.bossSprite.rotation);
    return {
      x: this.bossCenterX + t.anchorDx * cos - t.anchorDy * sin,
      y: this.bossCenterY + t.anchorDx * sin + t.anchorDy * cos,
    };
  }

  /** 計算點到線段的最短距離（用來判斷準星／符咒有沒有射斷紅絲牽線）。 */
  private distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  /** 依目前準星位置判斷瞄準了什麼（紅燈／魂印／紅線／本體），用來變換準星顏色。 */
  private resolveAim(x: number, y: number): { target: AimTarget; threadId?: PuppetThread['id'] } {
    for (const l of this.lanterns) {
      const p = Math.min(1, Math.max(0, (this.time.now - l.born) / l.duration));
      const lx = l.fromX + (l.toX - l.fromX) * p;
      const ly = l.fromY + (l.toY - l.fromY) * p;
      if (l.kind === 'red' && Math.hypot(x - lx, y - ly) <= 28 + p * 18) return { target: 'lantern' };
    }
    if (this.boss.phase === 1) {
      for (const t of this.boss.threads) {
        if (t.hp <= 0) continue;
        const b = this.threadBottomPos(t);
        if (this.distToSegment(x, y, t.topX, t.topY, b.x, b.y) <= 18) {
          return { target: 'ribbon', threadId: t.id };
        }
      }
    }
    const coreOpen = this.time.now < this.boss.staggerUntil || this.boss.phase === 2;
    if (coreOpen && inEllipse(x, y, this.bossCenterX, this.bossCenterY - 22, 44, 44)) {
      return { target: 'core' };
    }
    if (inEllipse(x, y, this.bossCenterX, this.bossCenterY + 10, 125, 225)) {
      return { target: 'body' };
    }
    return { target: 'none' };
  }

  update(time: number, delta: number) {
    this.fxBack.clear();
    this.fxFront.clear();
    this.sightGfx.clear();

    if (this.stageState !== 'battle') return;

    const now = time;
    const realMs = performance.now();
    const dt = Math.min(50, delta);
    this.lastClock = now;

    // 頓幀期間（Hitstop）暫停推進招式計時
    const inHitStop = now < this.hitStopUntil;

    this.inputState.sync(true, now, realMs);
    stepWard(this.ward, now, dt);

    // 檢查一階破防期是否結束、重新長回牽線
    if (refreshPuppetThreads(this.boss, now)) {
      this.tipText.setText('花娘重新結回紅絲牽線！瞄準左右紅絲再切斷！');
    }

    // 花娘動態位置與骨架呼吸／失衡傾斜動畫
    if (!inHitStop) {
      const swayFreq = this.boss.phase === 2 ? 0.0024 : 0.0013;
      const swayAmp = this.boss.phase === 2 ? 125 : 42;
      this.bossCenterX = W / 2 + Math.sin(now * swayFreq) * swayAmp;
      const staggered = this.boss.phase === 1 && now < this.boss.staggerUntil;
      const bob = staggered ? 28 + Math.sin(now * 0.008) * 3 : Math.sin(now * 0.003) * 8;
      this.bossCenterY = 400 + bob;
      const targetRot = staggered ? 0.14 : this.boss.tiltRad + Math.sin(now * 0.002) * 0.025;
      this.bossSprite.x = Phaser.Math.Linear(this.bossSprite.x, this.bossCenterX, 0.14);
      this.bossSprite.y = Phaser.Math.Linear(this.bossSprite.y, this.bossCenterY, 0.14);
      this.bossSprite.rotation = Phaser.Math.Linear(this.bossSprite.rotation, targetRot, 0.12);
    }

    if (now < this.bossFlashUntil) this.bossSprite.setTintFill(0xffd2b8);
    else this.bossSprite.clearTint();

    // 玩家左鍵連發擲符（右鍵格擋時不擲符）
    const spec = TALISMAN_SPECS[this.selectedTalisman];
    if (this.inputState.held && !this.inputState.warding && now - this.lastShotAt >= spec.cooldownMs) {
      this.lastShotAt = now;
      const { element, fallback } = resolveThrow(this.selectedTalisman, this.spirit, (e) => TALISMAN_SPECS[e].spiritCost);
      if (fallback) this.selectedTalisman = 'basic';
      else this.spirit = Math.max(0, this.spirit - TALISMAN_SPECS[element].spiritCost);

      this.sfx.play('throw');
      this.projectiles.push({
        fromX: W * 0.5,
        fromY: H - 45,
        toX: this.pointerX,
        toY: this.pointerY,
        born: now,
        duration: 135,
        element,
        spinSign: Math.random() < 0.5 ? -1 : 1,
      });
      this.resolveShotImpact(this.pointerX, this.pointerY, element, now);
    }

    // 排程 Boss 放燈籠與紅袖橫掃
    if (!inHitStop && now >= this.nextLanternAt) {
      const pair = this.boss.phase === 2 || Math.random() < 0.52;
      this.spawnLantern(pair ? 'cyanParry' : 'red', now, -1);
      if (this.boss.phase === 2) this.spawnLantern('red', now + 380, 1);
      const intact = intactThreadCount(this.boss);
      const baseCd = this.boss.phase === 2 ? 2100 : 2500 + (4 - intact) * 280;
      this.nextLanternAt = now + baseCd;
    }

    if (!inHitStop && now >= this.nextRibbonAt) {
      this.ribbons.push({ born: now, windupMs: this.boss.phase === 2 ? 1250 : 1550, resolved: false });
      this.nextRibbonAt = now + (this.boss.phase === 2 ? 4800 : 6200);
    }

    // 更新燈籠飛彈與格擋／彈反
    this.updateLanterns(now, realMs);
    this.updateReflects(now);
    this.updateRibbons(now, realMs);

    // 繪製紅絲牽線（一階）
    if (this.boss.phase === 1) {
      for (const t of this.boss.threads) {
        if (t.hp <= 0) continue;
        const b = this.threadBottomPos(t);
        const ratio = t.hp / t.maxHp;
        this.fxBack.lineStyle(5, 0x3b0710, 0.7).lineBetween(t.topX, t.topY, b.x, b.y);
        this.fxBack.lineStyle(2.4, ratio > 0.5 ? 0xff496e : 0xffb36b, 0.95).lineBetween(t.topX, t.topY, b.x, b.y);
        this.fxFront.fillStyle(0xff8095, 0.95).fillCircle(b.x, b.y, 5);
      }
    }

    // 繪製胸口魂印（破防或二階）
    if (this.boss.phase === 2 || now < this.boss.staggerUntil) {
      const until = this.boss.phase === 2 ? now + 5000 : this.boss.staggerUntil;
      drawSoulSeal(this.fxFront, { x: this.bossCenterX, y: this.bossCenterY - 22 }, now, until, puppetTuning.staggerMs, this.coreHitAt);
    }

    // 繪製飛符、爆裂、格擋火花、飄字與準星
    drawFlyingTalismans(this.fxFront, this.projectiles, now);
    drawElementalBursts(this.fxFront, this.bursts, now);
    for (const c of this.guardContacts) drawGuardContact(this.fxFront, c, now);
    this.guardContacts = this.guardContacts.filter((c) => now - c.at < 980);
    this.feedback.draw(now);

    const aim = this.resolveAim(this.pointerX, this.pointerY);
    drawCombatSight(this.sightGfx, { x: W / 2, y: H - 45 }, { x: this.pointerX, y: this.pointerY }, aim.target, true, now - this.coreHitAt < 120, TALISMAN_SPECS[this.selectedTalisman].color);

    // 更新左上角 HUD 資訊
    const intact = this.boss.phase === 1 ? `紅絲 ${intactThreadCount(this.boss)}/4` : '二階・斷線覺醒';
    const guardLabel = this.inputState.warding ? '｜【橫劍格擋中】' : '';
    this.hudText.setText(
      `紙紮花娘 HP ${this.boss.hp}/${this.boss.maxHp}（${intact}）　｜　`
      + `氣血 ${this.playerHp}/${this.maxPlayerHp}　｜　護身 ${Math.floor(this.ward.energy)}/${40}　｜　`
      + `咒力 ${Math.floor(this.spirit)}/${this.maxSpirit}　｜　${TALISMAN_SPECS[this.selectedTalisman].badge}${guardLabel}`
    );
  }

  private resolveShotImpact(x: number, y: number, element: TalismanElement, now: number) {
    // 1. 先檢查是否射中飛來中的紅紙燈
    for (let i = this.lanterns.length - 1; i >= 0; i--) {
      const l = this.lanterns[i];
      if (l.kind !== 'red') continue;
      const p = Math.min(1, Math.max(0, (now - l.born) / l.duration));
      const lx = l.fromX + (l.toX - l.fromX) * p;
      const ly = l.fromY + (l.toY - l.fromY) * p;
      if (Math.hypot(x - lx, y - ly) <= 30 + p * 18) {
        this.lanterns.splice(i, 1);
        this.bursts.push({ x: lx, y: ly, born: now, duration: 360, element });
        this.sfx.play('lanternBreak');
        this.playerHp = healPlayer(this.playerHp, 5, this.maxPlayerHp);
        this.spirit = Math.min(this.maxSpirit, this.spirit + 5);
        this.feedback.number(lx, ly, 5, 'heal', now);
        return;
      }
    }

    // 2. 判定打中花娘哪個部位
    const aim = this.resolveAim(x, y);
    if (aim.target === 'none') return;

    const zone = aim.target === 'ribbon' ? 'thread' : aim.target === 'core' ? 'core' : 'body';
    const outcome = applyPuppetShot(this.boss, zone, element, now, aim.threadId);
    this.spirit = Math.min(this.maxSpirit, this.spirit + outcome.spiritGain);
    this.bursts.push({ x, y, born: now, duration: 340, element });

    if (outcome.brokenThreadId) {
      this.stats.snaps++;
      this.audio.playThreadSnap();
      this.cameras.main.shake(120, 0.006);
      this.tipText.setText(outcome.triggeredStagger ? '四絲全斷！花娘失衡露出胸口「紙心魂印」，快用雷符猛攻！' : '切斷一條紅絲！花娘重心歪斜了！');
    }
    if (outcome.damageDealt > 0) {
      this.bossFlashUntil = now + 75;
      if (zone === 'core') {
        this.coreHitAt = now;
        this.sfx.play('coreHit');
        this.feedback.number(x, y, outcome.damageDealt, 'core', now);
      } else {
        this.sfx.play('bossHit');
        this.feedback.number(x, y, outcome.damageDealt, 'boss', now);
      }
    }
    if (outcome.triggeredPhase2) this.enterPhase2(now);
    if (this.boss.hp <= 0) this.showEndOverlay(true);
  }

  private enterPhase2(now: number) {
    this.bossSprite.setTexture('maiden-p2');
    this.cameras.main.flash(320, 180, 40, 70);
    this.cameras.main.shake(260, 0.012);
    this.hitStopUntil = now + 260;
    this.tipText.setText('【二階覺醒】紅絲盡碎！花娘掙脫束縛，小心雙燈與紅綾掃擊！');
  }

  private spawnLantern(kind: 'red' | 'cyanParry', now: number, sideHint: -1 | 1) {
    this.lanterns.push({
      id: this.nextId++,
      kind,
      fromX: this.bossCenterX + sideHint * 70,
      fromY: this.bossCenterY - 30,
      toX: W / 2 + sideHint * 50,
      toY: H - 65,
      born: now,
      duration: kind === 'cyanParry' ? 2100 : 1850,
      hp: 1,
    });
  }

  private updateLanterns(now: number, realMs: number) {
    for (let i = this.lanterns.length - 1; i >= 0; i--) {
      const l = this.lanterns[i];
      const p = (now - l.born) / l.duration;
      if (p < 0) continue;
      const lx = l.fromX + (l.toX - l.fromX) * Math.min(1, p);
      const ly = l.fromY + (l.toY - l.fromY) * Math.min(1, p);
      const r = 16 + Math.min(1, p) * 26;

      if (l.kind === 'cyanParry') {
        this.fxFront.fillStyle(0x7af5d8, 0.25).fillCircle(lx, ly, r * 1.45);
        this.fxFront.lineStyle(3, 0xa8ffe6, 0.95).strokeCircle(lx, ly, r);
        // 最後 250ms 亮起「可彈反」外環提示
        if (l.duration - (now - l.born) <= 350) {
          this.fxFront.lineStyle(4, 0xffffff, 0.95).strokeCircle(lx, ly, r + 9);
        }
      } else {
        this.fxFront.fillStyle(0xff4d5a, 0.3).fillCircle(lx, ly, r * 1.35);
        this.fxFront.fillStyle(0xff9b7a, 0.95).fillCircle(lx, ly, r * 0.72);
      }

      if (p >= 1) {
        this.lanterns.splice(i, 1);
        const g = guardQuality(this.inputState.warding, realMs - this.inputState.guardPressedAt);
        const dmg = l.kind === 'cyanParry' ? 22 : 16;
        const hit = resolvePlayerHit(dmg, g, this.ward, this.playerHp, now);
        this.playerHp -= hit.taken;
        if (hit.counted) {
          this.stats.hits++;
          this.cameras.main.shake(150, 0.008);
          this.feedback.number(lx, ly - 30, hit.taken, 'player', now);
          if (this.playerHp <= 0) this.showEndOverlay(false);
        } else {
          this.stats.guards++;
          if (g === 'perfect') this.stats.perfectGuards++;
          this.guardContacts.push({ at: now, x: lx, y: ly - 15, source: 'lantern', perfect: g === 'perfect' });
          this.hitStopUntil = now + guardStop(g === 'perfect');
          if (l.kind === 'cyanParry') {
            // 青金靈燈被擋住 → 直接反飛砸回花娘！
            this.stats.parries++;
            this.audio.playParryClang();
            this.reflects.push({ fromX: lx, fromY: ly, toX: this.bossCenterX, toY: this.bossCenterY - 20, born: now, duration: 280 });
          } else {
            this.sfx.play('blocked');
          }
        }
      }
    }
  }

  private updateReflects(now: number) {
    for (let i = this.reflects.length - 1; i >= 0; i--) {
      const rf = this.reflects[i];
      const p = (now - rf.born) / rf.duration;
      const x = rf.fromX + (rf.toX - rf.fromX) * Math.min(1, p);
      const y = rf.fromY + (rf.toY - rf.fromY) * Math.min(1, p);
      this.fxFront.fillStyle(0x9dffe2, 0.95).fillCircle(x, y, 22);
      this.fxFront.lineStyle(3, 0xffffff, 0.9).strokeCircle(x, y, 28);
      if (p >= 1) {
        this.reflects.splice(i, 1);
        const out = applyParryReflect(this.boss, now);
        this.spirit = Math.min(this.maxSpirit, this.spirit + out.spiritGain);
        this.bossFlashUntil = now + 130;
        this.coreHitAt = now;
        this.cameras.main.shake(180, 0.01);
        this.feedback.number(this.bossCenterX, this.bossCenterY - 40, out.damageDealt, 'core', now);
        if (out.brokenThreadId) {
          this.stats.snaps++;
          this.audio.playThreadSnap();
          this.tipText.setText(out.triggeredStagger ? '彈反炸斷最後一條紅絲！花娘破防啦！' : '靈燈彈反成功！炸斷一條紅絲牽線！');
        }
        if (out.triggeredPhase2) this.enterPhase2(now);
        if (this.boss.hp <= 0) this.showEndOverlay(true);
      }
    }
  }

  private updateRibbons(now: number, realMs: number) {
    for (let i = this.ribbons.length - 1; i >= 0; i--) {
      const rb = this.ribbons[i];
      const elapsed = now - rb.born;
      const p = Math.min(1, elapsed / rb.windupMs);
      // 在螢幕下方畫出一道橫掃紅光預警線，越接近出手越粗越亮
      const y = H - 140;
      this.fxFront.lineStyle(2 + p * 10, 0xff2b55, 0.25 + p * 0.65).lineBetween(120, y, W - 120, y);
      if (p >= 1 && !rb.resolved) {
        rb.resolved = true;
        this.ribbons.splice(i, 1);
        const g = guardQuality(this.inputState.warding, realMs - this.inputState.guardPressedAt);
        const hit = resolvePlayerHit(24, g, this.ward, this.playerHp, now, { perfectAsNormal: true });
        this.playerHp -= hit.taken;
        if (hit.counted) {
          this.stats.hits++;
          this.cameras.main.shake(170, 0.009);
          this.feedback.number(W / 2, H - 150, hit.taken, 'player', now);
          if (this.playerHp <= 0) this.showEndOverlay(false);
        } else {
          this.stats.guards++;
          this.sfx.play('blocked');
          this.guardContacts.push({ at: now, x: W / 2, y: H - 140, source: 'ribbon', perfect: false });
          this.feedback.number(W / 2, H - 150, hit.absorbed, 'ward', now);
        }
      }
    }
  }
}

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'app',
  width: W,
  height: H,
  backgroundColor: '#080507',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [PuppetStageScene],
});
