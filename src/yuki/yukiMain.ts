import { isGameMuted, saveGameMuted } from '../gamePreferences';
// 《寒夜雪女：冰霜靈堂》第三關戰鬥主控台（100% 共用第一章／第二章玩家底座與觸控／HUD／大招框架）。
import '../style.css';
import Phaser from 'phaser';
import { createCandleFlicker, ensureGlowTexture, lanternSpots, type CandleFlicker } from '../candleLight';
import { combatArt, combatSwordPose, combatThrowOrigin, combatThrowPose } from '../combatForeground';
import { drawCombatSight, type AimTarget } from '../combatSight';
import { drawGuardContact, guardQuality, guardStop, perfectGuardMs, type GuardContact } from '../guardContact';
import { HitFeedback } from '../hitFeedback';
import { enterFullscreenLandscape, setupLayout } from '../layout';
import { resolvePlayerHit } from '../playerHit';
import { PlayerInput } from '../playerInput';
import { createRageMeter, fanService, paradeLayout, paradeTargetAt } from '../rageEasterEgg';
import { healPlayer, inEllipse, type DifficultyMode } from '../rules';
import { Sfx } from '../sfx';
import { drawSoulSeal } from '../soulSealFx';
import { cycleTarget, defaultElemental, defaultTalisman, keyTarget, resolveThrow, toggleTarget, type ElementalTalisman } from '../talismanChoice';
import {
  drawElementalBursts,
  drawFlyingTalismans,
  TALISMAN_SPECS,
  type ElementalBurst,
  type FlyingTalisman,
  type TalismanElement,
} from '../talismanFx';
import { connectTouchControls } from '../touchControls';
import { drawUltimateExplosion, ULTIMATE_REGISTRY, type GestureNode, type UltimateExplosionFx } from '../ultimates';
import { createWard, stepWard, type Ward } from '../ward';
import { PuppetAudio } from '../puppet/puppetAudio';
import {
  applyIceParryReflect,
  applyYukiShot,
  createYukiBoss,
  inYukiChest,
  yukiAttackAt,
  yukiAttackTiming,
  yukiDifficultyModes,
  yukiTuning,
  type YukiBossState,
} from './yukiRules';

const W = 1280;
const H = 720;

interface YukiProjectile {
  kind: 'iceParry' | 'void';
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  born: number;
  duration: number;
  phaseSeed: number;
  side: -1 | 1;
  punished?: boolean;
  sprite?: Phaser.GameObjects.Image;
}

interface FrostWave {
  born: number;
  windupMs: number;
  cores: { side: -1 | 1; x: number; y: number; hp: number }[];
}

interface ParadeUnit {
  kind: 'minion' | 'lion';
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  born: number;
  duration: number;
  size: number;
  hp: number;
  sprite?: Phaser.GameObjects.Image;
}

function projPoint(p: YukiProjectile, now: number) {
  const t = (now - p.born) / p.duration;
  if (t < 0 || t >= 1) return undefined;
  return {
    x: p.fromX + (p.toX - p.fromX) * t + p.side * Math.sin(Math.PI * t) * 78,
    y: p.fromY + (p.toY - p.fromY) * t,
    hitRadius: 34 + t * 18,
  };
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

class YukiStageScene extends Phaser.Scene {
  private readonly audio = new PuppetAudio();
  private readonly sfx = new Sfx();
  private readonly inputState = new PlayerInput();
  private readonly rageMeter = createRageMeter();

  private difficulty: DifficultyMode = 'novice';
  private stageState: 'title' | 'battle' | 'paused' | 'victory' | 'defeat' = 'title';
  private boss: YukiBossState = createYukiBoss();
  private ward: Ward = createWard();
  private playerHp = 250;
  private maxPlayerHp = 250;
  private spirit = 45;
  private readonly maxSpirit = 100;

  private selectedTalisman: TalismanElement = defaultTalisman;
  private lastElemental: ElementalTalisman = defaultElemental;
  private lastShotAt = 0;
  private hitStopUntil = 0;
  private battleStartAt = 0;
  private lastClock = 0;
  private muted = false;

  private ultActive = false;
  private ultEndAt = 0;
  private ultHitNodes = new Set<number>();
  private ultExplosion?: UltimateExplosionFx;

  private stats = { parries: 0, hits: 0, guards: 0, perfectGuards: 0, interrupts: 0 };

  private bossSprite!: Phaser.GameObjects.Image;
  private poseSprite!: Phaser.GameObjects.Image;
  private rageSprite!: Phaser.GameObjects.Image;
  private sword!: Phaser.GameObjects.Image;
  private throwHand!: Phaser.GameObjects.Image;
  private attackCue!: Phaser.GameObjects.Text;
  private attackCueUntil = 0;
  private swordRise = 0;
  private throwRise = 0;
  private lastThrowAt = -1000;

  private fxBack!: Phaser.GameObjects.Graphics;
  private fxFront!: Phaser.GameObjects.Graphics;
  private sightGfx!: Phaser.GameObjects.Graphics;
  private feedback!: HitFeedback;
  private candles: { outer: Phaser.GameObjects.Image; core: Phaser.GameObjects.Image; flicker: CandleFlicker }[] = [];
  private snowflakes = Array.from({ length: 42 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    r: 1.5 + Math.random() * 2.5,
    vy: 26 + Math.random() * 44,
    drift: Math.random() * 6,
  }));

  private projectiles: YukiProjectile[] = [];
  private frostWaves: FrostWave[] = [];
  private paradeUnits: ParadeUnit[] = [];
  private paradeUntil = 0;
  private talismans: FlyingTalisman[] = [];
  private bursts: ElementalBurst[] = [];
  private reflects: { fromX: number; fromY: number; toX: number; toY: number; born: number; duration: number }[] = [];
  private guardContacts: GuardContact[] = [];

  private nextAttackAt = 0;
  private attackIndex = 0;
  private castAnimStart = 0;
  private castAnimUntil = 0;
  private chargeUntil = 0;
  private chargeHits = 0;

  private pointerX = W / 2;
  private pointerY = H * 0.42;
  private bossRecoilAt = -1000;
  private bossFlashUntil = 0;
  private coreHitAt = -1000;
  private bossCenterX = combatArt.boss.centerX;
  private bossCenterY = combatArt.boss.feetY - combatArt.boss.height / 2;
  private resetTouch = () => {};

  private dom!: {
    play: HTMLElement; panel: HTMLElement; title: HTMLElement; desc: HTMLElement;
    action: HTMLButtonElement; challenge: HTMLButtonElement; bossHud: HTMLElement;
    bossBar: HTMLProgressElement; phaseLabel: HTMLElement; hud: HTMLElement;
    wardBar: HTMLProgressElement; hpBar: HTMLProgressElement; spiritBar: HTMLProgressElement;
    spiritVal: HTMLElement; pill: HTMLElement; stance: HTMLElement; keys: HTMLElement;
    mute: HTMLButtonElement; inputMode: HTMLButtonElement; touchUlt: HTMLButtonElement;
  };

  constructor() {
    super('YukiStage');
  }

  preload() {
    this.load.image('yuki-bg-base', 'art/mortuary.webp');
    for (const k of ['idle', 'mid', 'strike', 'recover']) {
      this.load.image('yuki-p1-' + k, 'assets/yuki/yuki-p1-' + k + '.webp');
    }
    for (const k of ['idle', 'raise', 'mid', 'strike']) {
      this.load.image('yuki-p2-' + k, 'assets/yuki/yuki-p2-' + k + '.webp');
    }
    this.load.image('yuki-rage', 'assets/yuki/yuki-rage.webp');
    this.load.image('yuki-lantern-ice', 'assets/yuki/yuki-lantern-ice.webp');
    this.load.image('yuki-lantern-void', 'assets/yuki/yuki-lantern-void.webp');
    this.load.image('yuki-parade-minion', 'assets/yuki/yuki-parade-minion.webp');
    this.load.image('yuki-parade-lion', 'assets/yuki/yuki-parade-lion.webp');
    this.load.image('sword', 'art/peachwood-sword.webp');
    this.load.image('throw-hand', 'art/talisman-left-hand.webp');
  }

  create() {
    this.input.mouse?.disableContextMenu();
    this.bindDom();

    const bg = this.add.image(W / 2, H / 2, 'yuki-bg-base');
    bg.setScale(Math.max(W / bg.width, H / bg.height)).setTint(0x6fb4e8).setDepth(0);
    this.add.rectangle(W / 2, H / 2, W, H, 0x051428, 0.56).setDepth(0.2);

    const glow = ensureGlowTexture(this.textures);
    this.candles = lanternSpots.map((spot, i) => ({
      outer: this.add.image(spot.x, spot.y, glow).setBlendMode(Phaser.BlendModes.ADD).setDepth(0.35),
      core: this.add.image(spot.x, spot.y, glow).setBlendMode(Phaser.BlendModes.ADD).setDepth(0.36),
      flicker: createCandleFlicker(1009 + i * 7919),
    }));

    this.fxBack = this.add.graphics().setDepth(1);
    this.bossSprite = this.add.image(this.bossCenterX, this.bossCenterY, 'yuki-p1-idle')
      .setDisplaySize(combatArt.boss.width, combatArt.boss.height).setDepth(1.5);
    this.poseSprite = this.add.image(this.bossCenterX, this.bossCenterY, 'yuki-p1-mid')
      .setDisplaySize(combatArt.boss.width, combatArt.boss.height).setDepth(1.6).setVisible(false);
    this.rageSprite = this.add.image(this.bossCenterX, this.bossCenterY, 'yuki-rage')
      .setDisplaySize(combatArt.boss.width, combatArt.boss.height).setDepth(1.7).setVisible(false);
    this.fxFront = this.add.graphics().setDepth(2.5);
    this.sword = this.add.image(0, 0, 'sword').setOrigin(combatArt.sword.originX, combatArt.sword.originY).setDepth(3).setVisible(false);
    this.throwHand = this.add.image(0, 0, 'throw-hand').setOrigin(combatArt.hand.originX, combatArt.hand.originY).setDepth(3).setVisible(false);
    this.sightGfx = this.add.graphics().setDepth(5);
    this.attackCue = this.add.text(W / 2, H - 184, '', {
      fontFamily: '"Microsoft JhengHei", sans-serif', fontSize: '25px', fontStyle: 'bold',
      color: '#e0f2fe', stroke: '#07111e', strokeThickness: 6,
    }).setOrigin(0.5).setDepth(5).setVisible(false);
    this.feedback = new HitFeedback(this);

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      this.pointerX = p.x;
      this.pointerY = p.y;
      if (this.ultActive) this.checkUltNodeHover(p.x, p.y);
    });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.pointerX = p.x;
      this.pointerY = p.y;
      if (this.stageState !== 'battle') return;
      this.inputState.mouseButtons = p.buttons;
      if (this.ultActive) this.checkUltNodeHover(p.x, p.y);
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      this.inputState.mouseButtons = p.buttons;
    });

    this.input.keyboard?.on('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (this.stageState === 'battle') this.togglePause(true);
        else if (this.stageState === 'paused') this.togglePause(false);
        return;
      }
      if (this.stageState !== 'battle') return;
      if (e.key === '1') this.setTalisman(keyTarget(this.selectedTalisman, 'fire'));
      else if (e.key === '2') this.setTalisman(keyTarget(this.selectedTalisman, 'thunder'));
      else if (e.key === '3') this.setTalisman(keyTarget(this.selectedTalisman, 'wind'));
      else if (e.key.toLowerCase() === 'q') this.setTalisman(cycleTarget(this.selectedTalisman));
      else if (e.key.toLowerCase() === 'e') this.tryStartUltimate();
      else if (e.key.toLowerCase() === 'm') this.toggleMute();
    });
    window.addEventListener('layout:portrait', () => {
      if (this.stageState === 'battle') this.togglePause(true);
    });

    this.dom.action.disabled = false;
    this.syncHud();
  }

  private bindDom() {
    this.dom = {
      play: $('play'), panel: $('panel'), title: $('title'), desc: $('description'),
      action: $('action'), challenge: $('challenge'), bossHud: $('boss-hud'),
      bossBar: $('boss'), phaseLabel: $('phase'), hud: $('hud'),
      wardBar: $('ward'), hpBar: $('hp'), spiritBar: $('spirit'),
      spiritVal: $('spirit-val'), pill: $('element-pill'), stance: $('stance'),
      keys: $('keys'), mute: $('mute'), inputMode: $('input-mode'), touchUlt: $('touch-ult'),
    };
    this.dom.action.onclick = () => {
      if (window.matchMedia('(pointer: coarse)').matches) void enterFullscreenLandscape();
      if (this.stageState === 'paused') this.togglePause(false);
      else this.startBattle('novice');
    };
    this.dom.challenge.onclick = () => {
      if (window.matchMedia('(pointer: coarse)').matches) void enterFullscreenLandscape();
      this.startBattle('challenge');
    };
    this.dom.mute.onclick = () => this.toggleMute();
    if (isGameMuted()) this.toggleMute();

    this.resetTouch = connectTouchControls({
      aim: (dx, dy) => {
        this.pointerX = Phaser.Math.Clamp(this.pointerX + dx * 1.45, 24, W - 24);
        this.pointerY = Phaser.Math.Clamp(this.pointerY + dy * 1.45, 24, H - 24);
        if (this.ultActive) this.checkUltNodeHover(this.pointerX, this.pointerY);
      },
      buttons: (mask) => { this.inputState.touchButtons = mask; },
      pause: () => this.togglePause(this.stageState === 'battle'),
      toggleElement: () => this.setTalisman(toggleTarget(this.selectedTalisman, this.lastElemental)),
      setElement: (el) => this.setTalisman(el),
      triggerUlt: () => this.tryStartUltimate(),
    });
  }

  private toggleMute() {
    this.muted = !this.muted;
    this.audio.setMuted(this.muted);
    saveGameMuted(this.muted);
    this.dom.mute.setAttribute('aria-pressed', String(this.muted));
    this.dom.mute.textContent = this.muted ? '聲音關閉' : '聲音開啟';
  }

  private togglePause(pause: boolean) {
    if (pause && this.stageState === 'battle') {
      this.stageState = 'paused';
      this.inputState.reset();
      this.resetTouch();
      this.audio.stopBgm();
      this.setFightVisible(false);
      this.dom.title.textContent = '靈堂暫歇';
      this.dom.desc.textContent = '寒氣未散，按下繼續回到冰霜靈堂對決。';
      this.dom.action.textContent = '繼續戰鬥';
      this.dom.challenge.hidden = true;
    } else if (!pause && this.stageState === 'paused') {
      this.stageState = 'battle';
      this.audio.startBgm(() => this.boss.phase);
      this.setFightVisible(true);
    }
  }

  private setFightVisible(show: boolean) {
    for (const el of [this.dom.bossHud, this.dom.hud, this.dom.keys, $('touch-controls')]) {
      el.hidden = !show;
    }
    this.dom.panel.hidden = show;
  }

  private setTalisman(next: TalismanElement) {
    this.selectedTalisman = next;
    if (next !== 'basic') this.lastElemental = next;
    const spec = TALISMAN_SPECS[next];
    this.dom.pill.textContent = `${spec.label} [1/2/3/Q]`;
    this.dom.pill.style.borderColor = `#${spec.color.toString(16).padStart(6, '0')}`;
  }

  private startBattle(mode: DifficultyMode) {
    this.difficulty = mode;
    this.stageState = 'battle';
    this.boss = createYukiBoss();
    this.ward = createWard();
    this.maxPlayerHp = yukiDifficultyModes[mode].maxPlayerHp;
    this.playerHp = this.maxPlayerHp;
    this.spirit = 45;
    this.selectedTalisman = defaultTalisman;
    this.lastElemental = defaultElemental;
    this.stats = { parries: 0, hits: 0, guards: 0, perfectGuards: 0, interrupts: 0 };
    this.clearObjects();
    this.ultActive = false;
    this.ultExplosion = undefined;
    this.rageMeter.reset();
    this.feedback.reset();
    this.inputState.reset();
    this.castAnimStart = this.castAnimUntil = this.chargeUntil = this.paradeUntil = 0;
    this.chargeHits = 0;
    this.bossSprite.setTexture('yuki-p1-idle').setAlpha(1).clearTint();
    this.poseSprite.setVisible(false);
    this.rageSprite.setVisible(false);

    this.battleStartAt = performance.now();
    this.lastClock = 0;
    this.attackIndex = 0;
    this.nextAttackAt = yukiAttackTiming.firstMs;
    this.audio.startBgm(() => this.boss.phase);

    this.setFightVisible(true);
    this.dom.panel.classList.remove('chapter-screen', 'puppet-title', 'yuki-title', 'win-panel', 'yuki-victory');
    this.dom.bossBar.max = this.boss.maxHp;
    this.dom.hpBar.max = this.maxPlayerHp;
    this.setTalisman('basic');
    this.dom.stance.textContent = '橫劍彈反「冰魂靈燈」，火符可破寒氣蓄力！';
    this.syncHud();
  }

  private clearObjects() {
    this.projectiles.forEach((p) => p.sprite?.destroy());
    this.projectiles = [];
    this.paradeUnits.forEach((u) => u.sprite?.destroy());
    this.paradeUnits = [];
    this.frostWaves = [];
    this.talismans = [];
    this.bursts = [];
    this.reflects = [];
    this.guardContacts = [];
  }

  private showEnd(win: boolean) {
    this.stageState = win ? 'victory' : 'defeat';
    this.audio.stopBgm();
    this.inputState.reset();
    this.resetTouch();
    this.ultActive = false;
    this.clearObjects();
    this.poseSprite.setVisible(false);
    this.rageSprite.setVisible(false);
    this.sword.setVisible(false);
    this.throwHand.setVisible(false);
    this.attackCue.setVisible(false);
    const sec = ((performance.now() - this.battleStartAt) / 1000).toFixed(1);

    this.setFightVisible(false);
    this.dom.panel.classList.toggle('win-panel', win);
    this.dom.panel.classList.toggle('yuki-victory', win);
    this.dom.title.textContent = win ? '寒霧散盡 · 雪女歸寂' : '冰封魂滅 · 敗走靈堂';
    this.dom.desc.innerHTML =
      `${yukiDifficultyModes[this.difficulty].label}　｜　用時 ${sec} 秒　｜　彈反冰燈 ${this.stats.parries}　｜　破咒 ${this.stats.interrupts}<br>`
      + `受擊 ${this.stats.hits} 次　｜　格擋 ${this.stats.guards} 次（精準 ${this.stats.perfectGuards} 次）`;
    this.dom.action.innerHTML = '再戰寒夜雪女 <span aria-hidden="true">↗</span>';
    this.dom.challenge.hidden = false;
  }

  private syncHud() {
    this.dom.bossBar.value = this.boss.hp;
    this.dom.phaseLabel.textContent = this.boss.phase === 1 ? '一階 · 寒氣' : '二階 · 冰晶覺醒';
    this.dom.wardBar.value = this.ward.energy;
    this.dom.hpBar.value = this.playerHp;
    this.dom.spiritBar.value = this.spirit;
    this.dom.spiritVal.textContent = String(Math.floor(this.spirit));
    const canUlt = this.spirit >= ULTIMATE_REGISTRY.five_elements_star.spiritCost && !this.ultActive;
    this.dom.touchUlt.disabled = !canUlt;
    this.dom.touchUlt.classList.toggle('ready', canUlt);
    this.dom.touchUlt.style.setProperty('--charge', String(Math.min(1, this.spirit / ULTIMATE_REGISTRY.five_elements_star.spiritCost)));
  }

  private tryStartUltimate() {
    const def = ULTIMATE_REGISTRY.five_elements_star;
    if (this.ultActive || this.spirit < def.spiritCost) return;
    this.spirit -= def.spiritCost;
    this.ultActive = true;
    this.ultEndAt = performance.now() + def.durationMs;
    this.ultHitNodes.clear();
    this.audio.playParryClang();
    this.dom.stance.textContent = '【五行五芒星陣】滑過五個光點連成大陣！';
  }

  private checkUltNodeHover(px: number, py: number) {
    const nodes = ULTIMATE_REGISTRY.five_elements_star.nodes;
    nodes.forEach((n, idx) => {
      if (!this.ultHitNodes.has(idx) && Math.hypot(px - n.x, py - n.y) <= 52) {
        this.ultHitNodes.add(idx);
        this.sfx.play('coreHit');
        this.bursts.push({ x: n.x, y: n.y, born: this.lastClock, duration: 400, element: 'fire' });
        if (this.ultHitNodes.size === nodes.length) this.finishUltimate(true);
      }
    });
  }

  private finishUltimate(full: boolean) {
    this.ultActive = false;
    const def = ULTIMATE_REGISTRY.five_elements_star;
    const dmg = full ? def.fullDamage : def.partialDamage;
    this.cameras.main.flash(340, 250, 220, 120);
    this.cameras.main.shake(280, 0.014);
    this.audio.playParryClang();
    this.ultExplosion = { born: this.lastClock, duration: 950, fullPower: full };

    const floor = this.boss.phase === 1 ? yukiTuning.phase2Threshold : 0;
    const applied = Math.max(0, Math.min(this.boss.hp - floor, dmg));
    this.boss.hp -= applied;
    this.bossRecoilAt = this.lastClock;
    this.bossFlashUntil = this.lastClock + 180;
    this.coreHitAt = this.lastClock;
    this.feedback.number(this.bossCenterX, this.bossCenterY - 40, applied, 'core', this.lastClock);
    if (this.boss.phase === 1 && this.boss.hp <= yukiTuning.phase2Threshold) this.enterPhase2(this.lastClock);
    if (this.boss.hp <= 0) this.showEnd(true);
  }

  update(_time: number, delta: number) {
    this.fxBack.clear();
    this.fxFront.clear();
    this.sightGfx.clear();

    // 飄雪環境光影
    for (const s of this.snowflakes) {
      s.y = (s.y + s.vy * (delta / 1000)) % H;
      s.x = (s.x + Math.sin(s.y * 0.02 + s.drift) * 0.4 + W) % W;
      this.fxBack.fillStyle(0xe0f2fe, 0.45).fillCircle(s.x, s.y, s.r);
    }
    if (this.stageState !== 'battle') return;

    const realMs = performance.now();
    const inHitStop = realMs < this.hitStopUntil;
    const paradeSlow = this.lastClock < this.paradeUntil ? 0.25 : 1;
    const scale = this.ultActive ? ULTIMATE_REGISTRY.five_elements_star.bulletTimeScale : paradeSlow;
    const dt = inHitStop ? 0 : Math.min(50, delta) * scale;
    const now = this.lastClock += dt;
    this.attackCue.setVisible(now < this.attackCueUntil);

    if (this.ultActive && realMs >= this.ultEndAt) this.finishUltimate(false);
    this.inputState.sync(true, now, realMs);
    stepWard(this.ward, now, dt);

    for (const c of this.candles) {
      const k = c.flicker.step(dt);
      c.outer.setScale(0.78 * (0.9 + k * 0.2)).setAlpha(0.32 * k).setTint(0x38bdf8);
      c.core.setScale(0.26 * (0.9 + k * 0.15)).setAlpha(0.6 * k).setTint(0xe0f2fe);
    }

    const recoil = Math.max(0, 1 - (now - this.bossRecoilAt) / 210) ** 2;
    const staggered = now < this.boss.staggerUntil;
    this.bossCenterX = combatArt.boss.centerX + Math.sin(now * 0.0016) * 24 + recoil * 14;
    this.bossCenterY = combatArt.boss.feetY - combatArt.boss.height / 2 + Math.sin(now * 0.0022) * 7 + (staggered ? 12 : 0);

    this.updateBossPose(now);

    const ease = Math.min(1, dt / 75);
    this.swordRise = Phaser.Math.Linear(this.swordRise, Number(this.inputState.warding), ease);
    this.throwRise = Phaser.Math.Linear(this.throwRise, Number(this.inputState.held && !this.inputState.warding), ease);

    const spec = TALISMAN_SPECS[this.selectedTalisman];
    if (!inHitStop && !this.ultActive && this.inputState.held && !this.inputState.warding && realMs - this.lastShotAt >= spec.cooldownMs) {
      this.lastShotAt = realMs;
      this.lastThrowAt = now;
      const { element, fallback } = resolveThrow(this.selectedTalisman, this.spirit, (e) => TALISMAN_SPECS[e].spiritCost);
      if (fallback) this.setTalisman('basic');
      else this.spirit = Math.max(0, this.spirit - TALISMAN_SPECS[element].spiritCost);
      this.sfx.play('throw');
      const origin = combatThrowOrigin(combatThrowPose(1, this.throwRise));
      this.talismans.push({
        fromX: origin.x, fromY: origin.y, toX: this.pointerX, toY: this.pointerY,
        born: now, duration: element === 'wind' ? 115 : 145, element, spinSign: Math.random() < 0.5 ? -1 : 1,
      });
      this.resolveShotImpact(this.pointerX, this.pointerY, element, now);
    }
    if (this.stageState !== 'battle') return;

    if (!inHitStop && !this.ultActive && !staggered && now >= this.nextAttackAt && this.reflects.length === 0 && now >= this.paradeUntil) {
      this.startAttack(now);
    }

    if (this.chargeUntil > 0 && now >= this.chargeUntil) {
      this.chargeUntil = 0;
      const g = guardQuality(this.inputState.warding, realMs - this.inputState.guardPressedAt);
      const hit = resolvePlayerHit(32, g, this.ward, this.playerHp, now);
      this.playerHp -= hit.taken;
      if (hit.counted) {
        this.stats.hits++;
        this.cameras.main.shake(200, 0.012);
        this.feedback.number(W / 2, H * 0.55, hit.taken, 'player', now);
        if (this.playerHp <= 0) { this.showEnd(false); return; }
      } else {
        this.stats.guards++;
        this.sfx.play('blocked');
        this.guardContacts.push({ at: now, x: W / 2, y: H * 0.55, source: 'bell', perfect: g === 'perfect' });
      }
    }

    this.updateProjectiles(now, realMs);
    if (this.stageState !== 'battle') return;
    this.updateFrostWaves(now, realMs);
    if (this.stageState !== 'battle') return;
    this.updateParade(now);
    if (this.stageState !== 'battle') return;
    this.updateReflects(now);
    if (this.stageState !== 'battle') return;

    if (now < this.chargeUntil || staggered) {
      drawSoulSeal(this.fxFront, { x: this.bossCenterX, y: this.bossCenterY - 60 }, now, Math.max(this.chargeUntil, this.boss.staggerUntil), yukiAttackTiming.chargeWindupMs, this.coreHitAt);
    }

    if (this.ultActive) this.drawUltimateNodes(now);
    drawFlyingTalismans(this.fxFront, this.talismans, now);
    drawElementalBursts(this.fxFront, this.bursts, now);
    if (this.ultExplosion) {
      drawUltimateExplosion(this.fxFront, this.ultExplosion, now);
      if (now - this.ultExplosion.born > this.ultExplosion.duration) this.ultExplosion = undefined;
    }
    for (const c of this.guardContacts) drawGuardContact(this.fxFront, c, now);
    this.guardContacts = this.guardContacts.filter((c) => now - c.at < 980);
    this.feedback.draw(now);

    if (this.inputState.warding) {
      this.fxFront.lineStyle(5, 0x7dd3fc, 0.78).beginPath().arc(W / 2, H + 40, 220, Math.PI * 1.18, Math.PI * 1.82).strokePath();
    }

    const aim = this.resolveAim(this.pointerX, this.pointerY);
    const guard = this.guardContacts[this.guardContacts.length - 1];
    const sword = combatSwordPose(now, this.inputState.warding, this.inputState.guardStart, this.swordRise, guard?.at ?? -1000);
    this.sword.setVisible(true).setDisplaySize(combatArt.sword.width, combatArt.sword.height).setPosition(sword.x, sword.y).setRotation(sword.angle);
    const flick = Math.max(0, 1 - (now - this.lastThrowAt) / combatArt.throwKickMs);
    const hand = combatThrowPose(flick, this.throwRise);
    this.throwHand.setVisible(true).setDisplaySize(combatArt.hand.width, combatArt.hand.height).setPosition(hand.x, hand.y).setRotation(hand.angle);
    const origin = combatThrowOrigin(hand);
    drawCombatSight(this.sightGfx, origin, { x: this.pointerX, y: this.pointerY }, aim.target, true, now - this.coreHitAt < 120, TALISMAN_SPECS[this.selectedTalisman].color);
    this.syncHud();
  }

  private updateBossPose(now: number) {
    const pKey = this.boss.phase === 1 ? 'yuki-p1-' : 'yuki-p2-';
    const flash = now < this.bossFlashUntil;
    this.bossSprite.setPosition(this.bossCenterX, this.bossCenterY).setTexture(pKey + 'idle');
    if (flash) this.bossSprite.setTint(0xbae6fd);
    else this.bossSprite.clearTint();

    if (now < this.paradeUntil) {
      this.rageSprite.setVisible(true).setPosition(this.bossCenterX, this.bossCenterY);
      this.bossSprite.setAlpha(0.1);
      this.poseSprite.setVisible(false);
      return;
    }
    this.rageSprite.setVisible(false);

    if (now < this.castAnimUntil) {
      const p = (now - this.castAnimStart) / Math.max(1, this.castAnimUntil - this.castAnimStart);
      const frame = this.boss.phase === 1
        ? (p < 0.35 ? 'mid' : p < 0.72 ? 'strike' : 'recover')
        : (p < 0.35 ? 'raise' : p < 0.7 ? 'mid' : 'strike');
      this.poseSprite.setVisible(true).setPosition(this.bossCenterX, this.bossCenterY).setTexture(pKey + frame).setAlpha(Math.sin(p * Math.PI));
      this.bossSprite.setAlpha(1 - Math.sin(p * Math.PI) * 0.85);
    } else {
      this.poseSprite.setVisible(false);
      this.bossSprite.setAlpha(1);
    }
  }

  private drawUltimateNodes(now: number) {
    const nodes = ULTIMATE_REGISTRY.five_elements_star.nodes;
    this.fxFront.fillStyle(0x040812, 0.45).fillRect(0, 0, W, H);
    const hitList = [...this.ultHitNodes];
    for (let i = 1; i < hitList.length; i++) {
      const a = nodes[hitList[i - 1]];
      const b = nodes[hitList[i]];
      this.fxFront.lineStyle(4, 0xfacc15, 0.92).lineBetween(a.x, a.y, b.x, b.y);
    }
    nodes.forEach((n: GestureNode, idx: number) => {
      const done = this.ultHitNodes.has(idx);
      const pulse = 30 + Math.sin(now * 0.012 + idx) * 4;
      this.fxFront.fillStyle(n.color, done ? 0.85 : 0.28).fillCircle(n.x, n.y, pulse);
      this.fxFront.lineStyle(3, done ? 0xffffff : n.color, 0.95).strokeCircle(n.x, n.y, pulse);
    });
  }

  private resolveAim(x: number, y: number): { target: AimTarget } {
    for (const u of this.paradeUnits) {
      if (u.hp > 0 && u.sprite && Math.hypot(x - u.sprite.x, y - u.sprite.y) <= u.size * 0.52) return { target: 'parade' };
    }
    for (const w of this.frostWaves) {
      for (const c of w.cores) {
        if (c.hp > 0 && Math.hypot(x - c.x, y - c.y) <= 50) return { target: 'ribbon' };
      }
    }
    for (const l of this.projectiles) {
      const pt = projPoint(l, this.lastClock);
      if (pt && Math.hypot(x - pt.x, y - pt.y) <= pt.hitRadius) {
        return { target: l.kind === 'iceParry' ? 'blocked' : 'lantern' };
      }
    }
    const coreOpen = this.lastClock < this.chargeUntil || this.lastClock < this.boss.staggerUntil;
    if (coreOpen && inEllipse(x, y, this.bossCenterX, this.bossCenterY - 60, 48, 48)) return { target: 'core' };
    if (inEllipse(x, y, this.bossCenterX, this.bossCenterY + 10, 120, 210)) return { target: 'body' };
    return { target: 'none' };
  }

  private resolveShotImpact(x: number, y: number, element: TalismanElement, now: number) {
    for (const u of this.paradeUnits) {
      if (u.hp <= 0 || !u.sprite || Math.hypot(x - u.sprite.x, y - u.sprite.y) > u.size * 0.52) continue;
      u.hp -= element === 'fire' ? 2 : 1;
      this.bursts.push({ x, y, born: now, duration: 300, element });
      if (u.hp <= 0) {
        u.sprite.destroy();
        u.sprite = undefined;
        this.sfx.play('lanternBreak');
        this.spirit = Math.min(this.maxSpirit, this.spirit + 8);
      }
      return;
    }

    for (const w of this.frostWaves) {
      for (const c of w.cores) {
        if (c.hp <= 0 || Math.hypot(x - c.x, y - c.y) > 52) continue;
        const dmg = Math.round(9 * (element === 'fire' ? 1.65 : 1));
        c.hp = Math.max(0, c.hp - dmg);
        this.bursts.push({ x: c.x, y: c.y, born: now, duration: 300, element });
        this.feedback.number(c.x, c.y, dmg, 'boss', now);
        if (c.hp === 0) this.sfx.play('interrupt');
        return;
      }
    }

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const l = this.projectiles[i];
      const pt = projPoint(l, now);
      if (!pt || Math.hypot(x - pt.x, y - pt.y) > pt.hitRadius) continue;
      if (l.kind === 'void') {
        if (!l.punished) {
          l.punished = true;
          this.playerHp = Math.max(0, this.playerHp - 12);
          this.feedback.number(pt.x, pt.y, 12, 'player', now);
          this.cameras.main.shake(120, 0.008);
          this.dom.stance.textContent = '誤射「幽冥煞燈」遭到反噬！改用橫劍格擋！';
          if (this.playerHp <= 0) this.showEnd(false);
        }
        return;
      }
      this.sfx.play('blocked');
      return;
    }

    const aim = this.resolveAim(x, y);
    if (aim.target === 'none') return;

    if (fanService) {
      const u = 0.5 + (x - this.bossCenterX) / combatArt.boss.width;
      const v = 0.5 + (y - this.bossCenterY) / combatArt.boss.height;
      const coreOpen = now < this.chargeUntil || now < this.boss.staggerUntil;
      if (inYukiChest(u, v, this.boss.phase) && this.rageMeter.hit(now, this.boss.phase, coreOpen) === 'trigger') {
        this.startYukiParade(now);
      }
    }

    const isCore = aim.target === 'core';
    if (isCore && now < this.chargeUntil) {
      this.chargeHits += element === 'fire' ? 2 : 1;
      if (this.chargeHits >= yukiAttackTiming.chargeNeedHits) {
        this.chargeUntil = 0;
        this.boss.staggerUntil = now + yukiTuning.staggerMs;
        this.stats.interrupts++;
        this.sfx.play('interrupt');
        this.dom.stance.textContent = '寒氣蓄力擊破！雪女陷入冰碎硬直！';
      }
    }

    const out = applyYukiShot(this.boss, isCore, element, now);
    this.spirit = Math.min(this.maxSpirit, this.spirit + out.spiritGain);
    this.bursts.push({ x, y, born: now, duration: 320, element });
    if (out.damageDealt > 0) {
      this.bossRecoilAt = now;
      this.bossFlashUntil = now + 75;
      if (isCore) {
        this.coreHitAt = now;
        this.sfx.play('coreHit');
        this.feedback.number(x, y, out.damageDealt, 'core', now);
      } else {
        this.sfx.play('bossHit');
        this.feedback.number(x, y, out.damageDealt, 'boss', now);
      }
    }
    if (out.triggeredPhase2) this.enterPhase2(now);
    if (this.boss.hp <= 0) this.showEnd(true);
  }

  private enterPhase2(now: number) {
    this.clearObjects();
    this.chargeUntil = 0;
    this.attackIndex = 0;
    this.nextAttackAt = now + yukiAttackTiming.phaseTurnMs;
    this.cameras.main.flash(320, 56, 189, 248);
    this.cameras.main.shake(260, 0.012);
    this.hitStopUntil = performance.now() + 210;
    this.dom.stance.textContent = '【二階冰晶覺醒】雙燈連發與寒潮冰刃來襲！';
  }

  private startYukiParade(now: number) {
    this.paradeUntil = now + 580;
    this.showAttackCue('雪夜百鬼夜行 · 射落雪妖與冰獅！', now, 1800);
    this.dom.stance.textContent = '無禮道士！雪女發怒召喚「雪夜百鬼夜行」！';
    for (let i = 0; i < paradeLayout.length; i++) {
      const target = paradeTargetAt(i, 'counter', W, H);
      const isLion = i === paradeLayout.length - 1;
      const sprite = this.add.image(target.x, target.y, isLion ? 'yuki-parade-lion' : 'yuki-parade-minion')
        .setDepth(2.8).setDisplaySize(target.size, target.size);
      this.paradeUnits.push({
        kind: isLion ? 'lion' : 'minion',
        fromX: target.x, fromY: target.y, toX: W / 2 + (i - 2.5) * 90, toY: H * 0.56,
        born: now + i * 70, duration: 520, size: isLion ? 130 : 92, hp: isLion ? 2 : 1, sprite,
      });
    }
  }

  private updateParade(now: number) {
    for (let i = this.paradeUnits.length - 1; i >= 0; i--) {
      const u = this.paradeUnits[i];
      if (u.hp <= 0 || !u.sprite) { this.paradeUnits.splice(i, 1); continue; }
      const p = (now - u.born) / u.duration;
      if (p < 0) continue;
      if (p >= 1) {
        u.sprite.destroy();
        this.paradeUnits.splice(i, 1);
        this.playerHp = Math.max(0, this.playerHp - 10);
        this.stats.hits++;
        this.feedback.number(W / 2, H * 0.5, 10, 'player', now);
        if (this.playerHp <= 0) { this.showEnd(false); return; }
        continue;
      }
      const x = Phaser.Math.Linear(u.fromX, u.toX, p);
      const y = Phaser.Math.Linear(u.fromY, u.toY, p);
      const s = u.size * (0.7 + p * 0.75);
      u.sprite.setPosition(x, y).setDisplaySize(s, s);
    }
  }

  private startAttack(now: number) {
    const phase = this.boss.phase;
    const idx = this.attackIndex++;
    const atk = yukiAttackAt(phase, idx);
    const rec = yukiAttackTiming.recoveryMs[phase];
    const side: -1 | 1 = idx % 2 === 0 ? -1 : 1;

    if (atk === 'frostCharge') {
      this.chargeUntil = now + yukiAttackTiming.chargeWindupMs;
      this.chargeHits = 0;
      this.castAnimStart = now;
      this.castAnimUntil = this.chargeUntil;
      this.nextAttackAt = this.chargeUntil + rec;
      this.showAttackCue('凝霜破咒 · 連射魂印 5 次打斷（火符雙倍）', now, 1800);
      return;
    }
    if (atk === 'frostWave') {
      const windupMs = yukiAttackTiming.waveWindupMs[phase];
      this.castAnimStart = now;
      this.castAnimUntil = now + windupMs;
      this.frostWaves.push({
        born: now, windupMs,
        cores: [
          { side: -1, x: 280, y: H * 0.42, hp: yukiTuning.frostCoreMaxHp },
          { side: 1, x: W - 280, y: H * 0.42, hp: yukiTuning.frostCoreMaxHp },
        ],
      });
      this.nextAttackAt = this.castAnimUntil + rec;
      this.showAttackCue('寒潮冰刃 · 射爆冰核或橫劍格擋', now, windupMs);
      return;
    }

    this.castAnimStart = now;
    this.castAnimUntil = now + yukiAttackTiming.castMs;
    const rel = now + yukiAttackTiming.windupMs;
    const kind = atk === 'voidLantern' ? 'void' : 'iceParry';
    let last = this.spawnProjectile(kind, rel, side);
    if (atk === 'duetLantern') last = this.spawnProjectile('void', rel + yukiAttackTiming.duetDelayMs, -side as -1 | 1);
    this.nextAttackAt = last.born + last.duration + rec;
    this.showAttackCue(atk === 'duetLantern' ? '雙燈齊飛 · 擋青冰燈，避開紫煞燈'
      : kind === 'iceParry' ? '冰魂靈燈 · 橫劍彈反！' : '幽冥煞燈 · 切勿誤射，請格擋！', now, 1100);
  }

  private showAttackCue(text: string, now: number, duration: number) {
    this.attackCueUntil = now + duration;
    this.attackCue.setText(text).setVisible(true);
  }

  private spawnProjectile(kind: YukiProjectile['kind'], now: number, side: -1 | 1) {
    const p: YukiProjectile = {
      kind,
      fromX: this.bossCenterX + side * 95,
      fromY: this.bossCenterY - 20,
      toX: W / 2 + side * 200,
      toY: H * (kind === 'iceParry' ? 0.48 : 0.36),
      born: now,
      duration: kind === 'iceParry' ? yukiAttackTiming.iceFlightMs : yukiAttackTiming.voidFlightMs,
      phaseSeed: Math.random() * 6,
      side,
    };
    this.projectiles.push(p);
    return p;
  }

  private updateProjectiles(now: number, realMs: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const l = this.projectiles[i];
      const p = (now - l.born) / l.duration;
      if (p < 0) continue;
      const pt = projPoint(l, now);
      const lx = pt?.x ?? l.toX;
      const ly = pt?.y ?? l.toY;
      const r = 18 + Math.min(1, p) * 24;
      const parry = l.kind === 'iceParry';
      l.sprite ??= this.add.image(lx, ly, parry ? 'yuki-lantern-ice' : 'yuki-lantern-void').setDepth(2.7);
      l.sprite.setPosition(lx, ly).setDisplaySize(r * 2.6, r * 2.6).setRotation(Math.sin(now / 150 + l.phaseSeed) * 0.12);

      const perfect = parry && l.born + l.duration - now <= perfectGuardMs;
      this.sightGfx.lineStyle(perfect ? 4 : 2, perfect ? 0xffffff : (parry ? 0x38bdf8 : 0xc084fc), perfect ? 0.95 : 0.65)
        .strokeCircle(lx, ly, r + 8);

      if (p >= 1) {
        this.projectiles.splice(i, 1);
        l.sprite.destroy();
        const g = guardQuality(this.inputState.warding, realMs - this.inputState.guardPressedAt);
        const hit = resolvePlayerHit(parry ? 22 : 16, g, this.ward, this.playerHp, now);
        this.playerHp -= hit.taken;
        if (hit.counted) {
          this.stats.hits++;
          this.cameras.main.shake(150, 0.008);
          this.feedback.number(lx, ly - 24, hit.taken, 'player', now);
          if (this.playerHp <= 0) { this.showEnd(false); return; }
        } else {
          this.stats.guards++;
          if (g === 'perfect') this.stats.perfectGuards++;
          this.guardContacts.push({ at: now, x: lx, y: ly - 15, source: 'lantern', perfect: g === 'perfect' });
          this.hitStopUntil = Math.max(this.hitStopUntil, realMs + guardStop(g === 'perfect'));
          if (parry) {
            this.stats.parries++;
            this.audio.playParryClang();
            this.reflects.push({ fromX: lx, fromY: ly, toX: this.bossCenterX, toY: this.bossCenterY - 40, born: now, duration: 280 });
          } else {
            this.spirit = Math.min(this.maxSpirit, this.spirit + 8);
            this.sfx.play('blocked');
          }
        }
      }
    }
  }

  private updateFrostWaves(now: number, realMs: number) {
    for (let i = this.frostWaves.length - 1; i >= 0; i--) {
      const w = this.frostWaves[i];
      const p = Math.min(1, (now - w.born) / w.windupMs);
      const alive = w.cores.filter((c) => c.hp > 0);
      if (alive.length === 0) { this.frostWaves.splice(i, 1); continue; }
      for (const c of alive) {
        const rad = 45 + p * 85;
        this.fxFront.fillStyle(0x0284c7, 0.28).fillCircle(c.x, c.y, rad);
        this.fxFront.lineStyle(3, 0xbae6fd, 0.85).strokeCircle(c.x, c.y, rad);
        this.fxFront.lineStyle(2, 0xfef08a, 0.9).strokeCircle(c.x, c.y, 26);
      }
      if (p >= 1) {
        this.frostWaves.splice(i, 1);
        const g = guardQuality(this.inputState.warding, realMs - this.inputState.guardPressedAt);
        const hit = resolvePlayerHit(alive.length * 12, g, this.ward, this.playerHp, now, { perfectAsNormal: true });
        this.playerHp -= hit.taken;
        if (hit.counted) {
          this.stats.hits++;
          this.cameras.main.shake(170, 0.009);
          this.feedback.number(W / 2, H * 0.42, hit.taken, 'player', now);
          if (this.playerHp <= 0) { this.showEnd(false); return; }
        } else {
          this.stats.guards++;
          this.sfx.play('blocked');
          this.guardContacts.push({ at: now, x: W / 2, y: H * 0.42, source: 'ribbon', perfect: false });
        }
      }
    }
  }

  private updateReflects(now: number) {
    for (let i = this.reflects.length - 1; i >= 0; i--) {
      const rf = this.reflects[i];
      const p = (now - rf.born) / rf.duration;
      const x = Phaser.Math.Linear(rf.fromX, rf.toX, Math.min(1, p));
      const y = Phaser.Math.Linear(rf.fromY, rf.toY, Math.min(1, p));
      this.fxFront.fillStyle(0x7dd3fc, 0.95).fillCircle(x, y, 22);
      if (p >= 1) {
        this.reflects.splice(i, 1);
        const out = applyIceParryReflect(this.boss, now);
        this.spirit = Math.min(this.maxSpirit, this.spirit + out.spiritGain);
        this.bossRecoilAt = now;
        this.bossFlashUntil = now + 130;
        this.coreHitAt = now;
        this.sfx.play('coreHit');
        this.feedback.number(rf.toX, rf.toY, out.damageDealt, 'core', now);
        if (out.triggeredPhase2) this.enterPhase2(now);
        if (this.boss.hp <= 0) { this.showEnd(true); return; }
      }
    }
  }
}

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: W,
  height: H,
  transparent: true,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [YukiStageScene],
});
setupLayout(game);
