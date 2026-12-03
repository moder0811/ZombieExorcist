// 鬼新娘 Boss 戰的 Phaser 場景：把輸入、出招排程、受擊結算、繪製與音效模組接在一起。
// 2026-12-03 拆分：出招表 → bossScript.ts、受擊結算 → playerHit.ts、按鍵狀態 → playerInput.ts、
// HTML 介面 → hud.ts、魂燈與蓄力繪製 → lanternFx.ts、音效 → sfx.ts。本檔只保留場景流程與 Boss 本體相關的繪製。
import Phaser from 'phaser';
import { breakSeal, createEnemy, inEllipse, refreshSeal, shootEnemy, tuning } from './rules';
import { bakeBrideMotion, brideMotionFrame } from './brideMotion';
import { HitFeedback } from './hitFeedback';
import { bakeBellCast, bellCastFrame, bellCastAnchor } from './bellCast';
import { LiveBrideRig, liveCastActive, liveBellAnchor } from './liveBrideRig';
import { createWard, stepWard } from './ward';
import { connectTouchControls } from './touchControls';
import { drawCombatSight, type AimTarget } from './combatSight';
import { drawSoulSeal } from './soulSealFx';
import { drawRibbonStrike, drawRibbonCounter, ribbonCounterPoint, ribbonSlowFactor, rushMs } from './ribbonStrike';
import { BattleMusic } from './battleMusic';
import { drawGuardContact, guardEffectMs, guardQuality, guardStop, type GuardContact, type GuardSource } from './guardContact';
import {
  beginNextMove, cancelMove, createScript, dueMove, finishMove, moveTable, scriptTiming, startTurn,
} from './bossScript';
import { resolvePlayerHit } from './playerHit';
import { PlayerInput } from './playerInput';
import { refreshHud, settlementText, showFightHud, showPanelText, ui, type BattleStats } from './hud';
import { drawChargeRing, drawLantern, lanternPath, lanternRadius, type Burst, type Orb } from './lanternFx';
import { Sfx } from './sfx';
import './style.css';

type Mode = 'title' | 'fight' | 'pause' | 'win' | 'loss';

const W = 1280;
const H = 720;
const gold = 0xffcf7a;
const teal = 0x82f9d1;

/**
 * 螢幕震動表：[持續毫秒, 強度]。強度是畫面尺寸的比例，0.01 約等於 13 像素。
 * 只用在少數關鍵事件，每發符都震會讓畫面一直晃、反而看不清準星。
 */
const shakeTable = {
  wardHit: [90, 0.003],
  hurt: [150, 0.007],
  heavy: [300, 0.013],
  guard: [80, 0.002],
  perfectGuard: [110, 0.004],
  interrupt: [160, 0.006],
  unveil: [220, 0.008],
} as const;

/**
 * 頓幀（hit stop）：命中瞬間讓遊戲時間停幾十毫秒，打擊感會明顯變重。
 * 格擋的頓幀長度沿用 guardContact.ts 的 guardStop()。
 */
const hitStopMs = { interrupt: 70, unveil: 90, heavyHit: 80 };

/** 系統設定「減少動態效果」時，震動降到三成，不完全關掉，讓受擊仍有感覺。 */
const motionScale = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.3 : 1;

const freshStats = (): BattleStats => ({ timeMs: 0, interrupts: 0, hits: 0, guards: 0, perfectGuards: 0 });

class NightWatch extends Phaser.Scene {
  private liveRigs: LiveBrideRig[] = [];
  private bossSprite!: Phaser.GameObjects.Image;
  private fx!: Phaser.GameObjects.Graphics;
  private feedback!: HitFeedback;
  private accent!: Phaser.GameObjects.Text;
  private taunt!: Phaser.GameObjects.Text;
  private cue!: Phaser.GameObjects.Text;
  private accentAt = -10000;
  private tauntStarted = -10000;
  private aimedHit?: { zone: 'chest' | 'hip'; at: number };
  private recoilUntil = 0;
  private lanternReleaseAt = -1000;
  private bellHits = 0;
  private chargeX = 650;
  private chargeBurstAt = -10000;
  private readonly breakHits = 6;
  private motionStart = -1000;
  private motionStrength = 0;
  private sights!: Phaser.GameObjects.Graphics;
  private aimGuideUntil = 0;
  private soulHitAt = -10000;
  private soulCore!: Phaser.GameObjects.Image;
  private aimHit?: { x: number; y: number; until: number };
  private flames: Array<{ x: number; y: number; phase: number }> = [];
  private boss = createEnemy();
  private script = createScript();
  private mode: Mode = 'title';
  private timeMs = 0;
  private realMs = 0;
  private hitStopUntil = 0;
  private playerHp = 100;
  /** 玩家按鍵狀態。不能叫 input，會蓋掉 Phaser.Scene 內建的輸入外掛 this.input。 */
  private controls = new PlayerInput();
  private resetTouch = () => {};
  private aim = { x: 640, y: 420 };
  private nextShot = 0;
  private ward = createWard();
  private sword!: Phaser.GameObjects.Image;
  private swordRise = 0;
  private leftRise = 0;
  private guardImpactAt = -1000;
  private throwHand!: Phaser.GameObjects.Image;
  private guardContact?: GuardContact;
  private interrupt?: { at: number; poseTime: number };
  private ribbonRush = false;
  private ribbonHits = 0;
  private ribbonExit?: { x: number; y: number; at: number };
  private stats = freshStats();
  private orb?: Orb;
  private lanternSprite!: Phaser.GameObjects.Image;
  private lanternArrival?: Burst;
  private lanternBurst?: Burst;
  private shotTrail?: { x: number; y: number; fromX: number; fromY: number; until: number };
  private impact?: { x: number; y: number; until: number; color: number };
  private music = new BattleMusic();
  private sfx = new Sfx();

  preload() {
    this.load.image('mortuary', 'art/mortuary.webp');
    this.load.image('sword', 'art/peachwood-sword.webp');
    this.load.image('throw-hand', 'art/talisman-left-hand.webp');
    this.load.image('soul-core', 'art/soul-core-jade.webp');
    this.load.image('lantern', 'art/soul-lantern.webp');
    this.load.image('bride', 'art/ghost-bride.webp');
    this.load.image('bride-unveiled', 'art/ghost-bride-recoil.webp');
  }

  create() {
    const room = this.add.image(W / 2, H / 2, 'mortuary');
    room.setScale(Math.max(W / room.width, H / room.height));
    this.add.rectangle(W / 2, H / 2, W, H, 0x041018, 0.16);
    this.add.ellipse(652, 593, 258, 34, 0x000000, 0.52);
    if (this.textures.exists('bride') && this.textures.exists('bride-unveiled')) {
      bakeBrideMotion(this.textures);
      if (this.game.renderer.type !== Phaser.WEBGL) bakeBellCast(this.textures);
    }
    this.bossSprite = this.add.image(650, 600, 'bride').setOrigin(0.5, 1).setScale(0.32);
    if (this.game.renderer.type === Phaser.WEBGL && this.textures.exists('bride') && this.textures.exists('bride-unveiled')) {
      this.liveRigs = [new LiveBrideRig(this, 0), new LiveBrideRig(this, 1)];
    }
    this.fx = this.add.graphics();
    this.lanternSprite = this.add.image(0, 0, 'lantern').setOrigin(0.5, 0.43).setVisible(false);
    this.soulCore = this.add.image(0, 0, 'soul-core').setVisible(false);
    this.sights = this.add.graphics().setDepth(4);
    this.feedback = new HitFeedback(this);
    this.sword = this.add.image(1080, 790, 'sword').setDepth(1).setOrigin(0.73, 0.86).setVisible(false);
    this.throwHand = this.add.image(100, 775, 'throw-hand').setDepth(1).setOrigin(0.14, 0.87).setVisible(false);
    this.accent = this.add.text(0, 0, '', { fontFamily: 'serif', fontSize: '30px', color: '#ffe0a2', stroke: '#421c23', strokeThickness: 5 }).setOrigin(0.5).setVisible(false);
    this.taunt = this.add.text(0, 0, '', {
      fontFamily: 'Microsoft JhengHei, sans-serif', fontSize: '44px', fontStyle: 'bold',
      color: '#fff2cf', stroke: '#5b172a', strokeThickness: 9,
      shadow: { offsetX: 3, offsetY: 4, color: '#12090d', blur: 5, fill: true, stroke: true },
    }).setDepth(3).setOrigin(0.5).setVisible(false);
    this.cue = this.add.text(0, 0, '', {
      fontFamily: 'Microsoft JhengHei, sans-serif', fontSize: '29px', fontStyle: 'bold',
      color: '#ffe0a2', stroke: '#251318', strokeThickness: 6,
    }).setDepth(3).setOrigin(0.5).setVisible(false);
    this.flames = Array.from({ length: 35 }, (_, i) => ({
      x: (i * 149 + 67) % W, y: 220 + (i * 97) % 450, phase: i * 1.7,
    }));
    this.bindInput();
    ui.action.disabled = ['mortuary', 'bride', 'bride-unveiled', 'sword', 'throw-hand', 'lantern', 'soul-core'].some((key) => !this.textures.exists(key));
    if (ui.action.disabled) ui.description.textContent = '戰場素材載入失敗，請重新整理。';
  }

  /** 綁定滑鼠、觸控、鍵盤與 HTML 按鈕。只在 create() 呼叫一次。 */
  private bindInput() {
    this.bindMouse();
    this.resetTouch = connectTouchControls({
      aim: (dx, dy) => {
        if (this.mode !== 'fight') return;
        const gain = 1.65 * W / Math.max(1, this.game.canvas.clientWidth);
        this.aimGuideUntil = this.timeMs + 730;
        this.aim.x = Phaser.Math.Clamp(this.aim.x + dx * gain, 0, W);
        this.aim.y = Phaser.Math.Clamp(this.aim.y + dy * gain, 0, H);
      },
      buttons: (buttons) => {
        this.controls.touchButtons = buttons;
        this.syncButtons();
      },
      pause: () => { if (this.mode === 'fight') this.pause(); },
    });
    window.addEventListener('blur', () => { if (this.mode === 'fight') this.pause(); });
    this.input.keyboard?.addCapture(['ESC']);
    this.input.keyboard?.on('keydown-ESC', (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (this.mode === 'fight') this.pause();
      else if (this.mode === 'pause') this.resume();
    });
    ui.action.addEventListener('click', () => {
      this.sfx.unlock();
      if (this.mode === 'pause') this.resume();
      else this.start();
    });
    ui.themePreview.addEventListener('click', () => {
      if (this.mode !== 'title') return;
      if (this.sfx.muted) ui.mute.click();
      this.music.play('title');
    });
    ui.mute.addEventListener('click', () => {
      this.sfx.muted = !this.sfx.muted;
      this.music.setMuted(this.sfx.muted);
      ui.mute.textContent = this.sfx.muted ? '聲音關閉' : '聲音開啟';
      ui.mute.setAttribute('aria-pressed', String(this.sfx.muted));
      ui.mute.blur();
    });
  }

  /** 滑鼠事件。中鍵暫停；放開按鍵改聽 window，避免在畫布外放開時按鍵卡住。 */
  private bindMouse() {
    const phaserInput = this.input;
    phaserInput.mouse?.disableContextMenu();
    phaserInput.on('pointermove', (p: Phaser.Input.Pointer) => { if (!p.wasTouch) this.readPointer(p); });
    phaserInput.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.mode !== 'fight' || p.wasTouch) return;
      if (p.button === 1) { this.pause(); return; }
      this.readPointer(p);
      this.updateButtons(p.buttons);
    });
    phaserInput.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (!p.wasTouch) this.updateButtons(p.buttons);
    });
    this.game.canvas.addEventListener('mousedown', (event) => {
      if (event.button === 1) event.preventDefault();
    });
    this.game.canvas.addEventListener('auxclick', (event) => {
      if (event.button === 1) event.preventDefault();
    });
    window.addEventListener('pointerup', (event) => {
      if (event.pointerType === 'mouse') this.updateButtons(event.buttons);
    });
    window.addEventListener('pointercancel', (event) => {
      if (event.pointerType === 'mouse') this.updateButtons(0);
    });
  }

  private updateButtons(buttons: number) {
    this.controls.mouseButtons = buttons;
    this.syncButtons();
  }

  private syncButtons() {
    this.controls.sync(this.mode === 'fight', this.timeMs, this.realMs);
  }

  private readPointer(pointer: Phaser.Input.Pointer) {
    if (this.aim.x !== pointer.x || this.aim.y !== pointer.y) this.aimGuideUntil = this.timeMs + 730;
    this.aim.x = pointer.x;
    this.aim.y = pointer.y;
  }

  /** 開新的一場：所有戰鬥狀態回到初始值。新增欄位時記得在這裡重設。 */
  private start() {
    this.boss = createEnemy();
    this.script = createScript();
    this.stats = freshStats();
    this.timeMs = this.realMs = this.hitStopUntil = 0;
    this.playerHp = 100;
    this.nextShot = this.swordRise = this.leftRise = 0;
    this.guardImpactAt = -1000;
    this.controls.reset();
    this.guardContact = undefined;
    this.ward = createWard();
    this.interrupt = undefined;
    this.recoilUntil = 0;
    this.lanternReleaseAt = -1000;
    this.bellHits = 0;
    this.chargeBurstAt = -10000;
    this.motionStart = -1000;
    this.motionStrength = 0;
    this.accent.setVisible(false);
    this.feedback.reset();
    this.accentAt = -10000;
    this.speak('吉時已到……\n你來遲了。');
    this.aimedHit = undefined;
    this.taunt.setVisible(false);
    this.cue.setVisible(false);
    this.orb = this.impact = this.shotTrail = this.aimHit = undefined;
    this.aimGuideUntil = 0;
    this.ribbonExit = undefined;
    this.ribbonRush = false;
    this.ribbonHits = 0;
    this.soulHitAt = -10000;
    this.lanternBurst = this.lanternArrival = undefined;
    this.cameras.main.resetFX();
    this.resume();
  }

  private resume() {
    this.mode = 'fight';
    this.music.play('battle');
    this.updateButtons(0);
    ui.action.blur();
    showFightHud(true);
    this.input.setDefaultCursor('none');
  }

  private pause() {
    this.showPanel('pause', '喜堂歇息', '戰鬥暫停。回到喜堂就會繼續。', '繼續迎戰');
  }

  private showPanel(mode: Mode, title: string, description: string, action: string) {
    this.mode = mode;
    this.music.play(mode === 'pause' ? 'quiet' : 'title');
    this.resetTouch();
    this.updateButtons(0);
    this.input.setDefaultCursor('default');
    this.sights.clear();
    this.feedback.hide();
    this.taunt.setVisible(false);
    this.cue.setVisible(false);
    this.sword.setVisible(false);
    this.throwHand.setVisible(false);
    this.lanternSprite.setVisible(false);
    this.soulCore.setVisible(false);
    this.accent.setVisible(false);
    showPanelText(title, description, action);
  }

  /** 依震動表晃動鏡頭。HTML 血條不在畫布上，所以不會跟著晃。 */
  private shake(kind: keyof typeof shakeTable) {
    const [duration, intensity] = shakeTable[kind];
    this.cameras.main.shake(duration, intensity * motionScale, true);
  }

  /** 從現在起凍結遊戲時間 ms 毫秒（真實時間照走，所以動畫與輸入不會卡住）。 */
  private hitStop(ms: number) {
    this.hitStopUntil = Math.max(this.hitStopUntil, this.realMs + ms);
  }

  private anchor(dx: number, dy: number) {
    const { x, y, rotation } = this.bossSprite;
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    return { x: x + dx * cos - dy * sin, y: y + dx * sin + dy * cos };
  }

  private get seal() { return this.anchor(9, -431); }
  private get core() { return this.anchor(15, -364); }

  private hitsBride(x: number, y: number): boolean {
    const dx = x - this.bossSprite.x;
    const dy = y - this.bossSprite.y;
    const angle = this.bossSprite.rotation;
    const width = 327.68;
    const height = 491.52;
    const u = (dx * Math.cos(angle) + dy * Math.sin(angle)) / width + 0.5;
    const v = (-dx * Math.sin(angle) + dy * Math.cos(angle)) / height + 1;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return false;
    const texture = this.boss.seal > 0 ? 'bride' : 'bride-unveiled';
    const { width: sourceWidth, height: sourceHeight } = this.textures.getFrame(texture);
    return this.textures.getPixelAlpha(Math.floor(u * sourceWidth), Math.floor(v * sourceHeight), texture) >= 160;
  }

  private bellPoint(relativeMs: number) {
    const unveiled = this.boss.seal === 0;
    const point = this.liveRigs.length ? liveBellAnchor(unveiled, relativeMs)
      : bellCastAnchor(unveiled, bellCastFrame(relativeMs));
    return this.anchor((point.x - 256) * 0.64, (point.y - 768) * 0.64);
  }

  private chargePoseTime() {
    return Math.min(0, this.timeMs - this.lanternReleaseAt);
  }

  private stopCast(x: number, y: number) {
    this.interrupt = { at: this.timeMs, poseTime: this.chargePoseTime() };
    // [舊代碼備查 2026-12-03] this.move = 'idle'; this.nextMove = this.timeMs + 2400;
    // 改由 bossScript 的 cancelMove 處理，恢復時間集中在 scriptTiming 表裡調整。
    cancelMove(this.script, this.timeMs, scriptTiming.interruptRecoveryMs);
    this.stats.interrupts++;
    this.spark(x, y, gold, 320);
    this.showAccent('鏘！');
    this.sfx.play('interrupt');
    this.shake('interrupt');
    this.hitStop(hitStopMs.interrupt);
  }

  private swordPose(at: number) {
    const elapsed = at - this.controls.guardStart;
    const hit = Math.max(0, 1 - (at - this.guardImpactAt) / 220);
    const rebound = hit * Math.cos((1 - hit) * Math.PI * 2);
    const rest = { x: 1130, y: 784, angle: -0.08 };
    const ready = { x: 1050, y: 668, angle: 0.34 };
    if (!this.controls.warding || elapsed >= 320) {
      return {
        x: Phaser.Math.Linear(rest.x, ready.x, this.swordRise) + rebound * 32,
        y: Phaser.Math.Linear(rest.y, ready.y, this.swordRise) + rebound * 25,
        angle: Phaser.Math.Linear(rest.angle, ready.angle, this.swordRise) + rebound * 0.24,
      };
    }

    const windup = { x: 752, y: 700, angle: -0.32 };
    const finish = { x: 1164, y: 658, angle: 1.18 };
    const atWindup = elapsed < 74;
    const atSweep = elapsed < 246;
    const from = atWindup ? rest : atSweep ? windup : finish;
    const to = atWindup ? windup : atSweep ? finish : ready;
    const fraction = atWindup ? elapsed / 74 : atSweep ? (elapsed - 74) / 172 : (elapsed - 246) / 74;
    const t = Phaser.Math.Easing.Sine.InOut(Phaser.Math.Clamp(fraction, 0, 1));
    return {
      x: Phaser.Math.Linear(from.x, to.x, t) + rebound * 32,
      y: Phaser.Math.Linear(from.y, to.y, t) + rebound * 25,
      angle: Phaser.Math.Linear(from.angle, to.angle, t) + rebound * 0.24,
    };
  }

  private throwPose(flick: number) {
    return {
      x: 90 + flick * 52,
      y: 812 - this.leftRise * 77 - flick * 35,
      angle: 0.10 - flick * 0.30,
    };
  }

  private throwOrigin(flick: number) {
    const hand = this.throwPose(flick);
    return {
      x: hand.x + 258 * Math.cos(hand.angle) + 158 * Math.sin(hand.angle),
      y: hand.y + 258 * Math.sin(hand.angle) - 158 * Math.cos(hand.angle),
    };
  }

  private ribbonTarget() {
    const remaining = this.script.moveAt - this.timeMs;
    if (this.script.move !== 'ribbon' || remaining > rushMs || remaining <= 0) return undefined;
    return ribbonCounterPoint(this.anchor(90, -297), remaining);
  }

  private classifyAim(x: number, y: number): AimTarget {
    const ribbon = this.ribbonTarget();
    if (ribbon && inEllipse(x, y, ribbon.x, ribbon.y, 47, 47)) return 'ribbon';
    if (this.script.move === 'charge') {
      const bell = this.bellPoint(this.chargePoseTime());
      if (this.timeMs < this.script.moveAt && inEllipse(x, y, bell.x, bell.y, 40, 40)) return 'bell';
      return this.hitsBride(x, y) ? 'blocked' : 'none';
    }
    if (this.orb) {
      const radius = lanternRadius(this.orb, this.timeMs);
      if (inEllipse(x, y, this.orb.x, this.orb.y, Math.max(21, radius), Math.max(23, radius * 1.12))) return 'lantern';
    }
    if (this.boss.seal > 0 && inEllipse(x, y, this.seal.x, this.seal.y, 25, 36)) return 'veil';
    if (this.boss.seal === 0 && inEllipse(x, y, this.core.x, this.core.y, 35, 32)) return 'core';
    return this.hitsBride(x, y) ? 'body' : 'none';
  }

  /** 擲出一張符：在發射當下用準星位置判定打到什麼，再分派各自的效果。 */
  private fire() {
    this.nextShot = this.realMs + tuning.shotInterval;
    const { x, y } = this.aim;
    const from = this.throwOrigin(1);
    this.shotTrail = { x, y, fromX: from.x, fromY: from.y, until: this.timeMs + 106 };
    const target = this.classifyAim(x, y);
    if (target !== 'none' && target !== 'blocked') this.aimHit = { x, y, until: this.timeMs + 115 };

    if (target === 'ribbon') {
      this.ribbonHits++;
      this.spark(x, y, teal, 160);
      this.sfx.play('ribbonHit', (430 + 150 * this.ribbonHits) / 430);
      if (this.ribbonHits >= 2) {
        cancelMove(this.script, this.timeMs, scriptTiming.ribbonKnockbackRecoveryMs);
        this.recoilUntil = this.timeMs + 420;
        this.triggerBrideMotion(-0.50);
        this.showAccent('擊退！');
        this.shake('interrupt');
      }
    } else if (target === 'bell') {
      const bell = this.bellPoint(this.chargePoseTime());
      this.bellHits++;
      if (this.bellHits >= this.breakHits) this.stopCast(bell.x, bell.y);
      else {
        this.spark(bell.x, bell.y, gold, 175);
        this.sfx.play('bellHit', (650 + this.bellHits * 86) / 650);
      }
    } else if (target === 'blocked') {
      this.spark(x, y, 0x736187);
      this.showAccent('無效');
      this.sfx.play('blocked');
    } else if (target === 'lantern' && this.orb) {
      this.lanternBurst = { x: this.orb.x, y: this.orb.y, at: this.timeMs };
      this.orb = undefined;
      this.spark(x, y, gold, 235);
      this.sfx.play('lanternBreak');
    } else if (target === 'veil') {
      const previousSeal = this.boss.seal;
      shootEnemy(this.boss, 'seal', this.timeMs);
      this.feedback.number(x, y, previousSeal - this.boss.seal, 'veil', this.timeMs);
      if (this.boss.seal === 0) this.sealBroken();
      else this.spark(x, y, gold);
    } else if (target === 'core' || target === 'body') {
      const damage = shootEnemy(this.boss, target, this.timeMs);
      if (damage > 0) {
        this.feedback.number(x, y, damage, target === 'core' ? 'core' : 'boss', this.timeMs);
        if (target === 'body') this.reactToAim(x, y);
        else this.soulHitAt = this.timeMs;
      }
      this.spark(x, y, target === 'core' ? teal : gold);
      this.sfx.play(target === 'core' ? 'coreHit' : 'bossHit');
    } else {
      this.feedback.scenery(x, y, this.timeMs);
    }
    this.sfx.play('throw');
  }

  private reactToAim(x: number, y: number) {
    const chest = this.anchor(17, -355);
    const hip = this.anchor(14, -284);
    const zone = inEllipse(x, y, chest.x, chest.y, 31, 24) ? 'chest'
      : inEllipse(x, y, hip.x, hip.y, 25, 22) ? 'hip' : undefined;
    const previous = this.aimedHit;
    this.aimedHit = zone ? { zone, at: this.timeMs } : undefined;
    if (zone && previous?.zone === zone && this.timeMs - previous.at <= 720
      && this.timeMs - this.tauntStarted >= 4600) {
      this.speak('你這淫賊！');
    }
  }

  private speak(line: string) {
    this.taunt.setText(line);
    this.tauntStarted = this.timeMs;
  }

  private drawTaunt() {
    const age = this.timeMs - this.tauntStarted;
    this.taunt.setVisible(age >= 0 && age < 1250);
    if (!this.taunt.visible) return;
    const bounce = Math.sin(Math.min(1, age / 460) * Math.PI * 2) * Math.max(0, 1 - age / 460);
    const rightSide = this.bossSprite.x < W * 0.57;
    const distance = (rightSide ? 1 : -1) * (116 + this.taunt.width / 2);
    const x = Phaser.Math.Clamp(this.bossSprite.x + distance, this.taunt.width / 2 + 20, W - this.taunt.width / 2 - 20);
    this.taunt.setPosition(x + bounce * 9, Math.max(125, this.seal.y + 24 - age * 0.014))
      .setScale(0.90 + bounce * 0.26).setRotation((rightSide ? -0.14 : 0.14) + bounce * 0.13)
      .setAlpha(Math.min(1, (1250 - age) / 245));
  }

  private sealBroken() {
    this.recoilUntil = this.timeMs + 570;
    this.lanternReleaseAt = -1000;
    this.triggerBrideMotion(-1);
    this.showAccent('唰！');
    this.spark(this.seal.x, this.seal.y, gold, 370);
    this.sfx.play('unveil');
    this.shake('unveil');
    this.hitStop(hitStopMs.unveil);
  }

  private triggerBrideMotion(strength: number) {
    this.motionStart = this.timeMs;
    this.motionStrength = strength;
  }

  private showAccent(text: string) {
    this.accentAt = this.timeMs;
    this.accent.setText(text);
  }

  private drawEnemyText() {
    this.drawTaunt();
    const age = this.timeMs - this.accentAt;
    this.accent.setVisible(age < 690);
    if (this.accent.visible) {
      const pulse = Math.sin(Math.min(1, age / 460) * Math.PI) * (1 - age / 690);
      this.accent.setPosition(this.bossSprite.x - 155 - pulse * 12, this.seal.y + 118 - age * 0.045)
        .setAlpha(Math.min(1, (690 - age) / 180)).setScale(0.9 + pulse * 0.45).setRotation(-0.22 - pulse * 0.15);
    }
    const { move, moveAt } = this.script;
    const cue = move === 'bell' ? '引魂鈴'
      : move === 'ribbon' ? this.ribbonTarget() ? '擊退 ' + this.ribbonHits + '/2 · ' + ((moveAt - this.timeMs) / ribbonSlowFactor / 1000).toFixed(1) + ' 秒' : '紅綢橫掃'
      : move === 'charge' ? '破咒 ' + this.bellHits + '/' + this.breakHits + ' · ' + (Math.max(0, moveAt - this.timeMs) / 1000).toFixed(1) + ' 秒'
      : this.boss.seal === 0 ? '魂印 · ' + Math.ceil((this.boss.coreUntil - this.timeMs) / 1000) + ' 秒' : '';
    this.cue.setVisible(!!cue);
    if (cue) this.cue.setText(cue).setPosition(this.bossSprite.x + 186, this.seal.y + (this.ribbonTarget() ? 28 : 109));
  }

  private spark(x: number, y: number, color: number, duration = 108) {
    this.impact = { x, y, color, until: this.timeMs + duration };
  }

  /** 玩家被攻擊打到：先判定格擋，再交給 resolvePlayerHit 算護身符與氣血，最後播回饋。 */
  private damage(amount: number, source: GuardSource) {
    const guard = guardQuality(this.controls.warding, this.realMs - this.controls.guardPressedAt);
    if (guard !== 'none') {
      const perfect = guard === 'perfect';
      this.guardImpactAt = this.timeMs;
      const sword = this.swordPose(this.timeMs);
      const c = Math.cos(sword.angle);
      const s = Math.sin(sword.angle);
      const x = sword.x - 151 * c + 115 * s;
      const y = sword.y - 151 * s - 115 * c;
      this.guardContact = { x, y, at: this.realMs, source, perfect };
      this.hitStop(guardStop(perfect));
      if (source === 'ribbon') this.ribbonExit = undefined;
      if (source === 'charge') this.chargeBurstAt = -10000;
      this.stats.guards++;
      if (perfect) this.stats.perfectGuards++;
      this.showAccent(perfect ? '鏘！精準格擋' : '鏘！');
      this.sfx.play(perfect ? 'perfectGuard' : 'guard');
      this.shake(perfect ? 'perfectGuard' : 'guard');
    }
    // [舊代碼備查 2026-12-03] 舊版在這裡直接 this.hitCount++，一般格擋減傷後也算受擊（附錄 A1）。
    // 改由 resolvePlayerHit 決定是否計數，規則集中在 playerHit.ts 並有單元測試。
    const hit = resolvePlayerHit(amount, guard, this.ward, this.playerHp, this.timeMs);
    if (guard === 'perfect') return;
    if (hit.counted) this.stats.hits++;
    this.playerHp -= hit.taken;
    if (hit.absorbed) this.feedback.number(W * 0.42, H * 0.74, hit.absorbed, 'ward', this.timeMs);
    if (hit.taken) this.feedback.number(W * 0.34, H * 0.78, hit.taken, 'player', this.timeMs);
    if (guard === 'none') {
      this.spark(W / 2, H * 0.72, hit.taken ? 0xf08266 : teal, 230);
      const heavy = amount >= moveTable.charge.damage;
      this.shake(!hit.taken ? 'wardHit' : heavy ? 'heavy' : 'hurt');
      if (heavy) this.hitStop(hitStopMs.heavyHit);
    }
    this.sfx.play(this.ward.energy > 0 ? 'hurtWard' : 'hurt');
  }

  /**
   * Boss 出招：排程（何時出哪一招）交給 bossScript.ts，這裡只負責每招開始與生效時的演出和傷害。
   * [舊代碼備查 2026-12-03] 舊版用三元運算式寫死前搖：
   *   const lead = move === 'charge' ? this.chargeMs : move === 'bell' ? (phase === 1 ? 1600 : 1200) : move === 'ribbon' ? 950 : 720;
   * 換成 moveTable 後，新增招式或調數值只改表，不必改這個函式。
   */
  private attack() {
    const phase = this.boss.phase;
    const started = beginNextMove(this.script, phase, this.timeMs, !!this.orb);
    if (started === 'lantern') this.lanternReleaseAt = this.script.moveAt;
    if (started === 'charge') {
      this.lanternReleaseAt = this.timeMs + 720;
      this.bellHits = 0;
      this.chargeX = this.bossSprite.x;
      this.sfx.play('chargeStart');
    }
    if (started === 'bell') this.sfx.play('bellStart');
    if (started === 'ribbon') {
      this.ribbonRush = false;
      this.ribbonHits = 0;
      this.sfx.play('ribbonStart');
    }
    if (this.script.move === 'ribbon' && !this.ribbonRush && this.script.moveAt - this.timeMs <= rushMs) {
      this.ribbonRush = true;
      this.sfx.play('ribbonRush');
    }
    const due = dueMove(this.script, this.timeMs);
    if (!due) return;
    if (due === 'charge') {
      this.chargeBurstAt = this.timeMs;
      this.lanternReleaseAt = -1000;
      this.showAccent('轟——！');
      this.sfx.play('chargeBurst');
      this.damage(moveTable.charge.damage, 'charge');
    }
    if (due === 'ribbon') {
      this.ribbonExit = { ...this.anchor(90, -297), at: this.timeMs };
      this.showAccent('唰——！');
    }
    if (due === 'lantern') {
      const { x, y } = this.bellPoint(0);
      this.triggerBrideMotion(0.66);
      this.showAccent('叮鈴——');
      this.orb = { x, y, fromX: x, fromY: y, born: this.timeMs, duration: scriptTiming.lanternFlightMs[phase] };
      this.sfx.play('lanternRelease');
    }
    if (due === 'bell' || due === 'ribbon') this.damage(moveTable[due].damage, due);
    finishMove(this.script, phase, this.timeMs);
  }

  private animateFire() {
    const orb = this.orb;
    if (orb) {
      const t = Math.min(1, (this.timeMs - orb.born) / orb.duration);
      const path = lanternPath(orb, t, W, H);
      orb.x = path.x;
      orb.y = path.y;
      if (t === 1) {
        this.orb = undefined;
        if (!this.controls.warding) this.lanternArrival = { x: orb.x, y: orb.y, at: this.timeMs };
        this.damage(moveTable.lantern.damage, 'lantern');
      }
    }
  }

  update(_time: number, dt: number) {
    if (this.mode === 'title') {
      const t = _time / 1000;
      this.bossSprite.x = 829 + Math.sin(t * 0.75) * 5;
      this.bossSprite.y = 688 + Math.sin(t * 1.4) * 3;
      this.bossSprite.setScale(0.39);
      this.draw(t);
      return;
    }
    if (this.mode !== 'fight') return;
    const inputStep = Math.min(dt, 64);
    const counterTime = this.script.move === 'ribbon' && this.script.moveAt - this.timeMs <= rushMs;
    const step = inputStep * (counterTime ? ribbonSlowFactor : 1);
    this.realMs += inputStep;
    // [舊代碼備查 2026-12-03] if (this.guardContact && this.realMs - this.guardContact.at < guardStop(this.guardContact.perfect))
    // 頓幀原本只給格擋用，改成通用的 hitStopUntil，破咒、揭面、重擊也能共用。
    if (this.realMs < this.hitStopUntil) {
      this.draw(this.timeMs / 1000);
      this.updateHud();
      return;
    }
    this.timeMs += step;
    const beforeWard = this.ward.energy;
    stepWard(this.ward, this.timeMs, step);
    if (beforeWard < this.ward.energy && this.timeMs - step <= this.ward.resumeAt) this.sfx.play('wardRecharge');
    if (this.interrupt && this.timeMs >= this.interrupt.at + 180) {
      this.interrupt = undefined;
      this.lanternReleaseAt = -1000;
      if (breakSeal(this.boss, this.timeMs)) this.sealBroken();
    }
    const { warding, held } = this.controls;
    this.swordRise = Phaser.Math.Linear(this.swordRise, warding ? 1 : 0, Math.min(1, step / 75));
    this.leftRise = Phaser.Math.Linear(this.leftRise, held && !warding ? 1 : 0, Math.min(1, step / 75));
    const t = this.timeMs / 1000;
    const move = this.script.move;
    this.bossSprite.x = move === 'charge' ? this.chargeX
      : 650 + Math.sin(t * 1.75) * (this.boss.phase === 1 ? 52 : 81);
    const recoil = Math.max(0, this.recoilUntil - this.timeMs) / 570;
    const flinch = this.interrupt ? Math.sin(Math.PI * (this.timeMs - this.interrupt.at) / 180) : 0;
    this.bossSprite.y = 599 + Math.sin(t * 2) * 7 - (move === 'ribbon' ? 19 : 0) - recoil * 11;
    this.bossSprite.x += recoil * 25 + flinch * 18;
    this.bossSprite.setScale(0.32);
    this.bossSprite.rotation = (move === 'bell' ? -0.055 : Math.sin(t * 2) * 0.017) + recoil * 0.12 + flinch * 0.10;
    refreshSeal(this.boss, this.timeMs);
    if (held && !warding && this.realMs >= this.nextShot) this.fire();
    this.animateFire();
    if (this.boss.hp <= 0 || this.playerHp <= 0) {
      const win = this.playerHp > 0;
      this.stats.timeMs = this.timeMs;
      this.showPanel(win ? 'win' : 'loss', win ? '冥婚曲終' : '你被留在喜堂', settlementText(this.stats), '重入喜堂');
      return;
    }
    if (this.boss.phase === 1 && this.boss.hp <= tuning.maxBossHp / 2 && this.script.move === 'idle') {
      this.boss.phase = 2;
      this.orb = undefined;
      this.interrupt = undefined;
      startTurn(this.script, this.timeMs);
      this.speak('既來了，\n就留下喝杯喜酒。');
      this.lanternReleaseAt = -1000;
      this.sfx.play('phaseTurn');
      this.shake('unveil');
    }
    this.attack();
    const pose = this.boss.seal > 0 ? 'bride' : 'bride-unveiled';
    const elapsed = this.interrupt?.poseTime ?? (this.script.move === 'charge' ? this.chargePoseTime() : this.timeMs - this.lanternReleaseAt);
    const blend = this.interrupt ? Math.max(0, 1 - (this.timeMs - this.interrupt.at) / 180) : 1;
    const cast = this.liveRigs.length ? 0 : bellCastFrame(elapsed);
    const frame = brideMotionFrame(this.timeMs - this.motionStart, this.motionStrength);
    const texture = cast > 0 ? pose + '-cast-' + cast : frame === 0 ? pose : pose + '-motion-' + frame;
    this.bossSprite.setTexture(texture);
    this.bossSprite.setDisplaySize(327.68, 491.52);
    const drawRig = this.liveRigs.length > 0 && liveCastActive(elapsed);
    this.bossSprite.setVisible(!drawRig);
    this.liveRigs.forEach((rig, index) => rig.draw(this.bossSprite, elapsed, drawRig && index === Number(this.boss.seal === 0), blend, flinch));
    this.draw(t);
    this.updateHud();
  }

  private updateHud() {
    refreshHud({
      bossHp: this.boss.hp, playerHp: this.playerHp, ward: this.ward.energy, phase: this.boss.phase,
      warding: this.controls.warding, held: this.controls.held,
    });
  }

  private draw(t: number) {
    const fx = this.fx.clear();
    for (const mote of this.flames) {
      fx.fillStyle(gold, 0.15 + (1 + Math.sin(t + mote.phase)) * 0.12);
      fx.fillCircle(mote.x + Math.sin(t * 0.6 + mote.phase) * 17, mote.y - (t * 9 + mote.phase) % 95, 1.5);
    }
    if (this.mode !== 'fight') return;
    this.feedback.draw(t * 1000);
    this.drawEnemyText();
    const shot = this.shotTrail;
    const kick = shot ? Math.max(0, (shot.until - this.timeMs) / 106) : 0;
    const sword = this.swordPose(this.timeMs);
    this.sword.setVisible(true).setDisplaySize(385, 257).setPosition(sword.x, sword.y).setRotation(sword.angle);
    const hand = this.throwPose(kick);
    this.throwHand.setVisible(true).setDisplaySize(345, 230).setPosition(hand.x, hand.y).setRotation(hand.angle);
    if (shot && this.timeMs < shot.until) {
      const age = 1 - (shot.until - this.timeMs) / 106;
      const tail = Math.max(0, age - 0.32);
      const x = Phaser.Math.Linear(shot.fromX, shot.x, age);
      const y = Phaser.Math.Linear(shot.fromY, shot.y, age);
      fx.lineStyle(2, gold, 0.85 * (1 - age)).lineBetween(
        Phaser.Math.Linear(shot.fromX, shot.x, tail), Phaser.Math.Linear(shot.fromY, shot.y, tail), x, y,
      );
      fx.fillStyle(0xffe2a2, 0.85 * (1 - age)).fillRect(x - 3, y - 7, 6, 14);
    }
    drawSoulSeal(fx, this.core, this.timeMs, this.boss.coreUntil, tuning.coreMs, this.soulHitAt);
    this.drawCoreGem(t);
    const move = this.script.move;
    if (move === 'bell') {
      const bell = this.boss.seal > 0 ? this.anchor(-122, -279) : this.anchor(-136, -373);
      for (let ring = 0; ring < 3; ring++) {
        const spread = (t * 1.9 + ring / 3) % 1;
        fx.lineStyle(2, gold, 0.75 * (1 - spread)).strokeEllipse(bell.x, bell.y, 26 + spread * 100, 18 + spread * 66);
      }
    }
    if (move === 'ribbon') {
      drawRibbonStrike(fx, this.anchor(90, -297), this.script.moveAt - this.timeMs, this.timeMs);
      const counter = this.ribbonTarget();
      if (counter) drawRibbonCounter(fx, counter, this.script.moveAt - this.timeMs, this.ribbonHits);
    } else if (this.ribbonExit) {
      const since = this.timeMs - this.ribbonExit.at;
      if (since >= 180) this.ribbonExit = undefined;
      else drawRibbonStrike(fx, this.ribbonExit, -since, this.timeMs);
    }
    const finished = drawLantern(fx, this.lanternSprite, {
      orb: this.orb, arrival: this.lanternArrival, burst: this.lanternBurst, contact: this.guardContact,
      timeMs: this.timeMs, realMs: this.realMs, width: W, height: H,
    });
    if (finished.arrival) this.lanternArrival = undefined;
    if (finished.burst) this.lanternBurst = undefined;
    if (this.guardContact) {
      if (this.realMs - this.guardContact.at >= guardEffectMs) this.guardContact = undefined;
      else drawGuardContact(fx, this.guardContact, this.realMs);
    }
    if (this.impact && this.timeMs < this.impact.until) {
      const { x, y, color, until } = this.impact;
      const strength = Math.min(1, (until - this.timeMs) / 165);
      fx.lineStyle(2, color, strength);
      for (let i = 0; i < 9; i++) {
        const angle = i * 0.698;
        const radius = 14 + (1 - strength) * 28;
        fx.lineBetween(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius,
          x + Math.cos(angle) * (radius + 13), y + Math.sin(angle) * (radius + 13));
      }
    }
    if (move === 'charge') {
      const life = Phaser.Math.Clamp((this.script.moveAt - this.timeMs) / moveTable.charge.lead[this.boss.phase], 0, 1);
      drawChargeRing(fx, this.bellPoint(this.chargePoseTime()), life, this.timeMs, this.bellHits, this.breakHits);
    }
    const burst = (this.timeMs - this.chargeBurstAt) / 430;
    if (burst >= 0 && burst < 1) {
      fx.fillStyle(0x2e1743, (1 - burst) * 0.46).fillRect(0, 0, W, H);
      fx.lineStyle(10 * (1 - burst) + 2, 0xd45a8f, (1 - burst) * 0.86)
        .strokeCircle(W / 2, H * 0.48, 32 + burst * W * 0.7);
    }
    const cursor = this.sights.clear();
    const { x, y } = this.aim;
    const hit = this.aimHit;
    const confirmed = !!hit && hit.until > this.timeMs && Math.hypot(x - hit.x, y - hit.y) < 20;
    drawCombatSight(cursor, this.throwOrigin(kick), this.aim, this.classifyAim(x, y),
      !this.controls.warding && (this.controls.held || this.timeMs < this.aimGuideUntil), confirmed);
  }

  private drawCoreGem(t: number) {
    const remaining = this.boss.coreUntil - this.timeMs;
    if (!this.boss.coreUntil || remaining <= -240) {
      this.soulCore.setVisible(false);
      return;
    }
    const { x, y } = this.core;
    const hit = Math.max(0, 1 - (this.timeMs - this.soulHitAt) / 180);
    const reveal = Phaser.Math.Clamp((tuning.coreMs - remaining) / 215, 0, 1);
    const fade = Phaser.Math.Clamp(1 + remaining / 240, 0, 1);
    const size = (34 + 39 * Phaser.Math.Easing.Back.Out(reveal) + hit * 8) * (0.38 + 0.62 * fade);
    const shear = Math.sin(t * 3.2) * 0.09;
    this.soulCore.setVisible(true).setPosition(x, y + (1 - reveal) * 9)
      .setDisplaySize(size * (1 + shear), size).setRotation(this.bossSprite.rotation + shear * 0.65)
      .setAlpha(Math.min(1, fade * (0.46 + reveal * 0.54)))
      .setTint(remaining < 750 ? 0xffdfae : 0xffffff);
  }
}

new Phaser.Game({
  type: Phaser.AUTO, parent: 'game', width: W, height: H,
  backgroundColor: '#10191a', scene: NightWatch,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
});
