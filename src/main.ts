import Phaser from 'phaser';
import { breakSeal, createEnemy, inEllipse, refreshSeal, shootEnemy, tuning } from './rules';
import { bakeBrideMotion, brideMotionFrame } from './brideMotion';
import { HitFeedback } from './hitFeedback';
import { bakeBellCast, bellCastFrame, bellCastAnchor } from './bellCast';
import { LiveBrideRig, liveCastActive, liveBellAnchor } from './liveBrideRig';
import { createWard, damageWard, guardedDamage, stepWard } from './ward';
import { connectTouchControls } from './touchControls';
import { drawCombatSight, type AimTarget } from './combatSight';
import { drawSoulSeal } from './soulSealFx';
import { drawRibbonStrike, drawRibbonCounter, ribbonCounterPoint, ribbonSlowFactor, rushMs } from './ribbonStrike';
import { BattleMusic } from './battleMusic';
import { drawGuardContact, guardEffectMs, guardQuality, guardStop, type GuardContact, type GuardSource } from './guardContact';
import './style.css';

const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  panel: element('panel'), title: element('title'), description: element('description'),
  action: element<HTMLButtonElement>('action'), mute: element<HTMLButtonElement>('mute'),
  phase: element('phase'), boss: element<HTMLProgressElement>('boss'),
  ward: element<HTMLProgressElement>('ward'), hp: element<HTMLProgressElement>('hp'), stance: element('stance'),
  fight: Array.from(document.querySelectorAll<HTMLElement>('.fight')),
};

type Mode = 'title' | 'fight' | 'pause' | 'win' | 'loss';
type Move = 'idle' | 'charge' | 'lantern' | 'bell' | 'ribbon' | 'turn';
type Orb = { x: number; y: number; born: number; duration: number; fromX: number; fromY: number };

const W = 1280;
const H = 720;
const gold = 0xffcf7a;
const teal = 0x82f9d1;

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
  private readonly chargeMs = 3000;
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
  private mode: Mode = 'title';
  private timeMs = 0;
  private realMs = 0;
  private playerHp = 100;
  private mouseButtons = 0;
  private touchButtons = 0;
  private resetTouch = () => {};
  private held = false;
  private aim = { x: 640, y: 420 };
  private nextShot = 0;
  private ward = createWard();
  private sword!: Phaser.GameObjects.Image;
  private warding = false;
  private swordRise = 0;
  private leftRise = 0;
  private guardImpactAt = -1000;
  private guardStart = -1000;
  private throwHand!: Phaser.GameObjects.Image;
  private guardPressedAt = -1000;
  private guardContact?: GuardContact;
  private interrupt?: { at: number; poseTime: number };
  private nextMove = 1200;
  private move: Move = 'idle';
  private moveAt = 0;
  private ribbonRush = false;
  private ribbonHits = 0;
  private ribbonExit?: { x: number; y: number; at: number };
  private pattern = 0;
  private hitCount = 0;
  private interruptCount = 0;
  private orb?: Orb;
  private lanternSprite!: Phaser.GameObjects.Image;
  private lanternArrival?: { x: number; y: number; at: number };
  private lanternBurst?: { x: number; y: number; at: number };
  private shotTrail?: { x: number; y: number; fromX: number; fromY: number; until: number };
  private impact?: { x: number; y: number; until: number; color: number };
  private music = new BattleMusic();
  private muted = false;
  private audio?: AudioContext;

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
    this.input.mouse?.disableContextMenu();
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => { if (!p.wasTouch) this.readPointer(p); });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.mode !== 'fight' || p.wasTouch) return;
      if (p.button === 1) { this.pause(); return; }
      this.readPointer(p);
      this.updateButtons(p.buttons);
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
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
    this.resetTouch = connectTouchControls({
      aim: (dx, dy) => {
        if (this.mode !== 'fight') return;
        const gain = 1.65 * W / Math.max(1, this.game.canvas.clientWidth);
        this.aimGuideUntil = this.timeMs + 730;
        this.aim.x = Phaser.Math.Clamp(this.aim.x + dx * gain, 0, W);
        this.aim.y = Phaser.Math.Clamp(this.aim.y + dy * gain, 0, H);
      },
      buttons: (buttons) => {
        this.touchButtons = buttons;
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
      this.audio ??= new AudioContext();
      void this.audio.resume();
      if (this.mode === 'pause') this.resume();
      else this.start();
    });
    element('theme-preview').addEventListener('click', () => {
      if (this.mode !== 'title') return;
      if (this.muted) ui.mute.click();
      this.music.play('title');
    });
    ui.mute.addEventListener('click', () => {
      this.muted = !this.muted;
      this.music.setMuted(this.muted);
      ui.mute.textContent = this.muted ? '聲音關閉' : '聲音開啟';
      ui.mute.setAttribute('aria-pressed', String(this.muted));
      ui.mute.blur();
    });
    ui.action.disabled = ['mortuary', 'bride', 'bride-unveiled', 'sword', 'throw-hand', 'lantern', 'soul-core'].some((key) => !this.textures.exists(key));
    if (ui.action.disabled) ui.description.textContent = '戰場素材載入失敗，請重新整理。';
  }

  private updateButtons(buttons: number) {
    this.mouseButtons = buttons;
    this.syncButtons();
  }

  private syncButtons() {
    const buttons = this.mouseButtons | this.touchButtons;
    this.held = this.mode === 'fight' && (buttons & 1) !== 0;
    const guarding = this.mode === 'fight' && (buttons & 2) !== 0;
    if (guarding && !this.warding) {
      this.guardStart = this.timeMs;
      this.guardPressedAt = this.realMs;
    }
    this.warding = guarding;
  }

  private readPointer(pointer: Phaser.Input.Pointer) {
    if (this.aim.x !== pointer.x || this.aim.y !== pointer.y) this.aimGuideUntil = this.timeMs + 730;
    this.aim.x = pointer.x;
    this.aim.y = pointer.y;
  }

  private start() {
    this.boss = createEnemy();
    this.timeMs = this.realMs = 0;
    this.playerHp = 100;
    this.nextShot = this.swordRise = this.leftRise = 0;
    this.guardImpactAt = this.guardStart = this.guardPressedAt = -1000;
    this.guardContact = undefined;
    this.ward = createWard();
    this.interrupt = undefined;
    this.nextMove = 1350;
    this.move = 'idle';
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
    this.moveAt = this.pattern = this.hitCount = this.interruptCount = 0;
    this.orb = this.impact = this.shotTrail = this.aimHit = undefined;
    this.aimGuideUntil = 0;
    this.ribbonExit = undefined;
    this.ribbonRush = false;
    this.ribbonHits = 0;
    this.soulHitAt = -10000;
    this.lanternBurst = this.lanternArrival = undefined;
    this.resume();
  }

  private resume() {
    this.mode = 'fight';
    this.music.play('battle');
    this.updateButtons(0);
    ui.action.blur();
    ui.panel.hidden = true;
    ui.fight.forEach((node) => { node.hidden = false; });
    this.input.setDefaultCursor('none');
  }

  private pause() {
    this.showPanel('pause', '喜堂歇息', '戰鬥暫停。回到喜堂就會繼續。', '繼續迎戰');
  }

  private showPanel(mode: Mode, title: string, description: string, action: string) {
    this.mode = mode;
    this.music.play(mode === 'pause' ? 'quiet' : 'title');
    element('theme-preview').hidden = true;
    this.resetTouch();
    this.updateButtons(0);
    this.input.setDefaultCursor('default');
    ui.fight.forEach((node) => { node.hidden = true; });
    this.sights.clear();
    this.feedback.hide();
    this.taunt.setVisible(false);
    this.cue.setVisible(false);
    this.sword.setVisible(false);
    this.throwHand.setVisible(false);
    this.lanternSprite.setVisible(false);
    this.soulCore.setVisible(false);
    this.accent.setVisible(false);
    ui.title.textContent = title;
    ui.description.textContent = description;
    ui.action.textContent = action;
    ui.panel.hidden = false;
    ui.action.focus({ preventScroll: true });
  }

  private tone(freq: number, end: number, seconds: number, gain: number, type: OscillatorType = 'sine') {
    if (this.muted || !this.audio) return;
    const now = this.audio.currentTime;
    const oscillator = this.audio.createOscillator();
    const envelope = this.audio.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(freq, now);
    oscillator.frequency.exponentialRampToValueAtTime(end, now + seconds);
    envelope.gain.setValueAtTime(0.001, now);
    envelope.gain.linearRampToValueAtTime(gain, now + 0.012);
    envelope.gain.exponentialRampToValueAtTime(0.001, now + seconds);
    oscillator.connect(envelope).connect(this.audio.destination);
    oscillator.start();
    oscillator.stop(now + seconds);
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
    this.move = 'idle';
    this.nextMove = this.timeMs + 2400;
    this.interruptCount++;
    this.spark(x, y, gold, 320);
    this.showAccent('鏘！');
    this.tone(920, 290, 0.23, 0.13, 'triangle');
  }

  private swordPose(at: number) {
    const elapsed = at - this.guardStart;
    const hit = Math.max(0, 1 - (at - this.guardImpactAt) / 220);
    const rebound = hit * Math.cos((1 - hit) * Math.PI * 2);
    const rest = { x: 1130, y: 784, angle: -0.08 };
    const ready = { x: 1050, y: 668, angle: 0.34 };
    if (!this.warding || elapsed >= 320) {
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
    const remaining = this.moveAt - this.timeMs;
    if (this.move !== 'ribbon' || remaining > rushMs || remaining <= 0) return undefined;
    return ribbonCounterPoint(this.anchor(90, -297), remaining);
  }

  private classifyAim(x: number, y: number): AimTarget {
    const ribbon = this.ribbonTarget();
    if (ribbon && inEllipse(x, y, ribbon.x, ribbon.y, 47, 47)) return 'ribbon';
    if (this.move === 'charge') {
      const bell = this.bellPoint(this.chargePoseTime());
      if (this.timeMs < this.moveAt && inEllipse(x, y, bell.x, bell.y, 40, 40)) return 'bell';
      return this.hitsBride(x, y) ? 'blocked' : 'none';
    }
    if (this.orb) {
      const radius = this.lanternRadius(this.orb);
      if (inEllipse(x, y, this.orb.x, this.orb.y, Math.max(21, radius), Math.max(23, radius * 1.12))) return 'lantern';
    }
    if (this.boss.seal > 0 && inEllipse(x, y, this.seal.x, this.seal.y, 25, 36)) return 'veil';
    if (this.boss.seal === 0 && inEllipse(x, y, this.core.x, this.core.y, 35, 32)) return 'core';
    return this.hitsBride(x, y) ? 'body' : 'none';
  }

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
      this.tone(430 + 150 * this.ribbonHits, 130, 0.16, 0.13, 'triangle');
      if (this.ribbonHits >= 2) {
        this.move = 'idle';
        this.nextMove = this.timeMs + 2200;
        this.recoilUntil = this.timeMs + 420;
        this.triggerBrideMotion(-0.50);
        this.showAccent('擊退！');
      }
    } else if (target === 'bell') {
      const bell = this.bellPoint(this.chargePoseTime());
      this.bellHits++;
      if (this.bellHits >= this.breakHits) this.stopCast(bell.x, bell.y);
      else {
        this.spark(bell.x, bell.y, gold, 175);
        this.tone(650 + this.bellHits * 86, 330, 0.13, 0.13, 'triangle');
      }
    } else if (target === 'blocked') {
      this.spark(x, y, 0x736187);
      this.showAccent('無效');
      this.tone(145, 88, 0.1, 0.065, 'triangle');
    } else if (target === 'lantern' && this.orb) {
      this.lanternBurst = { x: this.orb.x, y: this.orb.y, at: this.timeMs };
      this.orb = undefined;
      this.spark(x, y, gold, 235);
      this.tone(620, 160, 0.22, 0.10, 'triangle');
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
      this.tone(150, 85, 0.10, 0.08, 'triangle');
    } else {
      this.feedback.scenery(x, y, this.timeMs);
    }
    this.tone(330, 110, 0.065, 0.07, 'triangle');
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
    this.tone(780, 180, 0.33, 0.18, 'triangle');
    this.tone(65, 34, 0.4, 0.16);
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
    const cue = this.move === 'bell' ? '引魂鈴'
      : this.move === 'ribbon' ? this.ribbonTarget() ? '擊退 ' + this.ribbonHits + '/2 · ' + ((this.moveAt - this.timeMs) / ribbonSlowFactor / 1000).toFixed(1) + ' 秒' : '紅綢橫掃'
      : this.move === 'charge' ? '破咒 ' + this.bellHits + '/' + this.breakHits + ' · ' + (Math.max(0, this.moveAt - this.timeMs) / 1000).toFixed(1) + ' 秒'
      : this.boss.seal === 0 ? '魂印 · ' + Math.ceil((this.boss.coreUntil - this.timeMs) / 1000) + ' 秒' : '';
    this.cue.setVisible(!!cue);
    if (cue) this.cue.setText(cue).setPosition(this.bossSprite.x + 186, this.seal.y + (this.ribbonTarget() ? 28 : 109));
  }

  private spark(x: number, y: number, color: number, duration = 108) {
    this.impact = { x, y, color, until: this.timeMs + duration };
  }

  private damage(amount: number, source: GuardSource) {
    const result = guardQuality(this.warding, this.realMs - this.guardPressedAt);
    if (result !== 'none') {
      const perfect = result === 'perfect';
      this.guardImpactAt = this.timeMs;
      const sword = this.swordPose(this.timeMs);
      const c = Math.cos(sword.angle);
      const s = Math.sin(sword.angle);
      const x = sword.x - 151 * c + 115 * s;
      const y = sword.y - 151 * s - 115 * c;
      this.guardContact = { x, y, at: this.realMs, source, perfect };
      if (source === 'ribbon') this.ribbonExit = undefined;
      if (source === 'charge') this.chargeBurstAt = -10000;
      this.showAccent(perfect ? '鏘！精準格擋' : '鏘！');
      this.tone(perfect ? 1100 : 820, 240, 0.19, 0.16, 'triangle');
      if (perfect) return;
      amount = guardedDamage(amount);
    }
    this.hitCount++;
    const { absorbed, overflow } = damageWard(this.ward, amount, this.timeMs);
    const taken = Math.min(this.playerHp, overflow);
    this.playerHp -= taken;
    if (absorbed) this.feedback.number(W * 0.42, H * 0.74, absorbed, 'ward', this.timeMs);
    if (taken) this.feedback.number(W * 0.34, H * 0.78, taken, 'player', this.timeMs);
    if (result === 'none') this.spark(W / 2, H * 0.72, taken ? 0xf08266 : teal, 230);
    this.tone(this.ward.energy > 0 ? 255 : 97, 39, 0.23, 0.19, 'triangle');
  }
  private attack() {
    if (this.move === 'idle' && !this.orb && this.timeMs >= this.nextMove) {
      const sequence: Move[] = this.boss.phase === 1
        ? ['lantern', 'charge', 'bell', 'lantern', 'ribbon'] : ['ribbon', 'lantern', 'charge', 'bell'];
      this.move = sequence[this.pattern++ % sequence.length];
      const lead = this.move === 'charge' ? this.chargeMs : this.move === 'bell' ? (this.boss.phase === 1 ? 1600 : 1200)
        : this.move === 'ribbon' ? 950 : 720;
      this.moveAt = this.timeMs + lead;
      if (this.move === 'lantern') this.lanternReleaseAt = this.moveAt;
      if (this.move === 'charge') {
        this.lanternReleaseAt = this.timeMs + 720;
        this.bellHits = 0;
        this.chargeX = this.bossSprite.x;
        this.tone(175, 67, 0.68, 0.17, 'triangle');
      }
      if (this.move === 'bell') this.tone(65, 210, 0.55, 0.16, 'triangle');
      if (this.move === 'ribbon') {
        this.ribbonRush = false;
        this.ribbonHits = 0;
        this.tone(83, 48, 0.42, 0.21);
      }
    }
    if (this.move === 'ribbon' && !this.ribbonRush && this.moveAt - this.timeMs <= rushMs) {
      this.ribbonRush = true;
      this.tone(480, 72, 0.26, 0.16, 'triangle');
    }
    if (this.move === 'idle' || this.timeMs < this.moveAt) return;
    if (this.move === 'charge') {
      this.chargeBurstAt = this.timeMs;
      this.lanternReleaseAt = -1000;
      this.showAccent('轟——！');
      this.tone(71, 26, 0.47, 0.26, 'triangle');
      this.damage(38, 'charge');
    }
    if (this.move === 'ribbon') {
      this.ribbonExit = { ...this.anchor(90, -297), at: this.timeMs };
      this.showAccent('唰——！');
    }
    if (this.move === 'lantern') {
      const { x, y } = this.bellPoint(0);
      this.triggerBrideMotion(0.66);
      this.showAccent('叮鈴——');
      this.orb = { x, y, fromX: x, fromY: y, born: this.timeMs, duration: this.boss.phase === 1 ? 1550 : 1190 };
      this.tone(124, 255, 0.35, 0.12, 'triangle');
    }
    if (this.move === 'bell' || this.move === 'ribbon') {
      this.damage(this.move === 'bell' ? 20 : 25, this.move);
    }
    this.move = 'idle';
    this.nextMove = this.timeMs + (this.boss.phase === 1 ? 1820 : 1180);
  }

  private animateFire() {
    const orb = this.orb;
    if (orb) {
      const t = Math.min(1, (this.timeMs - orb.born) / orb.duration);
      const path = this.lanternPath(orb, t);
      orb.x = path.x;
      orb.y = path.y;
      if (t === 1) {
        this.orb = undefined;
        if (!this.warding) this.lanternArrival = { x: orb.x, y: orb.y, at: this.timeMs };
        this.damage(12, 'lantern');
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
    const counterTime = this.move === 'ribbon' && this.moveAt - this.timeMs <= rushMs;
    const step = inputStep * (counterTime ? ribbonSlowFactor : 1);
    this.realMs += inputStep;
    if (this.guardContact && this.realMs - this.guardContact.at < guardStop(this.guardContact.perfect)) {
      this.draw(this.timeMs / 1000);
      this.refreshHud();
      return;
    }
    this.timeMs += step;
    const beforeWard = this.ward.energy;
    stepWard(this.ward, this.timeMs, step);
    if (beforeWard < this.ward.energy && this.timeMs - step <= this.ward.resumeAt) this.tone(210, 530, 0.24, 0.13, 'sine');
    if (this.interrupt && this.timeMs >= this.interrupt.at + 180) {
      this.interrupt = undefined;
      this.lanternReleaseAt = -1000;
      if (breakSeal(this.boss, this.timeMs)) this.sealBroken();
    }
    this.swordRise = Phaser.Math.Linear(this.swordRise, this.warding ? 1 : 0, Math.min(1, step / 75));
    this.leftRise = Phaser.Math.Linear(this.leftRise, this.held && !this.warding ? 1 : 0, Math.min(1, step / 75));
    const t = this.timeMs / 1000;
    this.bossSprite.x = this.move === 'charge' ? this.chargeX
      : 650 + Math.sin(t * 1.75) * (this.boss.phase === 1 ? 52 : 81);
    const recoil = Math.max(0, this.recoilUntil - this.timeMs) / 570;
    const flinch = this.interrupt ? Math.sin(Math.PI * (this.timeMs - this.interrupt.at) / 180) : 0;
    this.bossSprite.y = 599 + Math.sin(t * 2) * 7 - (this.move === 'ribbon' ? 19 : 0) - recoil * 11;
    this.bossSprite.x += recoil * 25 + flinch * 18;
    this.bossSprite.setScale(0.32);
    this.bossSprite.rotation = (this.move === 'bell' ? -0.055 : Math.sin(t * 2) * 0.017) + recoil * 0.12 + flinch * 0.10;
    refreshSeal(this.boss, this.timeMs);
    if (this.held && !this.warding && this.realMs >= this.nextShot) this.fire();
    this.animateFire();
    if (this.boss.hp <= 0 || this.playerHp <= 0) {
      const win = this.playerHp > 0;
      this.showPanel(win ? 'win' : 'loss', win ? '冥婚曲終' : '你被留在喜堂',
        '用時 ' + (this.timeMs / 1000).toFixed(1) + ' 秒　｜　打斷 ' + this.interruptCount + '　｜　受擊 ' + this.hitCount, '重入喜堂');
      return;
    }
    if (this.boss.phase === 1 && this.boss.hp <= 1200 && this.move === 'idle') {
      this.boss.phase = 2;
      this.orb = undefined;
      this.interrupt = undefined;
      this.move = 'turn';
      this.speak('既來了，\n就留下喝杯喜酒。');
      this.lanternReleaseAt = -1000;
      this.moveAt = this.timeMs + 1350;
      this.tone(70, 35, 0.78, 0.24);
    }
    this.attack();
    const pose = this.boss.seal > 0 ? 'bride' : 'bride-unveiled';
    const elapsed = this.interrupt?.poseTime ?? (this.move === 'charge' ? this.chargePoseTime() : this.timeMs - this.lanternReleaseAt);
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
    this.refreshHud();
  }

  private refreshHud() {
    ui.boss.value = this.boss.hp;
    ui.hp.value = this.playerHp;
    ui.ward.value = this.ward.energy;
    ui.phase.textContent = this.boss.phase === 1 ? '一階' : '二階';
    ui.stance.textContent = this.warding ? '橫劍格擋' : this.held ? '擲符' : '待命';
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
    if (this.move === 'bell') {
      const bell = this.boss.seal > 0 ? this.anchor(-122, -279) : this.anchor(-136, -373);
      for (let ring = 0; ring < 3; ring++) {
        const spread = (t * 1.9 + ring / 3) % 1;
        fx.lineStyle(2, gold, 0.75 * (1 - spread)).strokeEllipse(bell.x, bell.y, 26 + spread * 100, 18 + spread * 66);
      }
    }
    if (this.move === 'ribbon') {
      drawRibbonStrike(fx, this.anchor(90, -297), this.moveAt - this.timeMs, this.timeMs);
      const counter = this.ribbonTarget();
      if (counter) drawRibbonCounter(fx, counter, this.moveAt - this.timeMs, this.ribbonHits);
    } else if (this.ribbonExit) {
      const since = this.timeMs - this.ribbonExit.at;
      if (since >= 180) this.ribbonExit = undefined;
      else drawRibbonStrike(fx, this.ribbonExit, -since, this.timeMs);
    }
    this.drawLantern();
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
    if (this.move === 'charge') this.drawCharge();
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
      !this.warding && (this.held || this.timeMs < this.aimGuideUntil), confirmed);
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

  private drawCharge() {
    const fx = this.fx;
    const { x, y } = this.bellPoint(this.chargePoseTime());
    const life = Phaser.Math.Clamp((this.moveAt - this.timeMs) / this.chargeMs, 0, 1);
    const color = life > 0.3 ? 0xffdd76 : 0xff8c68;
    const phase = this.timeMs / 1000;

    for (let i = 0; i < 20; i++) {
      const flow = (phase * 1.8 + i / 20) % 1;
      const angle = i * 2.4 + flow * 0.65;
      const radius = 22 + (1 - flow) * 162;
      const px = x + Math.cos(angle) * radius;
      const py = y + Math.sin(angle) * radius * 0.83;
      fx.fillStyle(i % 4 === 0 ? 0x8054a2 : 0x281439, Math.sin(flow * Math.PI) * 0.73);
      fx.fillCircle(px, py, 4 + 12 * (1 - flow));
    }

    const outer = 46 + life * 45;
    fx.lineStyle(6, 0x201321, 0.86).strokeCircle(x, y, outer);
    fx.lineStyle(3.5, color, 0.93).strokeCircle(x, y, outer);
    fx.lineStyle(2, color, 0.52 + Math.sin(phase * 15) * 0.18).strokeCircle(x, y, 45);
    for (let i = 0; i < this.breakHits; i++) {
      const angle = -Math.PI / 2 + i * Math.PI * 2 / this.breakHits;
      fx.lineStyle(5, i < this.bellHits ? 0xf5ffe1 : 0x62405a, 0.98).beginPath()
        .arc(x, y, 38, angle + 0.09, angle + 0.86).strokePath();
    }
  }

  private lanternRadius(orb: Orb) {
    const progress = Math.min(1, (this.timeMs - orb.born) / orb.duration);
    return 15 + progress ** 2 * 39 + progress ** 7 * 74;
  }

  private lanternPath(orb: Orb, progress: number) {
    const distance = 0.7 * progress + 0.3 * progress ** 3;
    return {
      x: Phaser.Math.Linear(orb.fromX, W / 2, distance),
      y: Phaser.Math.Linear(orb.fromY, H * 0.66, distance ** 1.16),
    };
  }

  private drawLantern() {
    const orb = this.orb;
    this.lanternSprite.setVisible(!!orb).setAlpha(1);
    const fx = this.fx;
    if (orb) {
      const radius = this.lanternRadius(orb);
      const distance = Math.min(1, (this.timeMs - orb.born) / orb.duration);
      const age = (this.timeMs - orb.born) / 1000;
      let tailX = orb.x;
      let tailY = orb.y;
      for (let i = 1; i <= 8; i++) {
        const sample = Math.max(0, distance - i * 0.017);
        const path = this.lanternPath(orb, sample);
        const x = path.x + Math.sin(age * 13 - i * 0.7) * i * 0.85;
        const y = path.y;
        fx.lineStyle(Math.max(1, radius * 0.16 - i * 0.4), 0xe85243, 0.40 - i * 0.04)
          .lineBetween(tailX, tailY, x, y);
        fx.fillStyle(0xffab6f, 0.42 - i * 0.04).fillCircle(x - i * 1.2, y - i * 2.4, 1 + radius * 0.035);
        tailX = x;
        tailY = y;
      }
      fx.fillStyle(0xb5353a, 0.17).fillCircle(orb.x, orb.y, radius * 1.55);
      fx.fillStyle(0xff502b, 0.12).fillCircle(orb.x, orb.y, radius * 1.25);
      this.lanternSprite.setPosition(orb.x, orb.y).setDisplaySize(radius * 3, radius * 3)
        .setRotation(Math.sin(age * 10) * 0.13);
    }
    const arrival = this.lanternArrival;
    if (!orb && arrival) {
      const t = Math.max(0, (this.timeMs - arrival.at) / 195);
      if (t >= 1) {
        this.lanternArrival = undefined;
      } else {
        const size = 384 + t * 158;
        const x = arrival.x + t * 17;
        const y = arrival.y - t * 32;
        this.lanternSprite.setVisible(true).setPosition(x, y).setDisplaySize(size, size)
          .setRotation(t * 0.08).setAlpha(1 - t * t);
        fx.fillStyle(0xf05140, 0.22 * (1 - t)).fillCircle(x, y, size * 0.38);
      }
    }
    const contact = this.guardContact;
    if (!orb && contact?.source === 'lantern') {
      const age = this.realMs - contact.at;
      const hold = guardStop(contact.perfect);
      if (age < hold + 250) {
        const slide = Math.max(0, (age - hold) / 250);
        const size = 270 - 125 * slide;
        this.lanternSprite.setVisible(true).setPosition(contact.x + slide * 238, contact.y + slide * 28)
          .setDisplaySize(size, size).setRotation(0.19 + slide * 0.7).setAlpha(1 - slide ** 1.45);
      }
    }
    const burst = this.lanternBurst;
    if (!burst) return;
    const progress = (this.timeMs - burst.at) / 390;
    if (progress >= 1) {
      this.lanternBurst = undefined;
      return;
    }
    const life = 1 - progress;
    fx.lineStyle(2, 0xff9b52, life).strokeCircle(burst.x, burst.y, 12 + progress * 60);
    for (let i = 0; i < 13; i++) {
      const angle = i * 2.39996 + progress * 0.25;
      const travel = (12 + i * 1.8) * (0.4 + progress * 2.7);
      const x = burst.x + Math.cos(angle) * travel;
      const y = burst.y + Math.sin(angle) * travel + progress ** 2 * 36;
      fx.fillStyle(i % 3 === 0 ? gold : 0xa32d39, life)
        .fillTriangle(x - 4, y - 1, x + 6, y - 4 + progress * 10, x + 2, y + 3);
    }
  }
}

new Phaser.Game({
  type: Phaser.AUTO, parent: 'game', width: W, height: H,
  backgroundColor: '#10191a', scene: NightWatch,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
});