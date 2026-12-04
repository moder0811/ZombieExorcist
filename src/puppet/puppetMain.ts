// 《紙偶夜行：紙紮花娘》完整戰鬥主控台（對齊鬼新娘規格：HTML HUD 血條、底部觸控／鍵盤按鈕、Live Mesh 骨架動畫、五行五芒星大招與四種招式）。
import '../style.css';
import Phaser from 'phaser';
import { createCandleFlicker, ensureGlowTexture, lanternSpots, type CandleFlicker } from '../candleLight';
import { drawCombatSight, type AimTarget } from '../combatSight';
import { combatArt, combatSwordPose, combatThrowOrigin, combatThrowPose } from '../combatForeground';
import { drawGuardContact, guardQuality, guardStop, perfectGuardMs, type GuardContact } from '../guardContact';
import { HitFeedback } from '../hitFeedback';
import { enterFullscreenLandscape, setupLayout } from '../layout';
import { resolvePlayerHit } from '../playerHit';
import { PlayerInput } from '../playerInput';
import { createJiggle, fanService } from '../rageEasterEgg';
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
import { PuppetLiveRig } from './puppetRig';
import {
  applyParryReflect,
  applyPuppetDamage,
  puppetSweepTiming,
  applyPuppetShot,
  applySpiderwebShot,
  createPuppetBoss,
  inPuppetChest,
  intactThreadCount,
  puppetDifficultyModes,
  puppetAttackAt,
  puppetAttackTiming,
  puppetTuning,
  refreshPuppetThreads,
  silkBindLayout,
  silkBindTiming,
  spiderwebTuning,
  stitchStage,
  stitchTiming,
  stitchWristOffset,
  type PuppetBossState,
  type PuppetThread,
  type ThreadId,
} from './puppetRules';

const W = 1280;
const H = 720;
const stitchArt = {
  pull: { origin: [0.52, 0.973], wrists: [[0.28, 0.214], [0.79, 0.446]], seal: [0.56, 0.26] },
  push: { origin: [0.51, 0.972], wrists: [[0.18, 0.24], [0.83, 0.24]], seal: [0.55, 0.252] },
  collapse: { origin: [0.51, 0.976], wrists: [[0.46, 0.46], [0.63, 0.46]], seal: [0.54, 0.3] },
} as const;
type StitchArtKey = keyof typeof stitchArt;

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
}

function projectilePoint(projectile: LanternProjectile, now: number) {
  const p = (now - projectile.born) / projectile.duration;
  if (p < 0 || p >= 1) return undefined;
  const flutter = projectile.kind === 'butterfly' ? Math.sin(now * 0.012 + projectile.phaseSeed) * 34
    : projectile.side * Math.sin(Math.PI * p) * 84;
  return {
    x: projectile.fromX + (projectile.toX - projectile.fromX) * p + flutter,
    y: projectile.fromY + (projectile.toY - projectile.fromY) * p,
    hitRadius: 32 + p * 18,
  };
}

interface StitchNet {
  born: number;
  firstSide: -1 | 1;
  /** 左右兩張蜘蛛網的核心血量（歸零代表該側蜘蛛網已被玩家符咒燒毀）。 */
  webs: { side: -1 | 1; x: number; y: number; hp: number; brokenAt?: number; sprite?: Phaser.GameObjects.Image }[];
}

// 取得 DOM 元素輔助
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

class PuppetStageScene extends Phaser.Scene {
  private readonly audio = new PuppetAudio();
  private readonly sfx = new Sfx();
  private readonly inputState = new PlayerInput();

  private difficulty: DifficultyMode = 'novice';
  private stageState: 'title' | 'battle' | 'paused' | 'victory' | 'defeat' = 'title';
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
  private sweep?: { born: number; side: -1 | 1; thread: ThreadId };
  private lastClock = 0;
  private muted = false;

  // 五行五芒星大招狀態
  private ultActive = false;
  private ultEndAt = 0;
  private ultHitNodes = new Set<number>();
  private ultExplosion?: UltimateExplosionFx;

  // 胸部惹怒彩蛋與環境燭光
  private readonly jiggle = createJiggle(16, 0.16, 12);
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
  private guardContacts: GuardContact[] = [];
  private paperImpacts: PaperImpact[] = [];

  private nextAttackAt = 0;
  private attackIndex = 0;
  private stitchFirstSide: -1 | 1 = 1;
  private stitchFlinch?: { side: -1 | 1; at: number };
  private stitchPose?: StitchNet;
  private castAnimUntil = 0;
  private castAnimStart = 0;
  private castKind?: 'lantern' | 'stitch';

  // 二階「百絲縛魂」子彈時間絲繭與 30% 血終極詛咒（拖入紙紮絲獄）
  private silkCocoons: { x: number; y: number; hp: number }[] = [];
  private silkBindEndReal = 0;
  private silkLeadUntil = 0;

  private pointerX = W / 2;
  private pointerY = H * 0.42;
  private coreHitAt = -1000;
  private bossRecoilAt = -1000;
  private bossFlashUntil = 0;
  private bossCenterX = combatArt.boss.centerX;
  private bossCenterY = combatArt.boss.feetY - combatArt.boss.height / 2;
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
    this.load.image('maiden-p1', 'assets/puppet/paper-maiden-qipao-p1.webp');
    this.load.image('maiden-p2', 'assets/puppet/paper-maiden-p2-full.webp');
    for (const phase of [1, 2]) {
      for (const kind of ['lantern', 'stitch']) {
        this.load.image('maiden-p' + phase + '-' + kind, 'assets/puppet/paper-maiden-p' + phase + '-' + kind + '-v3.webp');
      }
    }
    this.load.image('puppet-lantern-cyan', 'assets/puppet/lantern-cyan-parry.webp');
    this.load.image('puppet-lantern-violet', 'assets/puppet/lantern-violet.webp');
    this.load.image('puppet-butterfly', 'assets/puppet/gold-paper-butterfly.webp');
    this.load.image('puppet-spiderweb', 'assets/puppet/spiderweb-purple-gold.webp');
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
    this.rig = new PuppetLiveRig(this, 'maiden-p1', W / 2, 395, 0.72);
    this.attackPose = this.add.image(0, 0, 'maiden-p1').setDepth(1.6).setVisible(false);
    this.stitchOverlay = this.add.image(0, 0, 'maiden-p1').setDepth(1.61).setVisible(false);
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
    this.guardContacts = [];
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
    this.turnUntil = 0;
    this.sweep = undefined;
    const oldNext = document.getElementById('next-chapter');
    if (oldNext) oldNext.hidden = true;
    this.attackCueUntil = 0;
    this.swordRise = this.throwRise = 0;
    this.lastThrowAt = this.lastShotAt = -1000;
    this.bossRecoilAt = this.coreHitAt = this.bossFlashUntil = -1000;
    this.rig.setTexture('maiden-p1');
    this.rig.setTint(undefined);

    const now = 0;
    this.battleElapsed = 0;
    this.lastClock = now;
    this.attackIndex = 0;
    this.nextAttackAt = now + puppetAttackTiming.firstMs;
    this.audio.startBgm(() => this.boss.phase, true);
    this.audio.speak('你看那四條線……它們才是紙紮坊的主人。');

    this.setFightVisible(true);
    this.dom.panel.classList.remove('puppet-title', 'win-panel', 'puppet-victory');
    this.dom.bossBar.max = this.boss.maxHp;
    this.dom.hpBar.max = this.maxPlayerHp;
    this.setTalisman('basic');
    this.dom.stance.textContent = '射斷紫絲 · 青燈亮圈時精準格擋可彈反';
    this.syncHud();
  }

  private showEnd(win: boolean) {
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
    this.stitchNets.forEach((net) => net.webs.forEach((w) => w.sprite?.destroy()));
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

    const canUlt = this.spirit >= ULTIMATE_REGISTRY.five_elements_star.spiritCost && !this.ultActive
      && this.lastClock >= this.turnUntil && this.silkLeadUntil === 0 && this.silkCocoons.length === 0;
    this.dom.touchUlt.disabled = !canUlt;
    this.dom.touchUlt.classList.toggle('ready', canUlt);
    this.dom.touchUlt.style.setProperty('--charge', String(Math.min(1, this.spirit / ULTIMATE_REGISTRY.five_elements_star.spiritCost)));
  }

  /** 發動「五行五芒星大陣」（[E] 鍵或螢幕按鈕）：消耗 80 咒力，進入慢動作一筆劃結印！ */
  private tryStartUltimate() {
    if (this.lastClock < this.turnUntil || this.silkLeadUntil > 0 || this.silkCocoons.length > 0) return;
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
    const blend = this.poseBlend();
    const isWrist = t.id === 'leftWrist' || t.id === 'rightWrist';
    if (!isWrist || !this.castKind) return this.posePoint(t.anchorDx, t.anchorDy);
    const left = t.id === 'leftWrist';
    if (this.stitchPose) return this.stitchHand(left ? -1 : 1);
    const end = this.castKind === 'lantern'
      ? (left ? { x: -144, y: -67 } : { x: 98, y: -15 })
      : (left ? { x: -120, y: 27 } : { x: 121, y: 26 });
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
      if (stitchStage(this.lastClock - net.born) !== 'counter') continue;
      for (const web of net.webs) {
        if (web.hp > 0 && Math.hypot(x - web.x, y - web.y) <= 58) {
          return { target: 'ribbon' };
        }
      }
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
    const rest = phaseTwo ? { x: 26, y: -77 } : { x: 1, y: -35 };
    const cast = this.castKind === 'lantern'
      ? (phaseTwo ? { x: 34, y: -69 } : { x: -24, y: -43 })
      : (phaseTwo ? { x: 18, y: -77 } : { x: -2, y: -27 });
    const blend = this.poseBlend();
    const base = this.posePoint(Phaser.Math.Linear(rest.x, cast.x, blend), Phaser.Math.Linear(rest.y, cast.y, blend));
    return this.stitchArtAnchor(base);
  }

  private isCoreOpen() {
    return this.lastClock >= this.turnUntil && this.lastClock < this.boss.staggerUntil;
  }

  private posePoint(dx: number, dy: number) {
    const angle = this.bossDrawTilt;
    const phaseWidth = this.boss.phase === 1 ? 573 : 515;
    dx *= combatArt.boss.width / (phaseWidth * 0.72);
    dy *= combatArt.boss.height / (768 * 0.72);
    return {
      x: this.bossCenterX + dx * Math.cos(angle) - dy * Math.sin(angle),
      y: this.bossCenterY + dx * Math.sin(angle) + dy * Math.cos(angle),
    };
  }

  private castProgress() {
    if (this.stitchPose) return 0;
    if (this.lastClock >= this.castAnimUntil) return 0;
    return Math.sin(((this.lastClock - this.castAnimStart) / Math.max(1, this.castAnimUntil - this.castAnimStart)) * Math.PI);
  }

  private poseBlend() {
    return this.castKind ? Math.min(1, this.castProgress() * 1.8) : 0;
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
      { key: 'push', alpha: push * (1 - blend((age - stitchTiming.impactMs) / stitchTiming.recoveryPoseMs)) },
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
      const dx = (uv[0] - origin[0]) * (flip ? -1 : 1) * combatArt.boss.height * 2 / 3;
      const dy = (uv[1] - origin[1]) * combatArt.boss.height;
      const tilt = this.stitchArtTilt(key);
      result = {
        x: Phaser.Math.Linear(result.x, this.bossCenterX + dx * Math.cos(tilt) - dy * Math.sin(tilt), alpha),
        y: Phaser.Math.Linear(result.y, combatArt.boss.feetY + dx * Math.sin(tilt) + dy * Math.cos(tilt), alpha),
      };
    }
    return result;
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
    const scale = this.ultActive ? ULTIMATE_REGISTRY.five_elements_star.bulletTimeScale
      : inSilkBind ? silkBindTiming.slowFactor : 1;
    const dt = inHitStop ? 0 : Math.min(50, delta) * scale;
    const now = this.lastClock += dt;
    this.attackCue.setVisible(now < this.attackCueUntil);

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
      this.audio.duckScore(0.3);
    }
    if (this.stageState !== 'battle') return;

    this.inputState.sync(true, now, realMs);
    stepWard(this.ward, now, dt);

    if (refreshPuppetThreads(this.boss, now)) {
      this.dom.stance.textContent = '花娘重新結回紫絲牽線！瞄準紫絲或彈反靈燈！';
    }

    // 胸腹是硬紙殼。命中只移動及旋轉整個紙偶，牽線與魂印跟著同一個座標走。
    const recoil = Math.max(0, 1 - (now - this.bossRecoilAt) / 210) ** 2;
    const sway = combatArt.boss.sway[this.boss.phase];
    const staggered = now < this.boss.staggerUntil;
    this.bossCenterX = combatArt.boss.centerX
      + Phaser.Math.Clamp(Math.sin(now * 0.00175) * sway + recoil * 14, -sway, sway);
    this.bossCenterY = combatArt.boss.feetY - combatArt.boss.height / 2
      + Math.sin(now * 0.002) * 7 - recoil * 8 + (staggered ? 10 : 0);
    const flinch = this.stitchFlinch;
    const wristDrop = flinch ? flinch.side * Math.max(0, 1 - (now - flinch.at) / 240) * 0.11 : 0;
    this.bossDrawTilt = this.boss.tiltRad + recoil * 0.075 + wristDrop;

    const castProgress = this.castProgress();
    const tint = now < this.bossFlashUntil ? 0xdbcaff : undefined;
    const jiggleOffset = fanService ? this.jiggle.step(dt) : { x: 0, y: 0 };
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
      wrists: this.stitchPose ? [this.stitchWrist(-1), this.stitchWrist(1)] : undefined,
    });
    this.drawAttackPose(castProgress, tint);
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

    if (!inHitStop && !this.ultActive && now >= this.boss.staggerUntil && !this.sweep && this.silkLeadUntil === 0 && this.silkCocoons.length === 0 && this.stitchNets.length === 0 && now >= this.nextAttackAt && this.reflects.length === 0) {
      this.startAttack(now);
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
        const ratio = t.hp / t.maxHp;
        this.fxBack.lineStyle(5, 0x160d27, 0.85).lineBetween(t.topX, t.topY, b.x, b.y);
        this.fxBack.lineStyle(2.5, ratio > 0.5 ? 0xa778e1 : 0xe2c8ff, 0.96).lineBetween(t.topX, t.topY, b.x, b.y);
        this.fxFront.fillStyle(0xd4b0ff, 0.95).fillCircle(b.x, b.y, 5);
      }
    } else {
      this.drawAwakenedAura(now, castProgress);
      if (now < this.turnUntil) this.drawAwakeningThreads(now);
    }

    // 繪製胸口魂印
    if (this.isCoreOpen()) {
      drawSoulSeal(this.fxFront, this.corePoint(), now, this.boss.staggerUntil, puppetTuning.staggerMs, this.coreHitAt);
    }

    // 繪製五行大招五芒星節點與「百絲縛魂」紫金絲繭
    if (this.ultActive) this.drawUltimateNodes(now);
    if (this.silkLeadUntil > now) {
      const build = 1 - (this.silkLeadUntil - now) / silkBindTiming.windupMs;
      for (const [index, node] of silkBindLayout.entries()) {
        const hand = this.stitchHand(index === 0 ? -1 : 1);
        this.fxFront.lineStyle(2 + build * 3, 0xdbaaff, build * 0.88).lineBetween(hand.x, hand.y,
          Phaser.Math.Linear(hand.x, node.x, build), Phaser.Math.Linear(hand.y, node.y, build));
      }
    }
    if (this.silkCocoons.length > 0) {
      const leftSec = Math.max(0, (this.silkBindEndReal - this.battleElapsed) / 1000);
      for (const c of this.silkCocoons) {
        if (c.hp <= 0) continue;
        const pulse = 32 + Math.sin(realMs * 0.014) * 4;
        this.fxFront.fillStyle(0x4c1d95, 0.72).fillCircle(c.x, c.y, pulse);
        this.fxFront.lineStyle(3, 0xfacc15, 0.95).strokeCircle(c.x, c.y, pulse + 5);
        this.fxFront.lineStyle(2, 0xc084fc, 0.8).lineBetween(this.bossCenterX, this.bossCenterY - 40, c.x, c.y);
      }
      this.showAttackCue(`百絲縛魂 · 剩餘 ${leftSec.toFixed(1)} 秒，點破紫金絲繭！`, now, 120);
    }

    drawFlyingTalismans(this.fxFront, this.talismans, now);
    drawElementalBursts(this.fxFront, this.bursts, now);
    if (this.ultExplosion) {
      drawUltimateExplosion(this.fxFront, this.ultExplosion, now);
      if (now - this.ultExplosion.born > this.ultExplosion.duration) this.ultExplosion = undefined;
    }
    this.drawPaperImpacts(now);
    for (const c of this.guardContacts) drawGuardContact(this.fxFront, c, now);
    this.guardContacts = this.guardContacts.filter((c) => now - c.at < 980);
    this.feedback.draw(now);

    // 橫劍格擋視覺提示弧（按住右鍵時在畫面下方亮出青金劍氣護弧）
    if (this.inputState.warding) {
      this.fxFront.lineStyle(5, 0x7af5d8, 0.75).beginPath().arc(W / 2, H + 40, 220, Math.PI * 1.18, Math.PI * 1.82).strokePath();
    }

    const aim = this.resolveAim(this.pointerX, this.pointerY);
    const origin = this.drawPlayerForeground(now);
    drawCombatSight(this.sightGfx, origin, { x: this.pointerX, y: this.pointerY }, aim.target, true, now - this.coreHitAt < 120, TALISMAN_SPECS[this.selectedTalisman].color);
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

  private drawAttackPose(progress: number, tint?: number) {
    this.stitchOverlay.setVisible(false);
    this.stitchPushRig?.setAlpha(0);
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
          .setPosition(this.bossCenterX, combatArt.boss.feetY)
          .setDisplaySize(combatArt.boss.height * 2 / 3, combatArt.boss.height)
          .setRotation(this.stitchArtTilt(layer.key)).setFlipX(!!layer.flip).setAlpha(layer.alpha);
        if (tint !== undefined) sprite.setTint(tint);
        else sprite.clearTint();
      }
      const pose = this.stitchPose;
      const push = stitchFrame.find((layer) => layer.key === 'push');
      const broken = pose?.webs.find((web) => web.brokenAt !== undefined);
      if (this.stitchPushRig && pose && push && broken?.brokenAt !== undefined && push.alpha > 0) {
        const { height, feetY } = combatArt.boss;
        const width = height * 2 / 3;
        const [u, v] = stitchArt.push.origin;
        const wrist = stitchArt.push.wrists[broken.side === -1 ? 0 : 1];
        const elapsed = this.lastClock - pose.born - broken.brokenAt;
        const drop = Phaser.Math.SmoothStep(Phaser.Math.Clamp(elapsed / 240, 0, 1), 0, 1);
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
          wrists: [{ x: (wrist[0] - 0.5) * width, y: (wrist[1] - 0.5) * height, dx: -broken.side * 23 * drop, dy: 59 * drop }],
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
      .setDisplaySize(combatArt.boss.width, combatArt.boss.height).setRotation(this.bossDrawTilt)
      .setOrigin(0.5).setFlipX(false).setAlpha(alpha);
    if (tint !== undefined && this.game.renderer.type === Phaser.WEBGL) this.attackPose.setTint(tint);
    else this.attackPose.clearTint();
    this.rig.setAlpha(1 - alpha ** 2);
  }

  private drawPlayerForeground(now: number) {
    const guard = this.guardContacts[this.guardContacts.length - 1];
    const sword = combatSwordPose(now, this.inputState.warding, this.inputState.guardStart, this.swordRise, guard?.at ?? -1000);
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
      const color = kind === 'snap' ? 0xdfaff8 : kind === 'body' ? 0xe6d6b9 : 0x9affde;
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
      if (kind !== 'body') {
        this.fxFront.lineStyle(2 + 3 * fade, color, fade * 0.8)
          .strokeEllipse(x, y, 22 + age * spread * 2, 18 + age * spread * (kind === 'snap' ? 0.6 : 1.25));
      }
      return true;
    });
  }

  private resolveShotImpact(x: number, y: number, element: TalismanElement, now: number) {
    if (now < this.turnUntil) return;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const l = this.projectiles[i];
      if (l.kind === 'cyanParry') continue;
      const point = projectilePoint(l, now);
      if (point && Math.hypot(x - point.x, y - point.y) <= point.hitRadius) {
        const { x: lx, y: ly } = point;
        l.sprite?.destroy();
        this.projectiles.splice(i, 1);
        this.bursts.push({ x: lx, y: ly, born: now, duration: 360, element });
        this.sfx.play('lanternBreak');
        const heal = l.kind === 'butterfly' ? healTuning.butterfly : 5;
        this.playerHp = healPlayer(this.playerHp, heal, this.maxPlayerHp);
        this.spirit = Math.min(this.maxSpirit, this.spirit + 6);
        this.feedback.number(lx, ly, heal, 'heal', now);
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
      if (stitchStage(now - net.born) !== 'counter') continue;
      for (const web of net.webs) {
        if (web.hp <= 0 || Math.hypot(x - web.x, y - web.y) > 58) continue;
        const res = applySpiderwebShot(web.hp, element);
        web.hp = res.nextHp;
        this.bursts.push({ x: web.x, y: web.y, born: now, duration: 320, element });
        this.feedback.number(web.x, web.y, res.damage, 'boss', now);
        if (res.broken) {
          web.brokenAt = now - net.born;
          web.sprite?.destroy();
          web.sprite = undefined;
          this.stitchFlinch = { side: web.side, at: now };
          this.paperImpact(web.x, web.y, 'snap', now);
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
    if (fanService) {
      const u = 0.5 + (x - this.bossCenterX) / combatArt.boss.width;
      const v = 0.5 + (y - this.bossCenterY) / combatArt.boss.height;
      if (inPuppetChest(u, v, this.boss.phase)) this.jiggle.impulse((x < this.bossCenterX ? 1 : -1) * 42, -55);
    }

    const zone = aim.target === 'ribbon' ? 'thread' : aim.target === 'core' ? 'core' : 'body';
    const outcome = applyPuppetShot(this.boss, zone, element, now, aim.threadId);
    this.spirit = Math.min(this.maxSpirit, this.spirit + outcome.spiritGain);
    this.bursts.push({ x, y, born: now, duration: 340, element });
    if (outcome.brokenThreadId || outcome.damageDealt > 0) this.bossRecoilAt = now;

    if (outcome.brokenThreadIds?.length) {
      this.stats.snaps += outcome.brokenThreadIds.length;
      if (this.sweep && outcome.brokenThreadIds.includes(this.sweep.thread)) this.cancelSweep(now);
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
    if (this.boss.hp <= 0) this.showEnd(true);
  }

  private enterPhase2(now: number) {
    this.stitchPose = undefined;
    this.sweep = undefined;
    this.reflects = [];
    this.silkLeadUntil = 0;
    this.clearProjectiles();
    this.stitchNets = [];
    this.attackIndex = 0;
    this.turnUntil = now + puppetAttackTiming.phaseTurnMs;
    this.nextAttackAt = this.turnUntil;
    this.attackCueUntil = 0;
    this.rig.setTexture('maiden-p2');
    this.audio.playStitchCue('collapse');
    this.cameras.main.flash(320, 97, 50, 152);
    this.cameras.main.shake(260, 0.012);
    this.hitStopUntil = performance.now() + 210;
    this.castKind = undefined;
    this.castAnimStart = now;
    this.castAnimUntil = now + 850;
    this.dom.stance.textContent = '【二階覺醒】她開始操縱場上的絲線 · 破網露出紙心';
    this.showAttackCue('線斷了……誰才是做紙偶的人？', now, puppetAttackTiming.phaseTurnMs);
    this.audio.speak('線斷了，才好教你看看，誰才是做紙偶的人。');
  }

  private startAttack(now: number) {
    this.stitchPose = undefined;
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
      this.audio.playStitchCue('pull');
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
      this.audio.playStitchCue('pull');
      this.showAttackCue('勒肩掃線 · 射斷發亮肩線或格擋', now, puppetSweepTiming.impactMs);
      return;
    }

    if (attack === 'stitch') {
      this.castKind = 'stitch';
      this.castAnimStart = now;
      this.castAnimUntil = now + stitchTiming.impactMs + stitchTiming.recoveryPoseMs;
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
      this.showAttackCue('合絲網 · 射破金核或橫劍格擋', now, stitchTiming.impactMs);
      return;
    }
    if (attack === 'butterfly') {
      const butterfly = this.spawnProjectile('butterfly', now, side);
      this.nextAttackAt = butterfly.born + butterfly.duration + recovery;
      this.showAttackCue('金紙蝶 · 擲符擊破可回血', now, 900);
      return;
    }

    this.castKind = 'lantern';
    this.castAnimStart = now;
    this.castAnimUntil = now + timing.lanternCastMs;
    const release = now + timing.lanternWindupMs;
    const kind = attack === 'cyan' ? 'cyanParry' : 'red';
    const projectile = this.spawnProjectile(kind, release, side);
    this.nextAttackAt = projectile.born + projectile.duration + recovery;
    this.showAttackCue(kind === 'cyanParry' ? '青金靈燈 · 準時格擋可彈反' : '紫燈逼近 · 擲符擊落', now, 1400);
  }

  private showAttackCue(text: string, now: number, duration: number) {
    this.attackCueUntil = now + duration;
    this.attackCue.setText(text).setVisible(true);
  }

  private drawAwakenedAura(now: number, cast: number) {
    for (let i = 0; i < 14; i++) {
      const lift = (now * 0.0006 + i / 14) % 1;
      const side = i % 2 === 0 ? -1 : 1;
      const bend = Math.sin(now * 0.003 + i * 2);
      const x = this.bossCenterX + side * (126 + 72 * lift + 28 * cast) + bend * 42;
      const y = this.bossCenterY + 250 - 510 * lift;
      const strength = Math.sin(Math.PI * lift) * (0.48 + 0.35 * cast);
      this.fxBack.fillStyle(0x361950, strength * 0.26).fillEllipse(x, y, 66, 116);
      this.fxBack.fillStyle(i % 3 === 0 ? 0xc39ded : 0x7650a6, strength)
        .fillTriangle(x - 6, y + 9, x + 9, y + 1, x + bend * 9, y - 15);
    }
  }

  private drawAwakeningThreads(now: number) {
    const t = (now - this.boss.awakenedAt) / puppetAttackTiming.phaseTurnMs;
    const alpha = (1 - t) ** 2;
    for (const thread of this.boss.threads) {
      const wrist = this.posePoint(thread.anchorDx, thread.anchorDy);
      const side = thread.topX < W / 2 ? -1 : 1;
      this.fxFront.lineStyle(3, 0xe2c2ff, alpha)
        .lineBetween(thread.topX, thread.topY, wrist.x + side * 100 * t, wrist.y - 170 * t - 35);
      this.fxFront.lineBetween(wrist.x, wrist.y, wrist.x + side * (15 + 88 * t), wrist.y + 30 + 95 * t);
    }
  }

  private spawnProjectile(kind: LanternProjectile['kind'], now: number, side: -1 | 1) {
    const origin = kind === 'butterfly' ? this.posePoint(side * 75, -35)
      : this.boss.phase === 1 ? this.threadBottomPos(this.boss.threads[side === -1 ? 2 : 3])
        : this.posePoint(side * 82, side === -1 ? 102 : 60);
    // 拉開上・中・下三路空間，不再全部壓在 H - 70 底邊（對齊 S02_02 空間鐵律）
    const targetY = kind === 'butterfly'
      ? H * 0.30 + side * 35
      : kind === 'cyanParry'
        ? H * 0.48
        : H * (0.34 + (this.attackIndex % 2) * 0.16);
    const projectile: LanternProjectile = {
      kind,
      fromX: origin.x,
      fromY: origin.y,
      toX: kind === 'butterfly' ? W / 2 - side * 360 : W / 2 + side * 210,
      toY: targetY,
      born: now,
      duration: kind === 'cyanParry' ? puppetAttackTiming.cyanFlightMs
        : kind === 'butterfly' ? 2300 : puppetAttackTiming.violetFlightMs,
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
      if (p < 0) continue;
      const point = projectilePoint(l, now);
      const lx = point?.x ?? l.toX;
      const ly = point?.y ?? l.toY;
      const r = (l.kind === 'butterfly' ? 12 : 16) + Math.min(1, p) * 24;

      if (l.kind === 'butterfly') {
        // 使用去背精緻金紙蝶貼圖並帶微拍翅寬度縮放（取代舊版黃色三角形）
        l.sprite ??= this.add.image(lx, ly, 'puppet-butterfly').setDepth(2.7);
        const wingScale = 0.55 + Math.abs(Math.cos(now * 0.015 + l.phaseSeed)) * 0.45;
        const size = r * 2.5;
        l.sprite.setPosition(lx, ly).setDisplaySize(size * wingScale, size).setRotation(Math.sin(now * 0.01 + l.phaseSeed) * 0.18);
      } else {
        const parry = l.kind === 'cyanParry';
        const color = parry ? 0x82f5da : 0xbf8af6;
        l.sprite ??= this.add.image(lx, ly, parry ? 'puppet-lantern-cyan' : 'puppet-lantern-violet').setDepth(2.7);
        const height = r * 2.65;
        l.sprite.setPosition(lx, ly).setDisplaySize(height, height).setRotation(Math.sin(now / 140 + l.phaseSeed) * 0.13);
        for (let i = 1; i <= 6; i++) {
          const trail = projectilePoint(l, now - i * 47);
          if (trail) this.fxFront.fillStyle(color, (7 - i) * 0.045).fillCircle(trail.x, trail.y, r * (0.95 - i * 0.08));
        }
        this.fxFront.fillStyle(color, 0.20).fillCircle(lx, ly, r * 1.35);
        const ring = parry ? r + 10 : point?.hitRadius ?? r;
        const perfect = parry && l.born + l.duration - now <= perfectGuardMs;
        this.sightGfx.lineStyle(perfect ? 4 : 2, perfect ? 0xecfff7 : color, perfect ? 0.96 : 0.65)
          .strokeCircle(lx, ly, ring);
      }

      if (p >= 1) {
        this.projectiles.splice(i, 1);
        l.sprite?.destroy();
        if (l.kind === 'butterfly') continue;
        const g = guardQuality(this.inputState.warding, realMs - this.inputState.guardPressedAt);
        const dmg = l.kind === 'cyanParry' ? 22 : 16;
        const hit = resolvePlayerHit(dmg, g, this.ward, this.playerHp, now);
        this.playerHp -= hit.taken;
        if (hit.counted) {
          this.stats.hits++;
          this.cameras.main.shake(150, 0.008);
          this.feedback.number(lx, ly - 30, hit.taken, 'player', now);
          if (this.playerHp <= 0) { this.showEnd(false); return; }
        } else {
          this.stats.guards++;
          if (g === 'perfect') this.stats.perfectGuards++;
          this.guardContacts.push({ at: now, x: lx, y: ly - 15, source: 'lantern', perfect: g === 'perfect' });
          this.hitStopUntil = Math.max(this.hitStopUntil, realMs + guardStop(g === 'perfect'));
          if (l.kind === 'cyanParry' && g === 'perfect') {
            this.stats.parries++;
            this.audio.playParryClang();
            this.paperImpact(lx, ly, 'parry', now);
            const wrist = this.boss.threads.find((thread) => thread.hp > 0
              && thread.id === (l.side === -1 ? 'leftWrist' : 'rightWrist'));
            const target = wrist ? this.threadBottomPos(wrist) : this.corePoint();
            this.reflects.push({ fromX: lx, fromY: ly, toX: target.x, toY: target.y, born: now, duration: 280, side: l.side });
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

  private updateStitchNets(now: number, realMs: number) {
    for (let i = this.stitchNets.length - 1; i >= 0; i--) {
      const net = this.stitchNets[i];
      const elapsed = now - net.born;
      const stage = stitchStage(elapsed);
      const aliveWebs = net.webs.filter((w) => w.hp > 0);
      this.drawSpiderwebs(net, elapsed);
      if (stage === 'impact') {
        net.webs.forEach((w) => w.sprite?.destroy());
        this.stitchNets.splice(i, 1);
        const g = guardQuality(this.inputState.warding, realMs - this.inputState.guardPressedAt);
        const dmg = aliveWebs.length * 12;
        const hit = resolvePlayerHit(dmg, g, this.ward, this.playerHp, now, { perfectAsNormal: true });
        this.playerHp -= hit.taken;
        if (hit.counted) {
          this.audio.playStitchCue('impact');
          this.stats.hits++;
          this.cameras.main.shake(170, 0.009);
          this.feedback.number(W / 2, H * 0.44, hit.taken, 'player', now);
          if (this.playerHp <= 0) { this.showEnd(false); return; }
        } else {
          this.stats.guards++;
          this.sfx.play('blocked');
          this.guardContacts.push({ at: now, x: W / 2, y: H * 0.44, source: 'ribbon', perfect: false });
          this.paperImpact(W / 2, H * 0.44, 'snap', now);
          this.feedback.number(W / 2, H * 0.44, hit.absorbed, 'ward', now);
        }
      }
    }
  }

  /** 左右拋出「紫黑金放射狀蜘蛛網」，中央帶可射破的金色絲結核心（取代舊版下方直紅線）。 */
  private drawSpiderwebs(net: StitchNet, elapsed: number) {
    const fx = this.fxFront;
    const progress = Phaser.Math.Clamp((elapsed - stitchTiming.leadMs) / (stitchTiming.impactMs - stitchTiming.leadMs), 0, 1);
    const grow = Math.min(1, progress / 0.78);
    const tension = Math.max(0, (progress - 0.72) / 0.28);

    for (const web of net.webs) {
      if (web.hp <= 0) continue;
      const hand = this.stitchHand(web.side);
      if (elapsed < stitchTiming.leadMs) {
        const start = web.side === net.firstSide ? 0 : stitchTiming.secondHandDelayMs;
        const draw = Phaser.Math.Clamp((elapsed - start) / (stitchTiming.leadMs - start), 0, 1);
        if (draw > 0) {
          fx.lineStyle(3, 0xdbb4ff, 0.85).lineBetween(hand.x, hand.y,
            Phaser.Math.Linear(hand.x, web.x, draw), Phaser.Math.Linear(hand.y, web.y, draw));
          fx.fillStyle(0xfde68a, draw).fillCircle(hand.x, hand.y, 7);
        }
        continue;
      }
      const { x: cx, y: cy } = web;

      const radius = (68 + 145 * grow) * (1 - tension * 0.08);

      // 牽引主絲線（由花娘手腕連到蜘蛛網中心）
      fx.lineStyle(2.5, 0x9b6bff, 0.65).lineBetween(hand.x, hand.y, cx, cy);

      // 顯示精緻「紫黑金蜘蛛網」去背貼圖，隨張網進度放大與微旋
      web.sprite ??= this.add.image(cx, cy, 'puppet-spiderweb').setDepth(2.6);
      web.sprite.setPosition(cx, cy).setDisplaySize(radius * 2.15, radius * 2.15)
        .setRotation(web.side * 0.15 + Math.sin(progress * Math.PI) * 0.08 * web.side)
        .setAlpha(0.75 + 0.25 * grow);

      // 中央可射破的金色絲結核心提示圈
      const hpRatio = web.hp / spiderwebTuning.coreMaxHp;
      fx.lineStyle(3, 0xfef08a, 0.45 + hpRatio * 0.5).strokeCircle(cx, cy, 28);
      if (hpRatio < 1) {
        fx.lineStyle(2, 0xffffff, 0.9).lineBetween(cx - 10, cy - 13, cx + 8, cy + 12);
      }
    }
  }

  private cancelSweep(now: number) {
    this.stats.sweeps++;
    this.sweep = undefined;
    this.castAnimUntil = now;
    this.nextAttackAt = Math.max(this.boss.staggerUntil, now + puppetSweepTiming.breakMs);
    this.boss.staggerUntil = this.nextAttackAt;
    this.sfx.play('interrupt');
    this.showAttackCue('肩線已斷 · 紙心露出', now, puppetSweepTiming.breakMs);
  }

  private updateSweep(now: number, realMs: number) {
    const sweep = this.sweep;
    if (!sweep) return;
    const thread = this.boss.threads.find((item) => item.id === sweep.thread);
    if (!thread || thread.hp <= 0) {
      this.cancelSweep(now);
      return;
    }
    const elapsed = now - sweep.born;
    const hand = this.threadBottomPos(thread);
    this.fxFront.lineStyle(5, 0xffd98e, 0.9).lineBetween(thread.topX, thread.topY, hand.x, hand.y);
    if (elapsed >= puppetSweepTiming.formMs) {
      const reach = Phaser.Math.Clamp((elapsed - puppetSweepTiming.formMs)
        / (puppetSweepTiming.impactMs - puppetSweepTiming.formMs), 0, 1);
      this.fxFront.lineStyle(5 + reach * 8, 0xdf9dff, 0.45 + reach * 0.5)
        .beginPath().arc(W / 2, 115, 275 + reach * 130, Math.PI * 0.16, Math.PI * 0.84).strokePath();
    }
    if (elapsed < puppetSweepTiming.impactMs) return;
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
      this.guardContacts.push({ at: now, x: W / 2, y: H * 0.61, source: 'ribbon', perfect: guard === 'perfect' });
    }
  }

  private finishSilkBind(now: number) {
    const remaining = this.silkCocoons.filter((c) => c.hp > 0).length;
    this.silkCocoons = [];
    this.silkBindEndReal = 0;
    this.audio.duckScore(1);
    this.nextAttackAt = now + puppetAttackTiming.recoveryMs[2];
    if (remaining === 0) {
      this.stats.binds++;
      this.boss.staggerUntil = now + 2400;
      this.bossRecoilAt = now;
      this.sfx.play('interrupt');
      this.dom.stance.textContent = '百絲縛魂全破！花娘陷入短暫硬直！';
    } else {
      const dmg = remaining * silkBindTiming.missDamage;
      this.playerHp = Math.max(0, this.playerHp - dmg);
      this.stats.hits++;
      this.cameras.main.shake(180, 0.011);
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
  scene: [PuppetStageScene],
});
setupLayout(game);
