import { isGameMuted, saveGameMuted } from '../gamePreferences';
import { SurvivorScene, type SurvivorEntry } from '../survivor/SurvivorScene';
// 《紙偶夜行：紙紮花娘》完整戰鬥主控台（對齊鬼新娘規格：HTML HUD 血條、底部觸控／鍵盤按鈕、Live Mesh 骨架動畫、五行五芒星大招與四種招式）。
import '../style.css';
import Phaser from 'phaser';
import { createCandleFlicker, ensureGlowTexture, lanternSpots, type CandleFlicker } from '../candleLight';
import { drawCombatSight, type AimTarget } from '../combatSight';
import { drawRedVignette, drawWeakPoint } from '../ribbonStrike';
import { combatArt, combatSwordPose, combatThrowOrigin, combatThrowPose } from '../combatForeground';
import { guardQuality, guardStop, perfectGuardMs } from '../guardContact';
import { HitFeedback } from '../hitFeedback';
import { enterFullscreenLandscape, setupLayout } from '../layout';
import { resolvePlayerHit } from '../playerHit';
import { PlayerInput } from '../playerInput';
import { createJiggle, createRageMeter, fanService, paradeHitRadius } from '../rageEasterEgg';
import { healPlayer, healTuning, inEllipse, type DifficultyMode } from '../rules';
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
import { drawUltimateExplosion, ULTIMATE_REGISTRY, type GestureNode, type UltimateExplosionFx } from '../ultimates';
import { createWard, stepWard, type Ward } from '../ward';
import { PuppetAudio } from './puppetAudio';
import { PuppetLiveRig, puppetFraming } from './puppetRig';
import {
  applyParryReflect,
  applyPuppetDamage,
  puppetSweepTiming,
  puppetSweepPose,
  applyPuppetShot,
  applySpiderwebShot,
  createPuppetBoss,
  inPuppetChest,
  intactThreadCount,
  puppetDifficultyModes,
  puppetAttackAt,
  puppetAttackTiming,
  puppetLanternTrajectory,
  puppetLanternGesture,
  workshopParade,
  workshopParadePoint,
  puppetTuning,
  refreshPuppetThreads,
  silkBindLayout,
  silkBindTiming,
  spiderwebTuning,
  stitchStage,
  stitchImpactAt,
  stitchTiming,
  stitchReleaseAt,
  stitchWristOffset,
  type PuppetBossState,
  type PuppetThread,
  type ThreadId,
} from './puppetRules';

const W = 1280;
const H = 720;
const bossArt = puppetFraming;
const stitchArt = {
  pull: { origin: [0.52, 0.973], wrists: [[0.28, 0.214], [0.79, 0.446]], seal: [0.56, 0.26] },
  push: { origin: [0.51, 0.972], wrists: [[0.18, 0.24], [0.83, 0.24]], seal: [0.55, 0.252] },
  collapse: { origin: [0.51, 0.976], wrists: [[0.46, 0.46], [0.63, 0.46]], seal: [0.54, 0.3] },
} as const;
type StitchArtKey = keyof typeof stitchArt;
type LanternGesture = { side: -1 | 1; at: number; release: number };
type SweepCast = { born: number; side: -1 | 1; thread: ThreadId; from?: { x: number; y: number } };

interface LanternProjectile {
  kind: 'red' | 'cyanParry' | 'butterfly';
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  born: number;
  duration: number;
  phaseSeed: number;
  side: -1 | 1;
  released?: boolean;
  windowCued?: boolean;
  sprite?: Phaser.GameObjects.Image;
}

type PaperImpact = { x: number; y: number; at: number; kind: 'body' | 'core' | 'snap' | 'parry' };

interface ReflectedOrb {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  born: number;
  duration: number;
  side: -1 | 1;
  size: number;
  sprite: Phaser.GameObjects.Image;
}

type LanternAftermath = {
  sprite: Phaser.GameObjects.Image; at: number; x: number; y: number; size: number;
  side: -1 | 1; blocked: boolean;
};

const butterflyTiming = { windupMs: 320, settleMs: 260, flightMs: 2300 } as const;

function projectilePoint(projectile: LanternProjectile, now: number) {
  const p = (now - projectile.born) / projectile.duration;
  if (p < 0 || p >= 1) return undefined;
  if (projectile.kind === 'butterfly') {
    if (!projectile.released) return undefined;
    return {
      x: Phaser.Math.Linear(projectile.fromX, projectile.toX, p) + Math.sin(p * 12 + projectile.phaseSeed) * 28 * Math.sin(p * Math.PI),
      y: Phaser.Math.Linear(projectile.fromY, projectile.toY, p) - Math.sin(p * Math.PI) * 32,
      hitRadius: 32 + p * 18,
      radius: 12 + p * 24,
    };
  }
  const flight = puppetLanternTrajectory(p, projectile.kind === 'cyanParry', projectile.side);
  return {
    x: Phaser.Math.Linear(projectile.fromX, projectile.toX, flight.distance) + flight.lateral,
    y: Phaser.Math.Linear(projectile.fromY, projectile.toY, flight.distance) + flight.lift,
    hitRadius: Math.max(28, flight.radius * 0.92),
    radius: flight.radius,
  };
}

interface StitchNet {
  born: number;
  firstSide: -1 | 1;
  /** 左右兩張蜘蛛網的核心血量（歸零代表該側蜘蛛網已被玩家符咒燒毀）。 */
  webs: { side: -1 | 1; x: number; y: number; hp: number; brokenAt?: number; released?: boolean; landed?: boolean }[];
}

// 取得 DOM 元素輔助
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

class PuppetStageScene extends Phaser.Scene {
  private readonly audio = new PuppetAudio();
  private readonly sfx = new Sfx();
  private readonly inputState = new PlayerInput();

  private difficulty: DifficultyMode = 'novice';
  private stageState: 'title' | 'battle' | 'paused' | 'victory' | 'defeat' | 'nether' = 'title';
  private curseUsed = false;
  private curse?: { endsAt: number; hitsLeft: number };
  private boss: PuppetBossState = createPuppetBoss();
  private ward: Ward = createWard();
  private playerHp = 250;
  private maxPlayerHp = 250;
  private spirit = 45;
  private readonly maxSpirit = 100;

  private selectedTalisman: TalismanElement = defaultTalisman;
  private lastElemental: ElementalTalisman = defaultElemental;
  private lastShotAt = 0;
  private hitStopUntil = 0;
  private battleElapsed = 0;
  private turnUntil = 0;
  private sweep?: SweepCast;
  private sweepExit?: SweepCast & { brokenAt?: number };
  private lastClock = 0;
  private muted = false;

  // 五行五芒星大招狀態
  private ultActive = false;
  private ultEndAt = 0;
  private ultHitNodes = new Set<number>();
  private ultExplosion?: UltimateExplosionFx;

  // 胸部惹怒彩蛋與環境燭光
  private readonly jiggle = createJiggle(11, 0.16, 21);
  private readonly rageMeter = createRageMeter();
  private paradeQueued = false;
  private lastReactionAt = -Infinity;
  private parade?: { at: number; units: { hp: number; sprite: Phaser.GameObjects.Image }[] };
  private candles: { outer: Phaser.GameObjects.Image; core: Phaser.GameObjects.Image; flicker: CandleFlicker }[] = [];

  // 統計數據
  private stats = { snaps: 0, parries: 0, hits: 0, guards: 0, perfectGuards: 0, sweeps: 0, webs: 0, binds: 0 };

  // 畫面物件
  private rig!: PuppetLiveRig;
  private attackPose!: Phaser.GameObjects.Image;
  private stitchOverlay!: Phaser.GameObjects.Image;
  private stitchPushRig?: PuppetLiveRig;
  private readonly useStitchArt = new URLSearchParams(location.search).get('stitch-art') !== '0';
  private sword!: Phaser.GameObjects.Image;
  private throwHand!: Phaser.GameObjects.Image;
  private attackCue!: Phaser.GameObjects.Text;
  private attackCueUntil = 0;
  private reactionText!: Phaser.GameObjects.Text;
  private reactionTextAt = -Infinity;
  private reactionTextSide: -1 | 1 = 1;
  private swordRise = 0;
  private throwRise = 0;
  private lastThrowAt = -1000;
  private fxBack!: Phaser.GameObjects.Graphics;
  private fxFront!: Phaser.GameObjects.Graphics;
  private sightGfx!: Phaser.GameObjects.Graphics;
  private feedback!: HitFeedback;

  // 動態招式清單
  private projectiles: LanternProjectile[] = [];
  private talismans: FlyingTalisman[] = [];
  private bursts: ElementalBurst[] = [];
  private reflects: ReflectedOrb[] = [];
  private stitchNets: StitchNet[] = [];
  private lastGuardAt = -1000;
  private lanternAftermath: LanternAftermath[] = [];
  private paperImpacts: PaperImpact[] = [];

  private nextAttackAt = 0;
  private attackIndex = 0;
  private stitchFirstSide: -1 | 1 = 1;
  private stitchFlinch?: { side: -1 | 1; at: number };
  private stitchPose?: StitchNet;
  private lanternGestures: LanternGesture[] = [];
  private hitArtMotion = 1;
  private castAnimUntil = 0;
  private castAnimStart = 0;
  private castKind?: 'lantern' | 'stitch' | 'butterfly';
  private butterflySide: -1 | 1 = 1;

  // 二階「百絲縛魂」子彈時間絲繭與 30% 血終極詛咒（拖入紙紮絲獄）
  private silkCocoons: { x: number; y: number; hp: number }[] = [];
  private silkBindEndReal = 0;
  private silkLeadUntil = 0;
  private silkRelease?: { at: number; strain: number };

  private pointerX = W / 2;
  private pointerY = H * 0.42;
  private coreHitAt = -1000;
  private bossRecoilAt = -1000;
  private bossFlashUntil = 0;
  private bossCenterX = bossArt.centerX;
  private bossCenterY = bossArt.feetY - bossArt.height / 2;
  private bossDrawTilt = 0;

  // DOM 參照
  private dom!: {
    play: HTMLElement;
    panel: HTMLElement;
    title: HTMLElement;
    desc: HTMLElement;
    action: HTMLButtonElement;
    challenge: HTMLButtonElement;
    bossHud: HTMLElement;
    bossBar: HTMLProgressElement;
    phaseLabel: HTMLElement;
    hud: HTMLElement;
    wardBar: HTMLProgressElement;
    hpBar: HTMLProgressElement;
    spiritBar: HTMLProgressElement;
    spiritVal: HTMLElement;
    pill: HTMLElement;
    stance: HTMLElement;
    keys: HTMLElement;
    mute: HTMLButtonElement;
    inputMode: HTMLButtonElement;
    touchControls: HTMLElement;
    touchAim: HTMLElement;
    touchFire: HTMLButtonElement;
    touchGuard: HTMLButtonElement;
    touchElement: HTMLButtonElement;
    touchUlt: HTMLButtonElement;
    touchPause: HTMLButtonElement;
  };

  constructor() {
    super('PuppetStage');
  }

  preload() {
    if (this.useStitchArt) {
      for (const key of Object.keys(stitchArt)) {
        this.load.image('stitch-art-' + key, 'assets/puppet/maiden-stitch-' + key + '.webp');
      }
    }
    this.load.image('puppet-bg', 'assets/puppet/puppet-stage-bg-v2.webp');
    this.load.image('puppet-parade-mask', 'assets/puppet/paper-parade-mask.webp');
    this.load.image('puppet-parade-beast', 'assets/puppet/paper-parade-beast.webp');
    this.load.image('maiden-p2', 'assets/puppet/paper-maiden-p2-full.webp');
    this.load.image('maiden-p2-stitch', 'assets/puppet/paper-maiden-p2-stitch-v3.webp');
    this.load.image('puppet-lantern-cyan', 'assets/puppet/lantern-cyan-parry.webp');
    this.load.image('puppet-lantern-violet', 'assets/puppet/lantern-violet.webp');
    this.load.image('puppet-butterfly', 'assets/puppet/gold-paper-butterfly.webp');
    this.load.image('puppet-sword', 'art/peachwood-sword.webp');
    this.load.image('puppet-throw-hand', 'art/talisman-left-hand.webp');
  }

  create() {
    this.input.mouse?.disableContextMenu();
    this.bindDom();

    // 舞台背景與柔暗濾鏡 + 復用 candleLight.ts 環境燭光
    this.add.image(W / 2, H / 2, 'puppet-bg').setDisplaySize(W, H).setDepth(0);
    this.add.rectangle(W / 2, H / 2, W, H, 0x120b27, 0.32).setDepth(0.2);
    const glow = ensureGlowTexture(this.textures);
    this.candles = lanternSpots.map((spot, i) => ({
      outer: this.add.image(spot.x, spot.y, glow).setBlendMode(Phaser.BlendModes.ADD).setDepth(0.35),
      core: this.add.image(spot.x, spot.y, glow).setBlendMode(Phaser.BlendModes.ADD).setDepth(0.36),
      flicker: createCandleFlicker(1009 + i * 7919),
    }));

    this.fxBack = this.add.graphics().setDepth(1);
    this.rig = new PuppetLiveRig(this, 'maiden-p2', W / 2, 395, 0.72);
    this.attackPose = this.add.image(0, 0, 'maiden-p2').setDepth(1.6).setVisible(false);
    this.stitchOverlay = this.add.image(0, 0, 'maiden-p2').setDepth(1.61).setVisible(false);
    if (this.textures.exists('stitch-art-push') && this.game.renderer.type === Phaser.WEBGL) {
      this.stitchPushRig = new PuppetLiveRig(this, 'stitch-art-push', 0, 0, 1);
      this.stitchPushRig.setAlpha(0);
    }
    this.fxFront = this.add.graphics().setDepth(2.5);
    this.sword = this.add.image(0, 0, 'puppet-sword').setOrigin(combatArt.sword.originX, combatArt.sword.originY).setDepth(3).setVisible(false);
    this.throwHand = this.add.image(0, 0, 'puppet-throw-hand').setOrigin(combatArt.hand.originX, combatArt.hand.originY).setDepth(3).setVisible(false);
    this.sightGfx = this.add.graphics().setDepth(5);
    this.attackCue = this.add.text(W / 2, H - 184, '', {
      fontFamily: '"Microsoft JhengHei", sans-serif', fontSize: '25px', fontStyle: 'bold',
      color: '#f8edf9', stroke: '#170c22', strokeThickness: 6,
    }).setOrigin(0.5).setDepth(5).setVisible(false);
    this.reactionText = this.add.text(0, 0, '', {
      fontFamily: '"Yu Gothic", "Meiryo", "Microsoft JhengHei", sans-serif',
      fontSize: '36px', fontStyle: 'bold', color: '#ffe4ab',
      stroke: '#2a1428', strokeThickness: 8, resolution: 2,
    }).setOrigin(0.5).setDepth(2.9).setVisible(false);
    this.feedback = new HitFeedback(this);

    // 畫布滑鼠與鍵盤事件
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
      if (e.key === '1') this.pickElement('fire');
      else if (e.key === '2') this.pickElement('thunder');
      else if (e.key === '3') this.pickElement('wind');
      else if (e.key.toLowerCase() === 'q') this.setTalisman(cycleTarget(this.selectedTalisman));
      else if (e.key.toLowerCase() === 'e') this.tryStartUltimate();
      else if (e.key.toLowerCase() === 'm') this.toggleMute();
    });
    window.addEventListener('layout:portrait', () => {
      if (this.stageState === 'battle') this.togglePause(true);
    });

    // 啟用開始按鈕
    this.dom.action.disabled = false;
    this.syncHud();
  }

  private bindDom() {
    this.dom = {
      play: $('play'),
      panel: $('panel'),
      title: $('title'),
      desc: $('description'),
      action: $('action'),
      challenge: $('challenge'),
      bossHud: $('boss-hud'),
      bossBar: $('boss'),
      phaseLabel: $('phase'),
      hud: $('hud'),
      wardBar: $('ward'),
      hpBar: $('hp'),
      spiritBar: $('spirit'),
      spiritVal: $('spirit-val'),
      pill: $('element-pill'),
      stance: $('stance'),
      keys: $('keys'),
      mute: $('mute'),
      inputMode: $('input-mode'),
      touchControls: $('touch-controls'),
      touchAim: $('touch-aim'),
      touchFire: $('touch-fire'),
      touchGuard: $('touch-guard'),
      touchElement: $('touch-element'),
      touchUlt: $('touch-ult'),
      touchPause: $('touch-pause'),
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
    document.getElementById('fullscreen')?.addEventListener('click', () => { void enterFullscreenLandscape(); });
    this.dom.mute.onclick = () => this.toggleMute();
    if (isGameMuted()) this.toggleMute();

    // 開戰即顯示螢幕按鈕。玩家也可以在左上切回純鍵鼠畫面。
    const setScreenControls = (on: boolean) => {
      document.body.classList.toggle('screen-controls', on);
      this.dom.play.classList.toggle('screen-controls', on);
      this.dom.inputMode.setAttribute('aria-pressed', String(on));
      this.dom.inputMode.textContent = on ? '隱藏按鈕' : '顯示按鈕';
      this.dom.touchControls.hidden = !on || this.stageState !== 'battle';
    };
    setScreenControls(true);

    this.dom.inputMode.onclick = () => {
      setScreenControls(!document.body.classList.contains('screen-controls'));
    };

    // 觸控／滑鼠螢幕按鈕綁定（擲符 / 格擋 / 換符 / 五行陣 / 暫停）
    const bindHoldBtn = (btn: HTMLButtonElement, bit: 1 | 2) => {
      const down = (ev: PointerEvent) => {
        ev.preventDefault();
        if (this.stageState !== 'battle') return;
        this.inputState.touchButtons |= bit;
        btn.setAttribute('aria-pressed', 'true');
      };
      const up = () => {
        this.inputState.touchButtons &= ~bit;
        btn.setAttribute('aria-pressed', 'false');
      };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('pointerleave', up);
    };
    bindHoldBtn(this.dom.touchFire, 1);
    bindHoldBtn(this.dom.touchGuard, 2);

    this.dom.touchElement.onclick = () => {
      if (this.stageState === 'battle') {
        this.setTalisman(toggleTarget(this.selectedTalisman, this.lastElemental));
      }
    };
    this.dom.touchUlt.onclick = () => {
      if (this.stageState === 'battle') this.tryStartUltimate();
    };
    this.dom.touchPause.onclick = () => {
      if (this.stageState === 'battle') this.togglePause(true);
      else if (this.stageState === 'paused') this.togglePause(false);
    };

    // 左側觸控瞄準盤拖拽
    let aimPtr: number | null = null;
    let lastX = 0;
    let lastY = 0;
    this.dom.touchAim.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      aimPtr = ev.pointerId;
      lastX = ev.clientX;
      lastY = ev.clientY;
      this.dom.touchAim.classList.add('dragging');
      this.dom.touchAim.setPointerCapture(ev.pointerId);
    });
    this.dom.touchAim.addEventListener('pointermove', (ev) => {
      if (aimPtr !== ev.pointerId) return;
      const gain = 1.65 * W / Math.max(1, this.game.canvas.clientWidth);
      const dx = (ev.clientX - lastX) * gain;
      const dy = (ev.clientY - lastY) * gain;
      lastX = ev.clientX;
      lastY = ev.clientY;
      this.pointerX = Math.max(0, Math.min(W, this.pointerX + dx));
      this.pointerY = Math.max(0, Math.min(H, this.pointerY + dy));
      if (this.ultActive) this.checkUltNodeHover(this.pointerX, this.pointerY);
    });
    const endAim = (ev: PointerEvent) => {
      if (aimPtr === ev.pointerId) {
        aimPtr = null;
        this.dom.touchAim.classList.remove('dragging');
      }
    };
    this.dom.touchAim.addEventListener('pointerup', endAim);
    this.dom.touchAim.addEventListener('pointercancel', endAim);
  }

  private toggleMute() {
    this.muted = !this.muted;
    this.audio.setMuted(this.muted);
    saveGameMuted(this.muted);
    this.dom.mute.textContent = this.muted ? '聲音關閉' : '聲音開啟';
    this.dom.mute.setAttribute('aria-pressed', String(this.muted));
  }

  private togglePause(pause: boolean) {
    if (pause) {
      this.stageState = 'paused';
      this.audio.pause();
      this.inputState.reset();
      this.attackCue.setVisible(false);
      this.setFightVisible(false);
      this.dom.title.textContent = '暫停休息';
      this.dom.desc.textContent = '紫絲暫止，屏息整頓後再繼續破陣。';
      this.dom.action.innerHTML = '繼續戰鬥 <span aria-hidden="true">↗</span>';
      this.dom.challenge.hidden = true;
    } else {
      this.stageState = 'battle';
      this.audio.resume();
      this.setFightVisible(true);
    }
  }

  private setFightVisible(visible: boolean) {
    if (!visible) this.reactionText.setVisible(false);
    this.dom.panel.hidden = visible;
    this.dom.bossHud.hidden = this.dom.hud.hidden = this.dom.keys.hidden = !visible;
    this.dom.touchControls.hidden = !visible || !this.dom.play.classList.contains('screen-controls');
  }

  private pickElement(el: ElementalTalisman) {
    this.lastElemental = el;
    this.setTalisman(keyTarget(this.selectedTalisman, el));
  }

  private setTalisman(el: TalismanElement) {
    this.selectedTalisman = el;
    const spec = TALISMAN_SPECS[el];
    this.dom.pill.textContent = spec.badge;
    this.dom.pill.style.color = spec.accentHex;
    this.dom.touchElement.dataset.element = el;
  }

  private startBattle(mode: DifficultyMode) {
    this.curseUsed = false;
    this.curse = undefined;
    this.difficulty = mode;
    this.stageState = 'battle';
    this.boss = createPuppetBoss();
    this.ward = createWard();
    this.maxPlayerHp = puppetDifficultyModes[mode].maxPlayerHp;
    this.playerHp = this.maxPlayerHp;
    this.spirit = 45;
    this.selectedTalisman = defaultTalisman;
    this.lastElemental = defaultElemental;
    this.stats = { snaps: 0, parries: 0, hits: 0, guards: 0, perfectGuards: 0, sweeps: 0, webs: 0, binds: 0 };
    this.clearProjectiles();
    this.talismans = [];
    this.bursts = [];
    this.reflects = [];
    this.stitchNets = [];
    this.stitchFirstSide = 1;
    this.stitchFlinch = undefined;
    this.stitchPose = undefined;
    this.hitArtMotion = 1;
    this.lastGuardAt = -1000;
    this.paperImpacts = [];
    this.ultActive = false;
    this.ultHitNodes.clear();
    this.ultExplosion = undefined;
    this.feedback.reset();
    this.inputState.reset();
    this.castAnimStart = this.castAnimUntil = this.hitStopUntil = 0;
    this.castKind = undefined;
    this.silkCocoons = [];
    this.silkBindEndReal = 0;
    this.silkLeadUntil = 0;
    this.silkRelease = undefined;
    this.turnUntil = 0;
    this.sweep = undefined;
    this.sweepExit = undefined;
    const oldNext = document.getElementById('next-chapter');
    if (oldNext) oldNext.hidden = true;
    this.attackCueUntil = 0;
    this.swordRise = this.throwRise = 0;
    this.lastThrowAt = this.lastShotAt = -1000;
    this.bossRecoilAt = this.coreHitAt = this.bossFlashUntil = -1000;
    this.rageMeter.reset();
    this.jiggle.reset();
    this.rig.setTint(undefined);

    const now = 0;
    this.battleElapsed = 0;
    this.lastClock = now;
    this.attackIndex = 0;
    this.nextAttackAt = now + puppetAttackTiming.firstMs;
    this.audio.startBgm(() => this.boss.phase, true);
    this.audio.stopVoice();
    this.audio.loadVoices();
    this.lastReactionAt = -Infinity;
    this.reactionTextAt = -Infinity;
    this.audio.speak('你看那四條線……它們才是紙紮坊的主人。');

    this.setFightVisible(true);
    this.dom.panel.classList.remove('chapter-screen', 'puppet-title', 'win-panel', 'puppet-victory');
    this.dom.bossBar.max = this.boss.maxHp;
    this.dom.hpBar.max = this.maxPlayerHp;
    this.setTalisman('basic');
    this.dom.stance.textContent = '射斷紫絲 · 青燈亮圈時精準格擋可彈反';
    this.syncHud();
  }

  private showEnd(win: boolean) {
    this.audio.stopVoice();
    this.stageState = win ? 'victory' : 'defeat';
    this.audio.stopBgm();
    this.inputState.reset();
    this.ultActive = false;
    this.clearProjectiles();
    this.attackPose.setVisible(false);
    this.stitchOverlay.setVisible(false);
    this.stitchPushRig?.setAlpha(0);
    this.rig.setAlpha(1);
    this.sword.setVisible(false);
    this.throwHand.setVisible(false);
    this.attackCue.setVisible(false);
    const sec = (this.battleElapsed / 1000).toFixed(1);

    this.setFightVisible(false);
    this.dom.panel.classList.toggle('win-panel', win);
    this.dom.panel.classList.toggle('puppet-victory', win);
    this.dom.title.textContent = win ? '紫絲盡斷 · 鎮魂成功' : '燈滅魂散 · 敗走紙紮坊';
    this.dom.desc.innerHTML =
      `${puppetDifficultyModes[this.difficulty].label}　｜　用時 ${sec} 秒　｜　斷線 ${this.stats.snaps}　｜　彈反靈燈 ${this.stats.parries}<br>`
      + `受擊 ${this.stats.hits} 次　｜　格擋 ${this.stats.guards} 次（精準 ${this.stats.perfectGuards} 次）`
      + `<br>掃線打斷 ${this.stats.sweeps}　｜　合絲網全破 ${this.stats.webs}　｜　百絲縛魂全破 ${this.stats.binds}`
      + (win ? '<br>「帳冊在案桌底下……沿水路去寒嶺古驛。」' : '');
    this.audio.playEnding(win);
    this.dom.action.innerHTML = '再戰紙紮花娘 <span aria-hidden="true">↗</span>';
    this.dom.challenge.hidden = false;
    let next = document.getElementById('next-chapter') as HTMLAnchorElement | null;
    if (!next && win) {
      next = document.createElement('a');
      next.id = 'next-chapter';
      next.href = 'yuki.html';
      next.textContent = '前往第三章：寒夜雪女 ↗';
      this.dom.panel.querySelector('.panel-copy')?.appendChild(next);
    }
    if (next) next.hidden = !win;
  }

  private clearProjectiles() {
    this.projectiles.forEach((projectile) => projectile.sprite?.destroy());
    this.projectiles = [];
    this.lanternGestures = [];
    this.reflects.forEach(({ sprite }) => sprite.destroy());
    this.reflects = [];
    this.lanternAftermath.forEach(({ sprite }) => sprite.destroy());
    this.lanternAftermath = [];
    this.parade?.units.forEach(({ sprite }) => sprite.destroy());
    this.parade = undefined;
    this.paradeQueued = false;
    this.stitchNets = [];
  }

  private syncHud() {
    this.dom.bossBar.value = this.boss.hp;
    this.dom.phaseLabel.textContent =
      this.boss.phase === 1
        ? `一階 · ${intactThreadCount(this.boss)}/4`
        : '二階';
    this.dom.wardBar.value = this.ward.energy;
    this.dom.hpBar.value = this.playerHp;
    this.dom.spiritBar.value = this.spirit;
    this.dom.spiritVal.textContent = String(Math.floor(this.spirit));

    const canUlt = this.spirit >= ULTIMATE_REGISTRY.five_elements_star.spiritCost && !this.ultActive && !this.parade
      && this.lastClock >= this.turnUntil && this.silkLeadUntil === 0 && this.silkCocoons.length === 0;
    this.dom.touchUlt.disabled = !canUlt;
    this.dom.touchUlt.classList.toggle('ready', canUlt);
    this.dom.touchUlt.style.setProperty('--charge', String(Math.min(1, this.spirit / ULTIMATE_REGISTRY.five_elements_star.spiritCost)));
  }

  /** 發動「五行五芒星大陣」（[E] 鍵或螢幕按鈕）：消耗 80 咒力，進入慢動作一筆劃結印！ */
  private tryStartUltimate() {
    if (this.curse) return;
    if (this.lastClock < this.turnUntil || this.silkLeadUntil > 0 || this.silkCocoons.length > 0 || this.parade) return;
    const def = ULTIMATE_REGISTRY.five_elements_star;
    if (this.ultActive || this.spirit < def.spiritCost) return;
    this.spirit -= def.spiritCost;
    this.ultActive = true;
    this.ultEndAt = this.battleElapsed + def.durationMs;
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
        this.bursts.push({ x: n.x, y: n.y, born: this.lastClock, duration: 400, element: 'thunder' });
        if (this.ultHitNodes.size === nodes.length) this.finishUltimate(true);
      }
    });
  }

  private finishUltimate(full: boolean) {
    this.ultActive = false;
    const def = ULTIMATE_REGISTRY.five_elements_star;
    const dmg = full ? def.fullDamage : def.partialDamage;
    this.cameras.main.flash(360, 250, 220, 120);
    this.cameras.main.shake(300, 0.015);
    this.audio.playParryClang();
    this.ultExplosion = { born: this.lastClock, duration: 950, fullPower: full };

    // 五行大陣直接震斷一階剩餘 1 條紫絲（或全部）並重創花娘
    if (full && this.boss.phase === 1) {
      for (const t of this.boss.threads) {
        if (t.hp > 0) this.stats.snaps++;
        t.hp = 0;
      }
      if (this.sweep) this.cancelSweep(this.lastClock);
      this.boss.staggerUntil = this.lastClock + puppetTuning.staggerMs;
      this.boss.tiltRad = 0.12;
      this.audio.playThreadSnap();
    }
    const { applied, triggeredPhase2 } = applyPuppetDamage(this.boss, dmg, this.lastClock);
    this.bossRecoilAt = this.lastClock;
    this.bossFlashUntil = this.lastClock + 180;
    this.coreHitAt = this.lastClock;
    this.feedback.number(this.bossCenterX, this.bossCenterY - 40, applied, 'core', this.lastClock);
    if (triggeredPhase2) this.enterPhase2(this.lastClock);
    else this.dom.stance.textContent = full ? '五行大陣完成！重創花娘！' : '陣法收勢！';
    if (this.boss.hp <= 0) this.showEnd(true);
  }

  private threadBottomPos(t: PuppetThread) {
    const sweep = this.sweepMotion(this.lastClock);
    if (sweep && t.id.startsWith(sweep.cast.side === -1 ? 'left' : 'right')) {
      return this.sweepAnchor(t, sweep);
    }
    const blend = this.poseBlend();
    const isWrist = t.id === 'leftWrist' || t.id === 'rightWrist';
    if (!isWrist || !this.castKind) return this.posePoint(t.anchorDx, t.anchorDy);
    const left = t.id === 'leftWrist';
    if (this.castKind === 'butterfly' && (left ? -1 : 1) === this.butterflySide) {
      return this.butterflyHand(this.lastClock);
    }
    if (this.silkStrain() > 0) return this.silkHand(left ? -1 : 1);
    if (this.stitchPose) return this.stitchHand(left ? -1 : 1);
    if (this.castKind === 'lantern') return this.lanternHand(left ? -1 : 1, this.lastClock);
    const end = left ? { x: -120, y: 27 } : { x: 121, y: 26 };
    return this.posePoint(Phaser.Math.Linear(t.anchorDx, end.x, blend), Phaser.Math.Linear(t.anchorDy, end.y, blend));
  }

  private distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  private resolveAim(x: number, y: number): { target: AimTarget; threadId?: PuppetThread['id'] } {
    if (this.curse) {
      const core = this.corePoint();
      return { target: Math.hypot(x - core.x, y - core.y) <= 45 ? 'core' : 'none' };
    }
    if (this.parade) return { target: this.parade.units.some((unit, i) => unit.hp > 0 && this.onParadeTarget(i, x, y)) ? 'parade' : 'none' };
    for (const c of this.silkCocoons) {
      if (c.hp > 0 && Math.hypot(x - c.x, y - c.y) <= 46) return { target: 'ribbon' };
    }
    for (const l of this.projectiles) {
      const point = projectilePoint(l, this.lastClock);
      if (l.kind !== 'cyanParry' && point && Math.hypot(x - point.x, y - point.y) <= point.hitRadius) {
        return { target: 'lantern' };
      }
    }

    for (const net of this.stitchNets) {
      for (const web of net.webs) {
        if (web.landed || stitchStage(this.lastClock - net.born, web.side === net.firstSide) !== 'counter') continue;
        const point = this.stitchWebPoint(net, web, this.lastClock - net.born);
        if (web.hp > 0 && point && Math.hypot(x - point.x, y - point.y) <= 58) {
          return { target: 'ribbon' };
        }
      }
    }
    if (this.boss.phase === 1) {
      const sweep = this.sweepCounter();
      if (sweep && Math.hypot(x - sweep.point.x, y - sweep.point.y) <= sweep.radius) {
        return { target: 'ribbon', threadId: sweep.thread.id };
      }
      for (const t of this.boss.threads) {
        if (t.hp <= 0) continue;
        const b = this.threadBottomPos(t);
        if (this.distToSegment(x, y, t.topX, t.topY, b.x, b.y) <= 18) {
          return { target: 'ribbon', threadId: t.id };
        }
      }
    }
    const coreOpen = this.isCoreOpen();
    const core = this.corePoint();
    if (coreOpen && inEllipse(x, y, core.x, core.y, 46, 46)) {
      return { target: 'core' };
    }
    if (inEllipse(x, y, this.bossCenterX, this.bossCenterY + 10, 112, 200)) {
      return { target: 'body' };
    }
    return { target: 'none' };
  }

  private corePoint() {
    const phaseTwo = this.boss.phase === 2;
    const rest = phaseTwo ? { x: 26, y: -126 } : { x: -4, y: -139 };
    const cast = this.castKind === 'lantern'
      ? (phaseTwo ? { x: 34, y: -69 } : { x: -24, y: -43 })
      : (phaseTwo ? { x: 18, y: -77 } : { x: -2, y: -27 });
    const blend = phaseTwo ? this.poseBlend() : 0;
    const base = this.posePoint(Phaser.Math.Linear(rest.x, cast.x, blend), Phaser.Math.Linear(rest.y, cast.y, blend));
    const anchor = this.stitchArtAnchor(base);
    return { x: anchor.x, y: anchor.y + 16 };
  }

  private isCoreOpen() {
    return this.lastClock >= this.turnUntil && this.lastClock < this.boss.staggerUntil;
  }

  private posePoint(dx: number, dy: number) {
    const angle = this.bossDrawTilt;
    const phaseWidth = 515;
    dx *= bossArt.width / (phaseWidth * 0.72);
    dy *= bossArt.height / (768 * 0.72);
    return {
      x: this.bossCenterX + dx * Math.cos(angle) - dy * Math.sin(angle),
      y: this.bossCenterY + dx * Math.sin(angle) + dy * Math.cos(angle),
    };
  }

  private castProgress() {
    if (this.stitchPose || this.sweep || this.sweepExit || this.castKind === 'lantern'
      || this.castKind === 'butterfly' || this.silkStrain() > 0) return 0;
    if (this.lastClock >= this.castAnimUntil) return 0;
    return Math.sin(((this.lastClock - this.castAnimStart) / Math.max(1, this.castAnimUntil - this.castAnimStart)) * Math.PI);
  }

  private poseBlend() {
    return this.castKind ? Math.min(1, this.castProgress() * 1.8) : 0;
  }

  private sweepMotion(now: number) {
    const cast = this.sweep ?? this.sweepExit;
    if (!cast) return;
    const pose = puppetSweepPose(now - cast.born, this.sweepExit?.brokenAt);
    if (pose.pull + pose.slash + pose.drop <= 0) return;
    return { cast, pose };
  }

  private sweepOffsets(cast: SweepCast, pose: ReturnType<typeof puppetSweepPose>) {
    const side = cast.side === -1 ? 'left' : 'right';
    const cutSide = cast.side;
    return this.boss.threads.filter(({ id }) => id.startsWith(side)).map((t) => {
      const shoulder = t.id === cast.thread;
      return {
        id: t.id,
        x: t.anchorDx * bossArt.width / (515 * 0.72),
        y: t.anchorDy * bossArt.height / (768 * 0.72),
        dx: cutSide * (pose.pull * (shoulder ? 16 : 33) - pose.slash * (shoulder ? 11 : 69)),
        dy: -pose.pull * (shoulder ? 34 : 50) + pose.slash * (shoulder ? 12 : 28) + pose.drop * (shoulder ? 20 : 43),
      };
    });
  }

  private sweepAnchor(thread: PuppetThread, motion: NonNullable<ReturnType<PuppetStageScene['sweepMotion']>>) {
    const base = this.posePoint(thread.anchorDx, thread.anchorDy);
    const offset = this.sweepOffsets(motion.cast, motion.pose).find(({ id }) => id === thread.id);
    if (offset && this.game.renderer.type === Phaser.WEBGL) {
      base.x += offset.dx;
      base.y += offset.dy;
    }
    return base;
  }

  private lanternWrist(side: -1 | 1, at: number) {
    const gesture = this.lanternGestures.find((item) => item.side === side
      && at >= item.at && at < item.release + puppetAttackTiming.lanternReleasePoseMs);
    const pose = gesture ? puppetLanternGesture(at - gesture.at, gesture.release - gesture.at) : { lift: 0, release: 0 };
    return {
      x: side * bossArt.width * 0.29,
      y: bossArt.height * (side === -1 ? -0.06 : -0.16),
      dx: side * (5 * pose.lift + 42 * pose.release),
      dy: -47 * pose.lift - 9 * pose.release,
    };
  }

  private lanternRigOffsets(now: number) {
    return ([-1, 1] as const).flatMap((side) => {
      const wrist = this.lanternWrist(side, now);
      const sleeve = this.lanternWrist(side, now - 70);
      const shoulderX = side * 37;
      const shoulderY = -114;
      return [
        { x: shoulderX, y: shoulderY, dx: wrist.dx * 0.12, dy: wrist.dy * 0.20, radius: 37 },
        { x: shoulderX + side * 19, y: (shoulderY + wrist.y) * 0.5,
          dx: wrist.dx * 0.44, dy: wrist.dy * 0.56, radius: 43 },
        { ...wrist, radius: 46 },
        { x: wrist.x + side * 14, y: wrist.y + 47,
          dx: sleeve.dx * 0.46, dy: sleeve.dy * 0.58, radius: 43 },
      ];
    });
  }

  private lanternHand(side: -1 | 1, at: number) {
    const wrist = this.lanternWrist(side, at);
    const meshVisible = this.game.renderer.type === Phaser.WEBGL;
    const x = wrist.x + (meshVisible ? wrist.dx : 0);
    const y = wrist.y + (meshVisible ? wrist.dy : 0);
    const angle = this.bossDrawTilt;
    return {
      x: this.bossCenterX + x * Math.cos(angle) - y * Math.sin(angle),
      y: this.bossCenterY + x * Math.sin(angle) + y * Math.cos(angle),
    };
  }

  private stitchWrist(side: -1 | 1) {
    const thread = this.boss.threads[side === -1 ? 2 : 3];
    const pose = this.stitchPose;
    const web = pose?.webs[side === -1 ? 0 : 1];
    const offset = pose && web
      ? stitchWristOffset(this.lastClock - pose.born, side === pose.firstSide, web.brokenAt)
      : { x: 0, y: 0 };
    return { x: thread.anchorDx, y: thread.anchorDy, dx: side * offset.x, dy: offset.y };
  }

  private butterflyWrist(at: number) {
    const side = this.butterflySide;
    const thread = this.boss.threads[side === -1 ? 2 : 3];
    const age = at - this.castAnimStart;
    const { windupMs, settleMs } = butterflyTiming;
    const draw = Phaser.Math.SmoothStep(age, 0, windupMs - 85);
    const open = Phaser.Math.SmoothStep(age, windupMs - 85, windupMs);
    const settle = 1 - Phaser.Math.SmoothStep(age, windupMs, windupMs + settleMs);
    return {
      x: thread.anchorDx,
      y: thread.anchorDy,
      dx: side * (-28 * draw + 54 * open) * settle,
      dy: (-52 * draw + 14 * open) * settle,
    };
  }

  private butterflyHand(at: number) {
    const { x, y, dx, dy } = this.butterflyWrist(at);
    return this.game.renderer.type === Phaser.WEBGL ? this.posePoint(x + dx, y + dy) : this.posePoint(x, y);
  }

  private silkStrain() {
    if (this.silkLeadUntil > 0) {
      const age = this.lastClock - this.castAnimStart;
      return Phaser.Math.SmoothStep(age, 0, silkBindTiming.windupMs * 0.74);
    }
    if (this.silkCocoons.length > 0) return 1;
    if (!this.silkRelease) return 0;
    const age = this.lastClock - this.silkRelease.at;
    return this.silkRelease.strain * (1 - Phaser.Math.SmoothStep(age, 0, 330));
  }

  private silkWrist(side: -1 | 1) {
    const thread = this.boss.threads[side === -1 ? 2 : 3];
    const strain = this.silkStrain();
    return { x: thread.anchorDx, y: thread.anchorDy, dx: -side * 38 * strain, dy: -64 * strain };
  }

  private silkHand(side: -1 | 1) {
    const { x, y, dx, dy } = this.silkWrist(side);
    return this.game.renderer.type === Phaser.WEBGL ? this.posePoint(x + dx, y + dy) : this.posePoint(x, y);
  }

  private stitchHand(side: -1 | 1) {
    const { x, y, dx, dy } = this.stitchWrist(side);
    const base = this.game.renderer.type === Phaser.WEBGL ? this.posePoint(x + dx, y + dy) : this.posePoint(x, y);
    return this.stitchArtAnchor(base, side);
  }

  private stitchArtFrame() {
    const pose = this.stitchPose;
    if (!this.useStitchArt || this.boss.phase !== 2 || !pose) return;
    if (!this.textures.exists('stitch-art-pull') || !this.textures.exists('stitch-art-push')
      || !this.textures.exists('stitch-art-collapse')) return;
    const age = this.lastClock - pose.born;
    const [left, right] = pose.webs;
    const brokenAt = left.brokenAt !== undefined && right.brokenAt !== undefined
      ? Math.max(left.brokenAt, right.brokenAt) : undefined;
    const blend = (t: number) => Phaser.Math.SmoothStep(Phaser.Math.Clamp(t, 0, 1), 0, 1);
    const push = blend((age - 390) / 180);
    const flip = pose.firstSide === 1;
    const layers: { key: StitchArtKey; alpha: number; flip?: boolean }[] = [
      { key: 'pull', alpha: blend(age / 180) * (1 - push), flip },
      { key: 'push', alpha: push * (1 - blend((age - stitchImpactAt(false)) / stitchTiming.recoveryPoseMs)) },
    ];
    if (brokenAt !== undefined) {
      const collapse = blend((age - brokenAt) / 190);
      if (collapse >= 1) {
        return [{ key: 'collapse' as const, alpha: 1 - blend((age - brokenAt - 1680) / 320) }];
      }
      return [
        { key: 'push' as const, alpha: 1 - collapse },
        { key: 'collapse' as const, alpha: collapse },
      ];
    }
    return layers;
  }

  private stitchArtAnchor(base: { x: number; y: number }, side?: -1 | 1) {
    let result = base;
    for (const { key, alpha, flip } of this.stitchArtFrame() ?? []) {
      const { origin, wrists, seal } = stitchArt[key];
      const uv = side === undefined ? seal : wrists[(side === -1) !== !!flip ? 0 : 1];
      const wrist = side !== undefined && key === 'push' && this.stitchPushRig ? this.stitchPushWrist(side) : undefined;
      const dx = (uv[0] - origin[0]) * (flip ? -1 : 1) * bossArt.width + (wrist?.dx ?? 0);
      const dy = (uv[1] - origin[1]) * bossArt.height + (wrist?.dy ?? 0);
      const tilt = this.stitchArtTilt(key);
      result = {
        x: Phaser.Math.Linear(result.x, this.bossCenterX + dx * Math.cos(tilt) - dy * Math.sin(tilt), alpha),
        y: Phaser.Math.Linear(result.y, bossArt.feetY + dx * Math.sin(tilt) + dy * Math.cos(tilt), alpha),
      };
    }
    return result;
  }

  private stitchPushWrist(side: -1 | 1) {
    const pose = this.stitchPose!;
    const web = pose.webs[side === -1 ? 0 : 1];
    const [u, v] = stitchArt.push.wrists[side === -1 ? 0 : 1];
    const age = this.lastClock - pose.born;
    const progress = (milliseconds: number) => Phaser.Math.SmoothStep(Phaser.Math.Clamp(milliseconds / 190, 0, 1), 0, 1);
    const heldBack = 1 - progress(age - stitchReleaseAt(side === pose.firstSide) + 38);
    const drop = web.brokenAt === undefined ? 0 : progress(age - web.brokenAt);
    return {
      x: (u - 0.5) * bossArt.width,
      y: (v - 0.5) * bossArt.height,
      dx: -side * (47 * heldBack + 25 * drop),
      dy: 46 * heldBack + 60 * drop,
    };
  }

  private stitchArtTilt(key: StitchArtKey) {
    const flinch = this.stitchFlinch;
    if (!flinch || key !== 'push') return 0;
    const elapsed = this.lastClock - flinch.at;
    return flinch.side * 0.09 * Math.sin(Math.PI * Phaser.Math.Clamp(elapsed / 270, 0, 1));
  }

  update(_time: number, delta: number) {
    this.fxBack.clear();
    this.fxFront.clear();
    this.sightGfx.clear();

    if (this.stageState !== 'battle') return;

    this.battleElapsed += Math.min(50, delta);
    const realMs = performance.now();
    const inHitStop = realMs < this.hitStopUntil;
    const inSilkBind = this.silkCocoons.length > 0 && this.battleElapsed < this.silkBindEndReal;
    const inParadeCounter = this.parade && this.battleElapsed - this.parade.at >= workshopParade.counterAt;
    const inSweepFlight = this.sweep && this.lastClock - this.sweep.born >= puppetSweepTiming.formMs;
    const scale = this.ultActive ? ULTIMATE_REGISTRY.five_elements_star.bulletTimeScale
      : inSilkBind ? silkBindTiming.slowFactor : inParadeCounter ? workshopParade.slowFactor
        : inSweepFlight ? puppetSweepTiming.flightSlowFactor : 1;
    const dt = inHitStop ? 0 : Math.min(50, delta) * scale;
    const now = this.lastClock += dt;
    this.attackCue.setVisible(now < this.attackCueUntil);
    this.updateParade(now);
    if (this.stageState !== 'battle') return;

    if (this.ultActive && this.battleElapsed >= this.ultEndAt) {
      this.finishUltimate(false);
    }
    if (this.silkCocoons.length > 0 && this.battleElapsed >= this.silkBindEndReal) {
      this.finishSilkBind(now);
    }
    if (this.silkLeadUntil > 0 && now >= this.silkLeadUntil) {
      this.silkLeadUntil = 0;
      this.silkCocoons = silkBindLayout.map((pt) => ({ ...pt, hp: 2 }));
      this.silkBindEndReal = this.battleElapsed + silkBindTiming.counterRealMs;
      this.dom.stance.textContent = '百絲縛魂 · 火符一發破繭';
      this.showAttackCue('擊破絲繭 · 火符一發，其他符兩發', now, silkBindTiming.counterRealMs * silkBindTiming.slowFactor);
      this.audio.duckScore(0.3);
      this.audio.playSilkCue('seal');
    }
    if (this.stageState !== 'battle') return;

    this.inputState.sync(true, now, realMs);
    stepWard(this.ward, now, dt);

    if (refreshPuppetThreads(this.boss, now)) {
      this.dom.stance.textContent = '花娘重新結回紫絲牽線！瞄準紫絲或彈反靈燈！';
    }

    // 胸腹是硬紙殼。命中只移動及旋轉整個紙偶，牽線與魂印跟著同一個座標走。
    const recoil = Math.max(0, 1 - (now - this.bossRecoilAt) / 210) ** 2;
    const sway = bossArt.sway[this.boss.phase];
    const staggered = now < this.boss.staggerUntil;
    this.bossCenterX = bossArt.centerX
      + Phaser.Math.Clamp(Math.sin(now * 0.00175) * sway + recoil * 14, -sway, sway);
    this.bossCenterY = bossArt.feetY - bossArt.height / 2
      + Math.sin(now * 0.002) * 7 - recoil * 8 + (staggered ? 10 : 0);
    const flinch = this.stitchFlinch;
    const wristDrop = flinch ? flinch.side * Math.max(0, 1 - (now - flinch.at) / 240) * 0.11 : 0;
    const sweep = this.sweepMotion(now);
    this.bossDrawTilt = this.boss.tiltRad + recoil * 0.075 + wristDrop + (sweep ? sweep.cast.side * sweep.pose.drop * 0.095 : 0);

    const awakening = this.boss.phase === 2 && now < this.turnUntil
      ? Math.sin(Math.PI * Phaser.Math.Clamp((now - this.boss.awakenedAt) / puppetAttackTiming.phaseTurnMs, 0, 1))
      : 0;
    const castProgress = Math.max(this.castProgress(), awakening * 0.8);
    const tint = now < this.bossFlashUntil ? 0xdbcaff : undefined;
    const jiggleOffset = fanService ? this.jiggle.step(inHitStop ? 0 : Math.min(40, delta)) : { x: 0, y: 0 };
    this.hitArtMotion = fanService && this.jiggle.active()
      ? Math.max(0, 1 - Math.hypot(jiggleOffset.x, jiggleOffset.y) / 13) : 1;
    for (const c of this.candles) {
      const k = c.flicker.step(dt);
      c.outer.setScale(0.78 * (0.9 + k * 0.2)).setAlpha(0.28 * k).setTint(0x9b6bff);
      c.core.setScale(0.26 * (0.9 + k * 0.15)).setAlpha(0.55 * k).setTint(0xfde68a);
    }
    this.rig.setTint(tint);
    this.rig.update({
      now,
      centerX: this.bossCenterX,
      centerY: this.bossCenterY,
      tiltRad: this.bossDrawTilt,
      castIntensity: castProgress,
      staggered,
      phase: this.boss.phase,
      jiggle: jiggleOffset,
      wrists: sweep ? this.sweepOffsets(sweep.cast, sweep.pose)
        : this.castKind === 'butterfly' && now < this.castAnimUntil ? [this.butterflyWrist(now)]
        : this.silkStrain() > 0 ? [this.silkWrist(-1), this.silkWrist(1)]
        : this.stitchPose ? [this.stitchWrist(-1), this.stitchWrist(1)]
        : this.castKind === 'lantern' ? this.lanternRigOffsets(now) : undefined,
    });
    this.drawAttackPose(castProgress, tint, this.hitArtMotion);
    const ease = Math.min(1, dt / 75);
    this.swordRise = Phaser.Math.Linear(this.swordRise, Number(this.inputState.warding), ease);
    this.throwRise = Phaser.Math.Linear(this.throwRise, Number(this.inputState.held && !this.inputState.warding), ease);

    // 左鍵擲符
    const spec = TALISMAN_SPECS[this.selectedTalisman];
    if (!inHitStop && !this.ultActive && now >= this.turnUntil
      && this.inputState.held && !this.inputState.warding && realMs - this.lastShotAt >= spec.cooldownMs) {
      this.lastShotAt = realMs;
      this.lastThrowAt = now;
      const { element, fallback } = resolveThrow(this.selectedTalisman, this.spirit, (e) => TALISMAN_SPECS[e].spiritCost);
      if (fallback) this.setTalisman('basic');
      else this.spirit = Math.max(0, this.spirit - TALISMAN_SPECS[element].spiritCost);

      this.sfx.play('throw');
      const origin = combatThrowOrigin(combatThrowPose(1, this.throwRise));
      this.talismans.push({
        fromX: origin.x,
        fromY: origin.y,
        toX: this.pointerX,
        toY: this.pointerY,
        born: now,
        duration: element === 'wind' ? 115 : 145,
        element,
        spinSign: Math.random() < 0.5 ? -1 : 1,
      });
      this.resolveShotImpact(this.pointerX, this.pointerY, element, now);
    }
    if (this.stageState !== 'battle') return;

    if (this.curse && now >= this.curse.endsAt) {
      this.enterSilkPrison();
      return;
    }
    if (!inHitStop && !this.curse && !this.ultActive && now >= this.boss.staggerUntil && !this.sweep && !this.parade && this.silkLeadUntil === 0 && this.silkCocoons.length === 0 && this.stitchNets.length === 0 && now >= this.nextAttackAt && this.reflects.length === 0) {
      if (!this.curseUsed && this.boss.phase === 2 && this.boss.hp <= this.boss.maxHp * 0.3 && this.projectiles.length === 0) this.startCurse(now);
      else if (this.paradeQueued) this.startParade(now);
      else this.startAttack(now);
    }

    this.updateProjectiles(now, realMs);
    if (this.stageState !== 'battle') return;
    this.updateReflects(now);
    if (this.stageState !== 'battle') return;
    this.updateSweep(now, realMs);
    if (this.stageState !== 'battle') return;
    this.updateStitchNets(now, realMs);
    if (this.stageState !== 'battle') return;

    // 繪製 4 條紫絲牽線
    if (this.boss.phase === 1) {
      for (const t of this.boss.threads) {
        if (t.hp <= 0) continue;
        const b = this.threadBottomPos(t);
        this.drawBoundThread(t, b, now);
      }
    } else {
      this.drawAwakenedAura(now, castProgress);
      if (now < this.turnUntil) this.drawAwakeningThreads(now);
    }

    // 繪製胸口魂印
    if (this.curse) {
      drawSoulSeal(this.fxFront, this.corePoint(), now, this.curse.endsAt, 3000, this.coreHitAt);
    } else if (this.isCoreOpen()) {
      drawSoulSeal(this.fxFront, this.corePoint(), now, this.boss.staggerUntil, puppetTuning.staggerMs, this.coreHitAt);
    }

    // 繪製五行大招五芒星節點與「百絲縛魂」紫金絲繭
    if (this.ultActive) this.drawUltimateNodes(now);
    this.drawSilkBind(now);

    drawFlyingTalismans(this.fxFront, this.talismans, now);
    drawElementalBursts(this.fxFront, this.bursts, now);
    if (this.ultExplosion) {
      drawUltimateExplosion(this.fxFront, this.ultExplosion, now);
      if (now - this.ultExplosion.born > this.ultExplosion.duration) this.ultExplosion = undefined;
    }
    this.drawPaperImpacts(now);
    this.drawLanternAftermath(now);
    this.feedback.draw(now);

    this.drawReactionText(now);
    const aim = this.resolveAim(this.pointerX, this.pointerY);
    const origin = this.drawPlayerForeground(now);
    drawCombatSight(this.sightGfx, origin, { x: this.pointerX, y: this.pointerY }, aim.target, false, now - this.coreHitAt < 120, TALISMAN_SPECS[this.selectedTalisman].color);
    this.syncHud();
  }

  private drawUltimateNodes(now: number) {
    const nodes = ULTIMATE_REGISTRY.five_elements_star.nodes;
    this.fxFront.fillStyle(0x06040a, 0.45).fillRect(0, 0, W, H);
    // 畫出已連線的五芒星線條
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

  private drawAttackPose(progress: number, tint: number | undefined, hitArtMotion: number) {
    this.stitchOverlay.setVisible(false);
    this.stitchPushRig?.setAlpha(0);
    if (this.boss.phase === 1 || this.castKind === 'lantern' || hitArtMotion < 0.88) {
      this.attackPose.setVisible(false);
      this.rig.setAlpha(1);
      return;
    }
    const stitchFrame = this.stitchArtFrame();
    if (stitchFrame) {
      const sprites = [this.attackPose, this.stitchOverlay];
      for (const [index, sprite] of sprites.entries()) {
        const layer = stitchFrame[index];
        sprite.setVisible(!!layer && layer.alpha > 0);
        if (!layer || layer.alpha <= 0) continue;
        const [u, v] = stitchArt[layer.key].origin;
        sprite.setTexture('stitch-art-' + layer.key)
          .setOrigin(layer.flip ? 1 - u : u, v)
          .setPosition(this.bossCenterX, bossArt.feetY)
          .setDisplaySize(bossArt.height * 2 / 3, bossArt.height)
          .setRotation(this.stitchArtTilt(layer.key)).setFlipX(!!layer.flip).setAlpha(layer.alpha);
        if (tint !== undefined) sprite.setTint(tint);
        else sprite.clearTint();
      }
      const pose = this.stitchPose;
      const push = stitchFrame.find((layer) => layer.key === 'push');
      const wrists = pose ? [this.stitchPushWrist(-1), this.stitchPushWrist(1)] : [];
      if (this.stitchPushRig && push && push.alpha > 0 && wrists.some((wrist) => wrist.dy > 0.1)) {
        const { height, feetY } = bossArt;
        const width = height * 2 / 3;
        const [u, v] = stitchArt.push.origin;
        const tilt = this.stitchArtTilt('push');
        const dx = (0.5 - u) * width;
        const dy = (0.5 - v) * height;
        this.stitchPushRig.update({
          now: this.lastClock,
          centerX: this.bossCenterX + dx * Math.cos(tilt) - dy * Math.sin(tilt),
          centerY: feetY + dx * Math.sin(tilt) + dy * Math.cos(tilt),
          tiltRad: tilt,
          castIntensity: 0,
          staggered: false,
          phase: 2,
          wrists,
        });
        this.stitchPushRig.setTint(tint);
        this.stitchPushRig.setAlpha(push.alpha);
        sprites[stitchFrame.indexOf(push)].setVisible(false);
      }
      this.rig.setAlpha(stitchFrame.length === 2 && stitchFrame.every((layer) => layer.alpha > 0)
        ? 0 : 1 - (stitchFrame[0]?.alpha || stitchFrame[1]?.alpha || 0));
      return;
    }
    const active = !!this.castKind && progress > 0.01;
    this.attackPose.setVisible(active);
    if (!active) {
      this.rig.setAlpha(1);
      return;
    }
    const alpha = this.poseBlend();
    const pose = 'maiden-p' + this.boss.phase + '-' + this.castKind;
    if (this.attackPose.texture.key !== pose) this.attackPose.setTexture(pose);
    this.attackPose.setPosition(this.bossCenterX, this.bossCenterY)
      .setDisplaySize(bossArt.width, bossArt.height).setRotation(this.bossDrawTilt)
      .setOrigin(0.5).setFlipX(false).setAlpha(alpha);
    if (tint !== undefined && this.game.renderer.type === Phaser.WEBGL) this.attackPose.setTint(tint);
    else this.attackPose.clearTint();
    this.rig.setAlpha(1 - alpha ** 2);
  }

  private drawPlayerForeground(now: number) {
    const sword = combatSwordPose(now, this.inputState.warding, this.inputState.guardStart, this.swordRise, this.lastGuardAt);
    this.sword.setVisible(true).setDisplaySize(combatArt.sword.width, combatArt.sword.height)
      .setPosition(sword.x, sword.y).setRotation(sword.angle);
    const flick = Math.max(0, 1 - (now - this.lastThrowAt) / combatArt.throwKickMs);
    const hand = combatThrowPose(flick, this.throwRise);
    this.throwHand.setVisible(true).setDisplaySize(combatArt.hand.width, combatArt.hand.height)
      .setPosition(hand.x, hand.y).setRotation(hand.angle);
    return combatThrowOrigin(hand);
  }

  private paperImpact(x: number, y: number, kind: PaperImpact['kind'], now: number) {
    this.paperImpacts.push({ x, y, kind, at: now });
    if (kind === 'body') return;
    const stop = kind === 'snap' ? 85 : kind === 'parry' ? 100 : 50;
    this.hitStopUntil = Math.max(this.hitStopUntil, performance.now() + stop);
    this.cameras.main.shake(kind === 'core' ? 110 : 180, kind === 'core' ? 0.005 : 0.009);
  }

  private drawPaperImpacts(now: number) {
    this.paperImpacts = this.paperImpacts.filter(({ x, y, kind, at }) => {
      const age = (now - at) / (kind === 'body' ? 220 : 420);
      if (age >= 1) return false;
      const color = kind === 'snap' ? 0xdfaff8 : kind === 'core' ? 0xe8cf9f : 0xe6d6b9;
      const count = kind === 'body' ? 5 : 14;
      const spread = kind === 'body' ? 33 : kind === 'snap' ? 94 : 108;
      const fade = 1 - age;
      for (let i = 0; i < count; i++) {
        const angle = i * Math.PI * 2 / count + at * 0.007 + age * (i % 2 ? 0.6 : -0.6);
        const r = 4 + spread * (1 - fade ** 2) * (0.55 + (i % 4) * 0.14);
        const px = x + Math.cos(angle) * r;
        const py = y + Math.sin(angle) * r + age * age * 17;
        this.fxFront.fillStyle(color, fade * 0.94)
          .fillTriangle(px - 3, py + 2, px + 5, py - 2, px + Math.sin(angle) * 7, py + 5);
      }
      if (kind === 'core') {
        this.fxFront.lineStyle(2 + 3 * fade, color, fade * 0.8)
          .strokeEllipse(x, y, 22 + age * spread * 2, 18 + age * spread * 1.25);
      }
      return true;
    });
  }

  private resolveShotImpact(x: number, y: number, element: TalismanElement, now: number) {
    if (this.curse) {
      const core = this.corePoint();
      if (now >= this.curse.endsAt || Math.hypot(x - core.x, y - core.y) > 45) return;
      this.coreHitAt = now;
      this.sfx.play('coreHit');
      if (--this.curse.hitsLeft > 0) {
        this.showAttackCue(`終極縛魂咒 · 還需 ${this.curse.hitsLeft} 符破印`, now, this.curse.endsAt - now);
      } else {
        this.curse = undefined;
        this.boss.staggerUntil = this.nextAttackAt = now + 1800;
        this.sfx.play('interrupt');
        this.showAttackCue('終極縛魂咒打斷 · 紙心露出', now, 1800);
      }
      return;
    }
    if (now < this.turnUntil) return;
    if (this.parade) {
      const index = this.parade.units.findIndex((unit, i) => unit.hp > 0 && this.onParadeTarget(i, x, y));
      if (index < 0) return;
      const unit = this.parade.units[index];
      unit.hp--;
      this.bursts.push({ x, y, born: now, duration: 260, element });
      if (unit.hp === 0) {
        unit.sprite.setVisible(false);
        this.paperImpact(x, y, 'snap', now);
        this.audio.playThreadSnap();
      } else this.audio.playStitchCue('chip');
      return;
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const l = this.projectiles[i];
      if (l.kind === 'cyanParry') continue;
      const point = projectilePoint(l, now);
      if (point && Math.hypot(x - point.x, y - point.y) <= point.hitRadius) {
        const { x: lx, y: ly } = point;
        l.sprite?.destroy();
        this.projectiles.splice(i, 1);
        this.bursts.push({ x: lx, y: ly, born: now, duration: 360, element });
        if (l.kind === 'butterfly') {
          this.audio.playButterflyCue('reward');
          this.paperImpact(lx, ly, 'snap', now);
        } else this.sfx.play('lanternBreak');
        const heal = l.kind === 'butterfly' ? healTuning.butterfly : 5;
        const before = this.playerHp;
        this.playerHp = healPlayer(this.playerHp, heal, this.maxPlayerHp);
        this.spirit = Math.min(this.maxSpirit, this.spirit + 6);
        const displayedHeal = l.kind === 'butterfly' ? this.playerHp - before : heal;
        if (displayedHeal > 0) this.feedback.number(lx, ly, displayedHeal, 'heal', now);
        return;
      }
    }

    for (const c of this.silkCocoons) {
      if (c.hp <= 0 || Math.hypot(x - c.x, y - c.y) > 48) continue;
      c.hp -= element === 'fire' ? 2 : 1;
      this.bursts.push({ x: c.x, y: c.y, born: now, duration: 320, element });
      if (c.hp <= 0) {
        this.audio.playThreadSnap();
        this.paperImpact(c.x, c.y, 'snap', now);
        this.spirit = Math.min(this.maxSpirit, this.spirit + 10);
        if (this.silkCocoons.every((node) => node.hp <= 0)) this.finishSilkBind(now);
      } else {
        this.audio.playStitchCue('chip');
      }
      return;
    }

    for (const net of this.stitchNets) {
      for (const web of net.webs) {
        if (web.landed || stitchStage(now - net.born, web.side === net.firstSide) !== 'counter') continue;
        const point = this.stitchWebPoint(net, web, now - net.born);
        if (web.hp <= 0 || !point || Math.hypot(x - point.x, y - point.y) > 58) continue;
        const res = applySpiderwebShot(web.hp, element);
        web.hp = res.nextHp;
        this.bursts.push({ ...point, born: now, duration: 320, element });
        this.feedback.number(point.x, point.y, res.damage, 'boss', now);
        if (res.broken) {
          web.brokenAt = now - net.born;
          this.stitchFlinch = { side: web.side, at: now };
          this.paperImpact(point.x, point.y, 'snap', now);
          this.spirit = Math.min(this.maxSpirit, this.spirit + 8);
          if (net.webs.every((remaining) => remaining.hp <= 0)) {
            this.stats.webs++;
            this.audio.playStitchCue('collapse');
            this.stitchNets.splice(this.stitchNets.indexOf(net), 1);
            this.boss.staggerUntil = Math.max(this.boss.staggerUntil, now + stitchTiming.breakMs);
            this.nextAttackAt = this.boss.staggerUntil;
            this.bossRecoilAt = now;
            this.showAttackCue('合絲網全破 · 乘隙攻擊紙心', now, stitchTiming.breakMs);
            this.dom.stance.textContent = '雙網全破！花娘失衡露出紙心！';
          } else {
            this.audio.playThreadSnap();
            this.dom.stance.textContent = web.side === -1 ? '左網已斷 · 留意右側' : '右網已斷 · 留意左側';
          }
        } else {
          this.audio.playStitchCue('chip');
        }
        return;
      }
    }

    const aim = this.resolveAim(x, y);
    if (aim.target === 'none') return;

    // 胸部彈簧晃動與惹怒百鬼夜行（對標鬼新娘 EN-01）
    let retort = false;
    if (fanService) {
      const u = 0.5 + (x - this.bossCenterX) / bossArt.width;
      const v = 0.5 + (y - this.bossCenterY) / bossArt.height;
      if (inPuppetChest(u, v, 2)) {
        retort = aim.target === 'body';
        this.jiggle.impulse((x < this.bossCenterX ? 1 : -1) * 115, -210);
        if (this.rageMeter.hit(now, this.boss.phase, this.isCoreOpen()) === 'trigger') this.paradeQueued = true;
      }
    }

    const zone = aim.target === 'ribbon' ? 'thread' : aim.target === 'core' ? 'core' : 'body';
    const beforeHp = this.boss.hp;
    const outcome = applyPuppetShot(this.boss, zone, element, now, aim.threadId);
    this.spirit = Math.min(this.maxSpirit, this.spirit + outcome.spiritGain);
    this.bursts.push({ x, y, born: now, duration: 340, element });
    if (outcome.brokenThreadId || outcome.damageDealt > 0) this.bossRecoilAt = now;

    if (outcome.brokenThreadIds?.length) {
      this.stats.snaps += outcome.brokenThreadIds.length;
      if (this.sweep && now - this.sweep.born < puppetSweepTiming.impactMs
        && outcome.brokenThreadIds.includes(this.sweep.thread)) this.cancelSweep(now);
      this.audio.playThreadSnap();
      this.paperImpact(x, y, 'snap', now);
      this.dom.stance.textContent = outcome.triggeredStagger
        ? '四絲全斷！花娘失衡露出「紙心魂印」，快用雷符猛攻！'
        : '切斷一條紫絲！花娘重心歪斜了！';
    }
    if (outcome.damageDealt > 0) {
      this.bossFlashUntil = now + 75;
      if (zone === 'core') {
        this.paperImpact(x, y, 'core', now);
        this.coreHitAt = now;
        this.sfx.play('coreHit');
        this.feedback.number(x, y, outcome.damageDealt, 'core', now);
      } else {
        this.paperImpact(x, y, 'body', now);
        if (!outcome.brokenThreadIds?.length) this.audio.playStitchCue('body');
        this.feedback.number(x, y, outcome.damageDealt, 'boss', now);
      }
    }
    if (outcome.triggeredPhase2) this.enterPhase2(now);
    else if (this.boss.hp > 0 && (retort || outcome.damageDealt > 0)) {
      this.playHitReaction(beforeHp, retort, now);
    }
    if (this.boss.hp <= 0) this.showEnd(true);
  }

  private playHitReaction(beforeHp: number, retort: boolean, now: number) {
    if (now - this.lastReactionAt < 1600 || this.paradeQueued || this.parade || this.sweep
      || this.stitchNets.length || this.silkLeadUntil || this.silkCocoons.length
      || this.projectiles.some((projectile) => projectile.kind !== 'butterfly')) return;

    const threshold = ([35, 60, 80] as const).find((percent) => {
      const hp = puppetTuning.maxBossHp * percent / 100;
      return beforeHp > hp && this.boss.hp <= hp;
    });
    const clip = threshold ? `react-hit-${threshold}` as const
      : retort ? (Math.random() < 0.5 ? 'react-retort-01' : 'react-retort-02') : undefined;
    if (clip && this.audio.playVoice(clip)) this.lastReactionAt = now;
  }

  private enterPhase2(now: number) {
    this.audio.setWorkshopPhase(2);
    this.reactionTextAt = -Infinity;
    this.stitchPose = undefined;
    this.sweep = undefined;
    this.sweepExit = undefined;
    this.silkLeadUntil = 0;
    this.clearProjectiles();
    this.stitchNets = [];
    this.attackIndex = 0;
    this.turnUntil = now + puppetAttackTiming.phaseTurnMs;
    this.nextAttackAt = this.turnUntil;
    this.attackCueUntil = 0;
    this.audio.playStitchCue('collapse');
    this.cameras.main.flash(320, 97, 50, 152);
    this.cameras.main.shake(260, 0.012);
    this.hitStopUntil = performance.now() + 210;
    this.castKind = undefined;
    this.castAnimStart = now;
    this.castAnimUntil = now + 850;
    this.dom.stance.textContent = '【二階覺醒】她開始操縱場上的絲線 · 破網露出紙心';
    this.showAttackCue('線斷了……誰才是做紙偶的人？', now, puppetAttackTiming.phaseTurnMs);
    if (!this.audio.playVoice('cue-awaken', true)) {
      this.audio.stopVoice();
      this.audio.speak('線斷了，才好教你看看，誰才是做紙偶的人。');
    }
  }

  private startCurse(now: number) {
    this.curseUsed = true;
    this.curse = { endsAt: now + 3000, hitsLeft: 6 };
    this.audio.stopVoice();
    this.audio.playSilkCue('gather');
    this.showAttackCue('終極縛魂咒 · 六符破印', now, 3000);
  }

  private enterSilkPrison() {
    this.curse = undefined;
    this.stageState = 'nether';
    this.inputState.reset();
    this.setFightVisible(false);
    this.dom.panel.hidden = true;
    document.body.classList.add('in-nether');
    this.audio.stopVoice();
    this.audio.pause();
    const entry: SurvivorEntry = {
      hp: this.playerHp,
      maxHp: this.maxPlayerHp,
      theme: 'puppet',
      onExit: ({ win, hp }) => {
        this.scene.resume();
        document.body.classList.remove('in-nether');
        this.playerHp = hp;
        this.audio.resume();
        if (!win) {
          this.showEnd(false);
          return;
        }
        this.stageState = 'battle';
        this.setFightVisible(true);
        this.nextAttackAt = this.lastClock + 1200;
        this.showAttackCue('三軸皆斷 · 重返紙紮坊', this.lastClock, 1200);
      },
    };
    this.scene.launch('survivor', entry);
    this.scene.pause();
  }

  private startAttack(now: number) {
    this.reactionTextAt = -Infinity;
    this.audio.stopVoice();
    this.stitchPose = undefined;
    this.sweepExit = undefined;
    this.lanternGestures = [];
    const phase = this.boss.phase;
    const index = this.attackIndex++;
    const attack = puppetAttackAt(phase, index);
    const timing = puppetAttackTiming;
    const recovery = timing.recoveryMs[phase];
    const side = Math.floor(index / 2) % 2 === 0 ? 1 : -1;

    if (attack === 'silkBind') {
      this.castKind = 'stitch';
      this.castAnimStart = now;
      this.silkLeadUntil = now + silkBindTiming.windupMs;
      this.castAnimUntil = this.silkLeadUntil;
      this.audio.playSilkCue('gather');
      this.showAttackCue('百絲縛魂 · 絲線正在收攏', now, silkBindTiming.windupMs);
      return;
    }
    if (attack === 'sweep') {
      const shoulder = this.boss.threads.find((thread) => thread.hp > 0
        && thread.id === (side === -1 ? 'leftShoulder' : 'rightShoulder'));
      if (!shoulder) {
        this.nextAttackAt = now + puppetSweepTiming.recoveryMs;
        this.showAttackCue('肩線已斷 · 掃線失勢', now, puppetSweepTiming.recoveryMs);
        return;
      }
      this.sweep = { born: now, side, thread: shoulder.id };
      this.castKind = 'stitch';
      this.castAnimStart = now;
      this.castAnimUntil = now + puppetSweepTiming.impactMs;
      this.audio.playSweepCue('strain');
      this.showAttackCue('勒肩掃線 · 射斷發亮肩線或格擋', now, puppetSweepTiming.impactMs);
      return;
    }

    if (attack === 'stitch') {
      this.castKind = 'stitch';
      this.castAnimStart = now;
      this.castAnimUntil = now + stitchImpactAt(false) + stitchTiming.recoveryPoseMs;
      const net: StitchNet = {
        born: now,
        firstSide: this.stitchFirstSide,
        webs: [
          { side: -1, x: 265, y: H * 0.43, hp: spiderwebTuning.coreMaxHp },
          { side: 1, x: W - 265, y: H * 0.43, hp: spiderwebTuning.coreMaxHp },
        ],
      };
      this.stitchPose = net;
      this.stitchNets.push(net);
      this.stitchFirstSide = this.stitchFirstSide === 1 ? -1 : 1;
      this.nextAttackAt = this.castAnimUntil + recovery;
      this.audio.playStitchCue('pull');
      this.dom.stance.textContent = '合絲網 · 射破金核或橫劍格擋';
      this.showAttackCue('合絲網 · 射破金核或橫劍格擋', now, stitchImpactAt(false));
      return;
    }
    if (attack === 'butterfly') {
      this.castKind = 'butterfly';
      this.butterflySide = side;
      this.castAnimStart = now;
      const release = now + butterflyTiming.windupMs;
      this.castAnimUntil = release + butterflyTiming.settleMs;
      const butterfly = this.spawnProjectile('butterfly', release, side);
      this.nextAttackAt = butterfly.born + butterfly.duration + recovery;
      this.showAttackCue('金紙蝶 · 擲符擊破可回血', now, 900);
      return;
    }

    this.castKind = 'lantern';
    this.castAnimStart = now;
    const windup = attack === 'heldCyan' ? timing.heldLanternWindupMs : timing.lanternWindupMs;
    const release = now + windup;
    const cross = attack === 'lanternCross';
    const kind = attack === 'violet' || cross ? 'red' : 'cyanParry';
    const first = this.spawnProjectile(kind, release, side);
    this.lanternGestures.push({ side, at: now, release });
    const last = cross ? this.spawnProjectile('cyanParry', release + timing.crossCyanDelayMs, side === 1 ? -1 : 1) : first;
    if (cross) this.lanternGestures.push({ side: last.side, at: last.born - timing.lanternWindupMs, release: last.born });
    this.audio.playLanternCue('windup');
    this.castAnimUntil = last.born + timing.lanternReleasePoseMs;
    this.nextAttackAt = Math.max(last.born + last.duration, first.born + first.duration) + recovery;
    this.showAttackCue(cross ? '交燈 · 擊落紫燈，再格擋青燈'
      : attack === 'heldCyan' ? '懸青燈 · 等它亮起才擋'
        : kind === 'cyanParry' ? '青金靈燈 · 準時格擋可彈反' : '紫燈逼近 · 擲符擊落',
    now, windup + 500);
  }

  private startParade(now: number) {
    this.reactionTextAt = -Infinity;
    this.paradeQueued = false;
    this.parade = {
      at: this.battleElapsed,
      units: workshopParade.units.map((unit) => ({
        hp: unit.hp,
        sprite: this.add.image(0, 0, 'puppet-parade-' + unit.kind).setDepth(2.65).setVisible(false),
      })),
    };
    this.audio.duckScore(0.34);
    this.audio.playStitchCue('collapse');
    if (!this.audio.playVoice('cue-parade', true)) {
      this.audio.stopVoice();
      this.audio.speak('紙坊聽令。把這道士送回去。');
    }
    this.showAttackCue('紙坊百鬼夜行', now, 1500);
    this.dom.stance.textContent = '紙坊百鬼夜行 · 剪紙面具先行，紙獅需要兩符';
  }

  private onParadeTarget(index: number, x: number, y: number) {
    if (!this.parade) return false;
    const point = workshopParadePoint(index, this.battleElapsed - this.parade.at);
    return !!point && !point.arrived && Math.hypot(x - point.x, y - point.y) <= this.paradeRadius(point.size);
  }

  private paradeRadius(size: number) {
    return paradeHitRadius(size, this.dom.play.classList.contains('screen-controls'));
  }

  private updateParade(now: number) {
    const parade = this.parade;
    if (!parade) return;
    const elapsed = this.battleElapsed - parade.at;
    if (elapsed >= workshopParade.counterAt) drawRedVignette(this.fxBack, 0.72, W, H);
    let nextImpact = Infinity;
    for (const [index, unit] of parade.units.entries()) {
      if (unit.hp <= 0) continue;
      const point = workshopParadePoint(index, elapsed);
      if (!point) continue;
      if (point.arrived) {
        unit.hp = 0;
        unit.sprite.setVisible(false);
        this.playerHp = Math.max(0, this.playerHp - workshopParade.missDamage);
        this.stats.hits++;
        this.audio.playStitchCue('impact');
        this.cameras.main.shake(100, 0.005);
        this.feedback.number(point.x, point.y, workshopParade.missDamage, 'player', now);
        if (this.playerHp <= 0) { this.showEnd(false); return; }
      } else {
        const spec = workshopParade.units[index];
        nextImpact = Math.min(nextImpact, spec.start + spec.duration);
        unit.sprite.setVisible(true).setPosition(point.x, point.y).setDisplaySize(point.size, point.size)
          .setRotation(point.rotation).setAlpha(point.alpha);
        drawWeakPoint(this.sightGfx, point, point.life, spec.hp - unit.hp, spec.hp, this.paradeRadius(point.size));
      }
    }
    if (Number.isFinite(nextImpact)) {
      const left = Math.max(0, nextImpact - elapsed) / 1000;
      this.showAttackCue(`射落紙偶 · 最近抵達 ${left.toFixed(1)} 秒`, now, 120);
    }
    if (parade.units.every((unit) => unit.hp <= 0)) {
      parade.units.forEach(({ sprite }) => sprite.destroy());
      this.parade = undefined;
      this.audio.duckScore(1);
      this.nextAttackAt = now + 1150;
      this.showAttackCue('紙偶退散', now, 850);
    }
  }

  private showAttackCue(text: string, now: number, duration: number) {
    this.attackCueUntil = now + duration;
    this.attackCue.setText(text).setVisible(true);
  }

  private showReactionText(text: 'プツッ' | 'バキッ', side: -1 | 1, now: number) {
    this.reactionTextAt = now;
    this.reactionTextSide = side;
    this.reactionText.setText(text).setRotation(side * 0.15)
      .setColor(text === 'プツッ' ? '#ffe4ab' : '#efccff');
  }

  private drawReactionText(now: number) {
    const elapsed = now - this.reactionTextAt;
    if (elapsed >= 500 || this.ultActive) {
      this.reactionText.setVisible(false);
      return;
    }
    const side = this.reactionTextSide;
    const x = this.bossCenterX + side * (191 + elapsed * 0.06);
    const y = this.bossCenterY - 35 - elapsed * 0.025;
    const nearSight = Math.abs(x - this.pointerX) < 88 && Math.abs(y - this.pointerY) < 48;
    const alpha = Math.min(1, (500 - elapsed) / 165);
    const scale = 1 + 0.13 * Math.max(0, 1 - elapsed / 100);
    const core = this.corePoint();
    const nearCore = this.isCoreOpen() && Math.abs(x - core.x) < 92 && Math.abs(y - core.y) < 55;
    this.reactionText.setVisible(!nearSight && !nearCore).setPosition(x, y).setAlpha(alpha).setScale(scale);
  }

  private drawAwakenedAura(now: number, cast: number) {
    const t = now / 1000;
    const intensity = 0.7 + 0.3 * cast;
    for (let i = 0; i < 10; i++) {
      const drift = (t * 0.52 + i / 10) % 1;
      const side = i % 2 === 0 ? -1 : 1;
      const x = this.bossCenterX + side * (100 + 31 * Math.sin(i * 2.4 + drift * Math.PI));
      const y = this.bossCenterY + 205 - drift * 390;
      const opacity = Math.sin(drift * Math.PI) * intensity;
      const color = i % 3 === 0 ? 0xc14578 : 0x8a47ce;
      for (const [width, alpha] of [[19, 0.12], [5, 0.36]]) {
        this.fxBack.lineStyle(width, color, opacity * alpha).beginPath().moveTo(x, y);
        for (let step = 1; step <= 8; step++) {
          const p = step / 8;
          const bend = Math.sin(p * 4.5 + t * 3.6 + i) - Math.sin(t * 3.6 + i);
          this.fxBack.lineTo(x + bend * 27 + side * p * 19, y - p * 112);
        }
        this.fxBack.strokePath();
      }
    }
  }

  private drawBoundThread(thread: PuppetThread, hand: { x: number; y: number }, now: number) {
    const ratio = thread.hp / thread.maxHp;
    const active = this.sweep?.thread === thread.id;
    const fx = this.fxBack;
    fx.lineStyle(5, 0x0a090d, 0.98).lineBetween(thread.topX, thread.topY, hand.x, hand.y);
    fx.lineStyle(1.6, active ? 0xffd68b : ratio <= 0.5 ? 0xe9e6dd : 0xaba8b0, active ? 1 : 0.88)
      .lineBetween(thread.topX, thread.topY, hand.x, hand.y);
    const dx = hand.x - thread.topX;
    const dy = hand.y - thread.topY;
    const length = Math.max(1, Math.hypot(dx, dy));
    for (const side of [-1, 1]) {
      fx.beginPath();
      fx.lineStyle(side === -1 ? 5 : 2.1, side === -1 ? 0x100e14 : active ? 0xffdfab : 0xe9e6e4, side === -1 ? 0.74 : 0.5);
      for (let i = 0; i <= 30; i++) {
        const t = i / 30;
        const envelope = Math.sin(t * Math.PI) * (4 + 3 * (1 - ratio));
        const wave = side * Math.sin(t * 25 - now / 180 + thread.topX) * envelope;
        const x = thread.topX + dx * t + dy * wave / length;
        const y = thread.topY + dy * t - dx * wave / length;
        if (i === 0 || (side === 1 && i % 5 === 0)) fx.moveTo(x, y);
        else fx.lineTo(x, y);
      }
      fx.strokePath();
    }
    this.fxFront.fillStyle(active ? 0xffd68b : 0xe7e3de, 0.87).fillCircle(hand.x, hand.y, active ? 5 : 3);
  }

  private drawAwakeningThreads(now: number) {
    const t = (now - this.boss.awakenedAt) / puppetAttackTiming.phaseTurnMs;
    const alpha = (1 - t) ** 2;
    for (const thread of this.boss.threads) {
      const wrist = this.posePoint(thread.anchorDx, thread.anchorDy);
      const side = thread.topX < W / 2 ? -1 : 1;
      this.fxFront.lineStyle(3, 0xe9e6de, alpha)
        .lineBetween(thread.topX, thread.topY, wrist.x + side * 100 * t, wrist.y - 170 * t - 35);
      this.fxFront.lineBetween(wrist.x, wrist.y, wrist.x + side * (15 + 88 * t), wrist.y + 30 + 95 * t);
    }
  }

  private spawnProjectile(kind: LanternProjectile['kind'], now: number, side: -1 | 1) {
    const origin = kind === 'butterfly' ? this.butterflyHand(now)
      : this.boss.phase === 1 ? this.threadBottomPos(this.boss.threads[side === -1 ? 2 : 3])
        : this.posePoint(side * 82, side === -1 ? 102 : 60);
    // 拉開上・中・下三路空間，不再全部壓在 H - 70 底邊（對齊 S02_02 空間鐵律）
    const targetY = kind === 'butterfly'
      ? H * 0.30 + side * 35
      : kind === 'cyanParry'
        ? H * 0.60
        : H * (0.34 + (this.attackIndex % 2) * 0.16);
    const projectile: LanternProjectile = {
      kind,
      fromX: origin.x,
      fromY: origin.y,
      toX: kind === 'butterfly' ? W / 2 - side * 360 : kind === 'cyanParry' ? W / 2 + side * 92 : W / 2 + side * 196,
      toY: targetY,
      born: now,
      duration: kind === 'cyanParry' ? puppetAttackTiming.cyanFlightMs
        : kind === 'butterfly' ? butterflyTiming.flightMs : puppetAttackTiming.violetFlightMs,
      phaseSeed: Math.random() * 6,
      side,
    };
    this.projectiles.push(projectile);
    return projectile;
  }

  private updateProjectiles(now: number, realMs: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const l = this.projectiles[i];
      const p = (now - l.born) / l.duration;
      if (p < 0 && l.kind === 'butterfly') {
        const { x, y } = this.butterflyHand(now);
        const open = Phaser.Math.SmoothStep(now - this.castAnimStart, 65, butterflyTiming.windupMs);
        l.sprite ??= this.add.image(x, y, 'puppet-butterfly').setDepth(2.7);
        l.sprite.setPosition(x, y).setDisplaySize(5 + open * 22, 15 + open * 16)
          .setAlpha(open).setRotation(l.side * (0.7 - open * 0.5));
        continue;
      }
      const parry = l.kind === 'cyanParry';
      const key = l.kind === 'butterfly' ? 'puppet-butterfly' : parry ? 'puppet-lantern-cyan' : 'puppet-lantern-violet';
      if (p < 0) {
        const anchor = this.lanternHand(l.side, now);
        l.fromX = anchor.x;
        l.fromY = anchor.y;
        const charge = Math.max(0, 1 - (l.born - now) / puppetAttackTiming.lanternWindupMs);
        l.sprite ??= this.add.image(anchor.x, anchor.y, key).setDepth(2.7);
        l.sprite.setPosition(anchor.x, anchor.y).setDisplaySize(28 + charge * 25, 28 + charge * 25)
          .setAlpha(charge * 0.9).setRotation(l.side * charge * 0.23);
        continue;
      }
      if (!l.released) {
        const origin = l.kind === 'butterfly' ? this.butterflyHand(l.born)
          : this.lanternHand(l.side, l.born);
        l.fromX = origin.x;
        l.fromY = origin.y;
        l.released = true;
        if (l.kind === 'butterfly') this.audio.playButterflyCue('flutter');
        else this.audio.playLanternCue('flick');
      }
      const point = projectilePoint(l, now);
      const r = point?.radius ?? puppetLanternTrajectory(1, parry, l.side).radius;
      const lx = point?.x ?? l.toX;
      const ly = point?.y ?? l.toY;
      l.sprite ??= this.add.image(lx, ly, key).setDepth(2.7);
      const size = r * 2.58;
      if (l.kind === 'butterfly') {
        if (!point) {
          l.sprite.destroy();
          this.projectiles.splice(i, 1);
          continue;
        }
        const wingScale = 0.55 + Math.abs(Math.sin(now * 0.015 + l.phaseSeed)) * 0.45;
        l.sprite.setPosition(lx, ly).setDisplaySize(size * wingScale, size)
          .setAlpha(p > 0.9 ? (1 - p) * 10 : 1).setRotation(Math.sin(now * 0.01 + l.phaseSeed) * 0.18);
      } else {
        const perfect = parry && l.born + l.duration - now <= perfectGuardMs;
        if (perfect && !l.windowCued) {
          l.windowCued = true;
          this.audio.playLanternCue('window');
        }
        l.sprite.setPosition(lx, ly).setDisplaySize(size, size).setAlpha(1)
          .setRotation(l.side * (-0.28 + 0.58 * Math.min(1, p)));
        if (perfect) l.sprite.setTint(0xffe4a9);
        else l.sprite.clearTint();
        for (let sample = 1; sample <= 5; sample++) {
          const trail = projectilePoint(l, now - sample * 43);
          if (!trail) continue;
          const ember = (6 - sample) * 0.17;
          this.fxFront.fillStyle(parry ? 0xffd88f : 0xe9b6ff, ember * 0.75)
            .fillTriangle(trail.x, trail.y - 3, trail.x + 4 + r * 0.09, trail.y + 4, trail.x - 3, trail.y + 2);
        }
      }

      if (p >= 1) {
        this.projectiles.splice(i, 1);
        const contactSprite = l.sprite;
        const g = guardQuality(this.inputState.warding, realMs - this.inputState.guardPressedAt);
        const dmg = l.kind === 'cyanParry' ? 22 : 16;
        const hit = resolvePlayerHit(dmg, g, this.ward, this.playerHp, now);
        this.playerHp -= hit.taken;
        if (hit.counted) {
          this.stats.hits++;
          this.lanternAftermath.push({ sprite: contactSprite, at: now, x: lx, y: ly, size, side: l.side, blocked: false });
          this.hitStopUntil = Math.max(this.hitStopUntil, realMs + 65);
          this.audio.playStitchCue('impact');
          this.cameras.main.shake(185, 0.014);
          this.feedback.number(lx, ly - 30, hit.taken, 'player', now);
          if (this.playerHp <= 0) { this.showEnd(false); return; }
        } else {
          this.stats.guards++;
          if (g === 'perfect') this.stats.perfectGuards++;
          this.lastGuardAt = now;
          this.hitStopUntil = Math.max(this.hitStopUntil, realMs + guardStop(g === 'perfect'));
          if (l.kind === 'cyanParry' && g === 'perfect') {
            this.stats.parries++;
            this.audio.playParryClang();
            this.paperImpact(lx, ly, 'parry', now);
            const wrist = this.boss.threads.find((thread) => thread.hp > 0
              && thread.id === (l.side === -1 ? 'leftWrist' : 'rightWrist'));
            const target = wrist ? this.threadBottomPos(wrist) : this.corePoint();
            this.reflects.push({ fromX: lx, fromY: ly, toX: target.x, toY: target.y, born: now, duration: 310, side: l.side, size, sprite: contactSprite });
          } else {
            this.lanternAftermath.push({ sprite: contactSprite, at: now, x: lx, y: ly, size, side: l.side, blocked: true });
            this.paperImpact(lx, ly, 'body', now);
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
      const t = Math.min(1, p);
      const distance = 1 - (1 - t) ** 2;
      const x = Phaser.Math.Linear(rf.fromX, rf.toX, distance);
      const y = Phaser.Math.Linear(rf.fromY, rf.toY, distance) - Math.sin(Math.PI * t) * 55;
      const size = Phaser.Math.Linear(rf.size, 46, distance);
      rf.sprite.setPosition(x, y).setDisplaySize(size, size).setRotation(rf.side * (0.4 + t * 2.5));
      rf.sprite.clearTint();
      if (p >= 1) {
        this.reflects.splice(i, 1);
        rf.sprite.destroy();
        const out = applyParryReflect(this.boss, now, rf.side);
        this.spirit = Math.min(this.maxSpirit, this.spirit + out.spiritGain);
        this.bossRecoilAt = now;
        this.bossFlashUntil = now + 130;
        this.coreHitAt = now;
        this.paperImpact(rf.toX, rf.toY, out.brokenThreadId ? 'snap' : 'parry', now);
        this.feedback.number(rf.toX, rf.toY, out.damageDealt, 'core', now);
        if (out.brokenThreadId) {
          this.stats.snaps++;
          this.audio.playThreadSnap();
          this.dom.stance.textContent = out.triggeredStagger ? '彈反炸斷最後一條紫絲！花娘破防啦！' : '靈燈彈反成功！炸斷一條紫絲牽線！';
        }
        if (out.triggeredPhase2) this.enterPhase2(now);
        if (this.boss.hp <= 0) { this.showEnd(true); return; }
      }
    }
  }

  private drawLanternAftermath(now: number) {
    this.lanternAftermath = this.lanternAftermath.filter((impact) => {
      const t = (now - impact.at) / (impact.blocked ? 225 : 180);
      if (t >= 1) { impact.sprite.destroy(); return false; }
      const size = impact.size * (impact.blocked ? 1 - t * 0.56 : 1 + t * 0.65);
      impact.sprite.setPosition(impact.x + impact.side * t * (impact.blocked ? 205 : 22), impact.y + t * 25)
        .setDisplaySize(size, size).setAlpha(1 - t ** 1.7).setRotation(impact.side * (0.3 + t));
      return true;
    });
  }

  private updateStitchNets(now: number, realMs: number) {
    for (let i = this.stitchNets.length - 1; i >= 0; i--) {
      const net = this.stitchNets[i];
      const elapsed = now - net.born;
      this.drawSpiderwebs(net, elapsed);
      for (const web of net.webs) {
        if (web.hp <= 0 || web.landed || elapsed < stitchImpactAt(web.side === net.firstSide)) continue;
        web.landed = true;
        const contactX = W / 2 + web.side * 200;
        const g = guardQuality(this.inputState.warding, realMs - this.inputState.guardPressedAt);
        const dmg = 12;
        const hit = resolvePlayerHit(dmg, g, this.ward, this.playerHp, now, { perfectAsNormal: true });
        this.playerHp -= hit.taken;
        if (hit.counted) {
          this.audio.playStitchCue('impact');
          this.stats.hits++;
          this.cameras.main.shake(170, 0.009);
          this.feedback.number(contactX, H * 0.55, hit.taken, 'player', now);
          if (this.playerHp <= 0) { this.showEnd(false); return; }
        } else {
          this.stats.guards++;
          this.sfx.play('blocked');
          this.lastGuardAt = now;
          this.paperImpact(contactX, H * 0.55, 'snap', now);
          this.feedback.number(contactX, H * 0.55, hit.absorbed, 'ward', now);
        }
      }
      if (net.webs.every((web) => web.hp <= 0 || web.landed)) this.stitchNets.splice(i, 1);
    }
  }

  private stitchWebPoint(net: StitchNet, web: StitchNet['webs'][number], elapsed: number) {
    const releaseAt = stitchReleaseAt(net.firstSide === web.side);
    if (elapsed < releaseAt) return;
    const hand = this.stitchHand(web.side);
    const time = Math.min(1, (elapsed - releaseAt) / stitchTiming.throwMs);
    const throwProgress = 1 - (1 - time) ** 3;
    return {
      x: Phaser.Math.Linear(hand.x, web.x, throwProgress),
      y: Phaser.Math.Linear(hand.y, web.y, throwProgress) - Math.sin(Math.PI * time) * 24,
    };
  }

  private drawSpiderwebs(net: StitchNet, elapsed: number) {
    const fx = this.fxFront;
    for (const web of net.webs) {
      if (web.hp <= 0 || web.landed) continue;
      const hand = this.stitchHand(web.side);
      const first = web.side === net.firstSide;
      const releaseAt = stitchReleaseAt(first);
      const point = this.stitchWebPoint(net, web, elapsed);
      if (!point) {
        const start = first ? 0 : stitchTiming.secondHandDelayMs;
        const draw = Phaser.Math.Clamp((elapsed - start) / (releaseAt - start), 0, 1);
        if (draw > 0) {
          fx.lineStyle(3, 0xbc3c46, 0.95).lineBetween(hand.x, hand.y,
            Phaser.Math.Linear(hand.x, web.x, draw * 0.55), Phaser.Math.Linear(hand.y, web.y, draw * 0.55));
          fx.fillStyle(0xfde68a, draw).fillCircle(hand.x, hand.y, 7);
        }
        continue;
      }
      const { x: cx, y: cy } = point;
      const progress = Math.min(1, (elapsed - releaseAt) / (stitchImpactAt(first) - releaseAt));
      const open = Math.min(1, (elapsed - releaseAt) / stitchTiming.throwMs);
      const radius = 34 + 49 * open + 44 * progress ** 2 + 69 * progress ** 6;

      // 牽引主絲線（由花娘手腕連到蜘蛛網中心）
      fx.lineStyle(3.2, 0x992b40, 0.92).lineBetween(hand.x, hand.y, cx, cy);

      // 顯示精緻「紫黑金蜘蛛網」去背貼圖，隨張網進度放大與微旋
      if (!web.released) {
        web.released = true;
        this.audio.playStitchCue('release');
      }
      this.drawOpenWeb(cx, cy, radius, web.side * (0.42 * (1 - open) + 0.12), open, progress);

      // 中央可射破的金色絲結核心提示圈
      const hpRatio = web.hp / spiderwebTuning.coreMaxHp;
      fx.fillStyle(0x211019, 0.82).fillCircle(cx, cy, 15);
      fx.lineStyle(2.3, 0xf3c36e, 0.5 + hpRatio * 0.47).strokeCircle(cx, cy, 18);
      for (const side of [-1, 1]) {
        fx.lineBetween(cx - 10, cy + side * 6, cx, cy - side * 10);
        fx.lineBetween(cx, cy - side * 10, cx + 10, cy + side * 6);
      }
      if (hpRatio < 1) {
        fx.lineStyle(2, 0xffffff, 0.9).lineBetween(cx - 10, cy - 13, cx + 8, cy + 12);
      }
    }
  }

  private drawOpenWeb(x: number, y: number, radius: number, rotation: number, open: number, approach: number) {
    const fx = this.fxFront;
    const count = 9;
    const spokes = Array.from({ length: count }, (_, index) => {
      const angle = rotation + index * Math.PI * 2 / count;
      const length = radius * (0.86 + (index * 7 % 9) * 0.022);
      return { x: Math.cos(angle) * length, y: Math.sin(angle) * length * (0.65 + open * 0.24) };
    });
    const trace = (dark: boolean) => {
      fx.lineStyle(dark ? 5 : 2.3, dark ? 0x230c15 : 0xee6a68, dark ? 0.79 : 0.75 + approach * 0.2);
      fx.beginPath();
      for (const spoke of spokes) {
        fx.moveTo(x, y);
        fx.lineTo(x + spoke.x, y + spoke.y);
      }
      fx.strokePath();
      fx.lineStyle(dark ? 3.8 : 1.8, dark ? 0x230c15 : 0xdd555a, dark ? 0.8 : 0.72 + approach * 0.2);
      fx.beginPath();
      for (const fraction of [0.28, 0.45, 0.63, 0.81, 0.98]) {
        const first = spokes[0];
        fx.moveTo(x + first.x * fraction, y + first.y * fraction);
        for (const [index, a] of spokes.entries()) {
          const b = spokes[(index + 1) % count];
          for (let step = 1; step <= 5; step++) {
            const t = step / 5;
            const sag = fraction * (1 - Math.sin(t * Math.PI) * (0.14 - approach * 0.055));
            fx.lineTo(x + Phaser.Math.Linear(a.x, b.x, t) * sag, y + Phaser.Math.Linear(a.y, b.y, t) * sag);
          }
        }
      }
      fx.strokePath();
    };
    trace(true);
    trace(false);
  }

  private cancelSweep(now: number) {
    const sweep = this.sweep;
    if (!sweep) return;
    this.sweepExit = { ...sweep, brokenAt: now - sweep.born };
    this.stats.sweeps++;
    this.sweep = undefined;
    this.castAnimUntil = now;
    this.nextAttackAt = Math.max(this.boss.staggerUntil, now + puppetSweepTiming.breakMs);
    this.boss.staggerUntil = this.nextAttackAt;
    this.sfx.play('interrupt');
    this.showReactionText('プツッ', sweep.side, now);
    this.showAttackCue('肩線已斷 · 紙心露出', now, puppetSweepTiming.breakMs);
  }

  private sweepCounter() {
    const thread = this.boss.threads.find((item) => item.id === this.sweep?.thread);
    if (!thread || thread.hp <= 0) return;
    const hand = this.threadBottomPos(thread);
    return {
      thread,
      point: {
        x: Phaser.Math.Linear(thread.topX, hand.x, 0.76),
        y: Phaser.Math.Linear(thread.topY, hand.y, 0.76),
      },
      radius: this.dom.play.classList.contains('screen-controls') ? 31 : 24,
    };
  }

  private updateSweep(now: number, realMs: number) {
    const sweep = this.sweep;
    if (!sweep) return;
    const thread = this.boss.threads.find((item) => item.id === sweep.thread);
    const elapsed = now - sweep.born;
    if ((!thread || thread.hp <= 0) && elapsed < puppetSweepTiming.impactMs) {
      this.cancelSweep(now);
      return;
    }
    const counter = this.sweepCounter();
    if (counter && elapsed < puppetSweepTiming.impactMs) {
      const life = 1 - elapsed / puppetSweepTiming.impactMs;
      const beforeFlight = Math.max(0, puppetSweepTiming.formMs - elapsed);
      const flightLeft = puppetSweepTiming.impactMs - Math.max(elapsed, puppetSweepTiming.formMs);
      const seconds = (beforeFlight + flightLeft / puppetSweepTiming.flightSlowFactor) / 1000;
      const marks = 3;
      const broken = Math.floor((1 - counter.thread.hp / counter.thread.maxHp) * marks);
      drawWeakPoint(this.sightGfx, counter.point, life, broken, marks, counter.radius, false);
      this.showAttackCue(`射斷金肩線或格擋 · ${seconds.toFixed(1)} 秒`, now, 100);
    }
    if (elapsed >= puppetSweepTiming.formMs) {
      if (!sweep.from) {
        const wrist = this.boss.threads[sweep.side === -1 ? 2 : 3];
        sweep.from = this.threadBottomPos(wrist);
        this.audio.playSweepCue('slash');
      }
      this.drawSweepBlade(sweep.from, sweep.side, elapsed);
    }
    if (elapsed < puppetSweepTiming.impactMs) return;
    this.sweepExit = sweep;
    this.sweep = undefined;
    this.nextAttackAt = now + puppetSweepTiming.recoveryMs;
    const guard = guardQuality(this.inputState.warding, realMs - this.inputState.guardPressedAt);
    const hit = resolvePlayerHit(20, guard, this.ward, this.playerHp, now);
    this.playerHp -= hit.taken;
    if (hit.counted) {
      this.stats.hits++;
      this.audio.playStitchCue('impact');
      this.feedback.number(W / 2, H * 0.6, hit.taken, 'player', now);
      this.cameras.main.shake(145, 0.009);
      if (this.playerHp <= 0) this.showEnd(false);
    } else {
      this.stats.guards++;
      if (guard === 'perfect') this.stats.perfectGuards++;
      this.sfx.play('blocked');
      this.lastGuardAt = now;
    }
  }

  private drawSweepBlade(from: { x: number; y: number }, side: -1 | 1, elapsed: number) {
    const fly = Math.min(1, (elapsed - puppetSweepTiming.formMs) / (puppetSweepTiming.impactMs - puppetSweepTiming.formMs));
    const near = fly ** 3.5;
    if (near > 0.12) drawRedVignette(this.fxBack, near * 0.66, W, H);
    const point = (t: number) => ({
      x: Phaser.Math.Linear(from.x, W / 2 - side * 108, t ** 2.5) + side * Math.sin(Math.PI * t) * 185,
      y: Phaser.Math.Linear(from.y, H * 0.65, t ** 2.35) - Math.sin(Math.PI * t) * 75,
    });
    const trailStart = Math.max(0, fly - 0.29);
    const depth = 1 / (1 - 0.86 * fly ** 2.2);
    for (let i = 0; i < 14; i++) {
      const ratio = (i + 1) / 14;
      const a = point(Phaser.Math.Linear(trailStart, fly, i / 14));
      const b = point(Phaser.Math.Linear(trailStart, fly, ratio));
      const width = (2 + depth * 2.8) * ratio;
      this.fxFront.lineStyle(width * 2.4, 0x461325, ratio * 0.56).lineBetween(a.x, a.y, b.x, b.y);
      this.fxFront.lineStyle(width, 0xd94a5b, ratio * 0.9).lineBetween(a.x, a.y, b.x, b.y);
      this.fxFront.lineStyle(Math.max(1, width * 0.16), 0xffce9d, ratio * 0.82).lineBetween(a.x, a.y, b.x, b.y);
    }
    if (near < 0.07) return;
    const head = point(fly);
    const lead = point(Math.max(0, fly - 0.06));
    const angle = Math.atan2(head.y - lead.y, head.x - lead.x);
    const length = 22 + 170 * near;
    const nx = -Math.sin(angle);
    const ny = Math.cos(angle);
    for (let strand = -2; strand <= 2; strand++) {
      const offset = strand * (4 + near * 12);
      const x = head.x + nx * offset;
      const y = head.y + ny * offset;
      const reach = length * (1 - Math.abs(strand) * 0.17);
      this.fxFront.lineStyle(strand === 0 ? 3.6 : 1.6, strand === 0 ? 0xffd2ad : 0xdc5569, near * 0.92)
        .lineBetween(x, y, x - Math.cos(angle) * reach, y - Math.sin(angle) * reach);
    }
  }

  private drawSilkBind(now: number) {
    const leading = this.silkLeadUntil > now;
    if (!leading && !this.silkCocoons.length) return;
    const growth = leading
      ? Phaser.Math.SmoothStep(now - this.castAnimStart, 130, silkBindTiming.windupMs)
      : 1;
    const remaining = Phaser.Math.Clamp((this.silkBindEndReal - this.battleElapsed) / silkBindTiming.counterRealMs, 0, 1);
    const nodes = leading ? silkBindLayout.map((point) => ({ ...point, hp: 2 })) : this.silkCocoons;

    for (const [index, node] of nodes.entries()) {
      if (node.hp <= 0) continue;
      const hand = this.silkHand(index === 0 ? -1 : 1);
      const x = Phaser.Math.Linear(hand.x, node.x, growth);
      const y = Phaser.Math.Linear(hand.y, node.y, growth);
      this.fxFront.lineStyle(2, 0x9f659e, growth * 0.65).lineBetween(hand.x, hand.y, x, y);
      if (leading) continue;

      this.fxFront.fillStyle(0x35152e, 0.92).fillEllipse(x, y, 55, 70);
      this.fxFront.lineStyle(2, 0xe6ad81, 0.95).strokeEllipse(x, y, 55, 70);
      for (const offset of [-16, -5, 7, 17]) {
        this.fxFront.lineStyle(2, 0xbf7cae, 0.8).lineBetween(x - 21, y + offset, x + 21, y + offset - 8);
      }
      this.fxFront.fillStyle(0xffd995, 1).fillCircle(x, y + 3, 5);
      if (node.hp === 2) this.fxFront.fillCircle(x, y - 11, 4);

      this.fxFront.fillStyle(0x1f1024, 0.95).fillRoundedRect(x - 25, y + 42, 50, 5, 2);
      this.fxFront.fillStyle(remaining < 0.28 ? 0xfb7066 : 0xf1bb7b, 1)
        .fillRect(x - 24, y + 43, 48 * remaining, 3);
    }
  }

  private finishSilkBind(now: number) {
    this.silkRelease = { at: now, strain: this.silkStrain() };
    const remaining = this.silkCocoons.filter((c) => c.hp > 0);
    this.silkCocoons = [];
    this.silkBindEndReal = 0;
    this.audio.duckScore(1);
    this.nextAttackAt = now + puppetAttackTiming.recoveryMs[2];
    if (remaining.length === 0) {
      this.audio.playSilkCue('unravel');
      this.stats.binds++;
      this.boss.staggerUntil = now + 2400;
      this.bossRecoilAt = now;
      this.sfx.play('interrupt');
      this.showReactionText('バキッ', 1, now);
      this.showAttackCue('絲繭全破 · 攻擊紙心', now, 2400);
      this.dom.stance.textContent = '百絲縛魂全破！花娘陷入短暫硬直！';
    } else {
      this.audio.playSilkCue('lash');
      const dmg = remaining.length * silkBindTiming.missDamage;
      this.playerHp = Math.max(0, this.playerHp - dmg);
      this.stats.hits++;
      this.cameras.main.shake(180, 0.011);
      for (const node of remaining) {
        this.paperImpact(node.x, node.y, 'body', now);
      }
      this.showAttackCue(`絲繭收緊 · 剩餘 ${remaining.length} 繭`, now, 700);
      this.feedback.number(W / 2, H * 0.48, dmg, 'player', now);
      if (this.playerHp <= 0) this.showEnd(false);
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
  scene: [PuppetStageScene, SurvivorScene],
});
setupLayout(game);
