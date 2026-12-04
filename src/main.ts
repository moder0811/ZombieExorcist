/// <reference types="vite/client" />
// 鬼新娘 Boss 戰的 Phaser 場景：把輸入、出招排程、受擊結算、繪製與音效模組接在一起。
// 2026-12-03 拆分：出招表 → bossScript.ts、受擊結算 → playerHit.ts、按鍵狀態 → playerInput.ts、
// HTML 介面 → hud.ts、魂燈與蓄力繪製 → lanternFx.ts、音效 → sfx.ts。本檔只保留場景流程與 Boss 本體相關的繪製。
import Phaser from 'phaser';
import {
  breakSeal, createEnemy, defaultMode, difficultyModes, healPlayer, healTuning, inEllipse, refreshSeal, shootEnemy, tuning,
  type DifficultyMode,
} from './rules';
import { bakeBrideMotion, brideMotionFrame } from './brideMotion';
import { HitFeedback } from './hitFeedback';
import { bakeBellCast, bellCastFrame, bellCastAnchor } from './bellCast';
import {
  bellPosePoint, bellRecoverBlend, bellStrikeBlend, bellStrikeFrame,
  type BellPoseBlend, type BellPoseKey, type BellStrikeFrame, type BellVariant,
} from './bellStrike';
import { LiveBrideRig, liveCastActive, liveBellAnchor } from './liveBrideRig';
import {
  createJiggle, createRageMeter, fanService, inChest, paradeCrash, paradeCrashFrame, paradeFlight, paradeHitRadius, paradeLayout, paradeStage,
  paradeTargetAt, paradeTiming,
} from './rageEasterEgg';
import { createWard, isBroken, stepWard } from './ward';
import { connectTouchControls } from './touchControls';
import { wheelTuning } from './elementWheel';
import { cycleTarget, defaultElemental, defaultTalisman, keyTarget, resolveThrow, toggleTarget, type ElementalTalisman } from './talismanChoice';
import { drawCombatSight, type AimTarget } from './combatSight';
import { drawSoulSeal } from './soulSealFx';
// [舊代碼備查 2026-12-03] import { drawRibbonStrike, drawRibbonCounter, ribbonCounterPoint, ribbonSlowFactor, rushMs } from './ribbonStrike';
// 換掉原因：紅綢改版為紅袖逼近，分段與數值移到 bossScript.ribbonTiming，繪製改用下面這組函式。
import {
  cuffAt, drawRedVignette, drawRibbonFailFlash, drawRibbonShatter, drawRibbonSleeve, drawWeakPoint, ribbonHeadScale, ribbonShieldScale, weakPointAt,
  type RibbonShatter,
} from './ribbonStrike';
import { BattleMusic } from './battleMusic';
import { drawGuardContact, guardEffectMs, guardQuality, guardStop, type GuardContact, type GuardSource } from './guardContact';
import {
  beginNextMove, cancelMove, createScript, dueMove, finishMove, interjectMove, moveTable, ribbonStage, ribbonTiming, scriptTiming,
  shouldQueueCurse, startTurn,
} from './bossScript';
import { SurvivorScene, type SurvivorEntry } from './survivor/SurvivorScene';
import { resolvePlayerHit, whiteLanternBackfire } from './playerHit';
import { PlayerInput } from './playerInput';
import { refreshHud, settlementText, showFightHud, showPanelText, ui } from './hud';
import { countInterrupt, freshStats } from './settlement';
import { drawChargeRing, drawLantern, drawLanternBurst, lanternPath, lanternRadius, type Burst, type Orb } from './lanternFx';
import { lanternTuning, rollVolley, shardLocal, shardPath, shardRadius, splitLantern, type Shard } from './lanternVolley';
import { Sfx } from './sfx';
import {
  drawElementalBursts,
  drawFlyingTalismans,
  TALISMAN_SPECS,
  type ElementalBurst,
  type FlyingTalisman,
  type TalismanElement,
} from './talismanFx';
import { createCandleFlicker, ensureGlowTexture, lanternSpots, type CandleFlicker } from './candleLight';
import {
  advanceGestureAt,
  createIdleGestureState,
  drawBulletTimeGesture,
  drawUltimateExplosion,
  startBulletTimeGesture,
  ULTIMATE_REGISTRY,
  type UltimateExplosionFx,
  type UltimateId,
} from './ultimates';
import { enterFullscreenLandscape, setupLayout } from './layout';
import './style.css';

// [舊代碼備查 2026-12-04] type Mode = 'title' | 'fight' | 'pause' | 'win' | 'loss';
// 新增 nether：被終極詛咒拖進陰界期間。主場景暫停、update 也直接返回，等陰界場景結束再切回 fight。
type Mode = 'title' | 'fight' | 'pause' | 'win' | 'loss' | 'nether';

interface PaperButterfly {
  x: number;
  y: number;
  baseY: number;
  vx: number;
  phase: number;
}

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

// [舊代碼備查 2026-12-03] const freshStats = (): BattleStats => ({ timeMs: 0, interrupts: 0, hits: 0, guards: 0, perfectGuards: 0 });
// 搬到 settlement.ts，並加上四個打斷明細欄位。

class NightWatch extends Phaser.Scene {
  private liveRigs: LiveBrideRig[] = [];
  private bossSprite!: Phaser.GameObjects.Image;
  private lightGfx!: Phaser.GameObjects.Graphics;
  /** 兩盞燈籠的燭光：外層大光暈、內層燈芯熱點，各自一個亮度產生器（src/candleLight.ts）。 */
  private candles: { outer: Phaser.GameObjects.Image; core: Phaser.GameObjects.Image; flicker: CandleFlicker }[] = [];
  private lightLastT = 0;
  private fx!: Phaser.GameObjects.Graphics;
  private feedback!: HitFeedback;
  private accent!: Phaser.GameObjects.Text;
  private taunt!: Phaser.GameObjects.Text;
  private cue!: Phaser.GameObjects.Text;
  private accentAt = -10000;
  private tauntStarted = -10000;
  private tauntDuration = 1250;
  private aimedHit?: { zone: 'chest' | 'hip'; at: number };
  private recoilUntil = 0;
  private lanternReleaseAt = -1000;
  private bellHits = 0;
  /** 鈴擊姿勢的兩個圖層 [下層, 上層]，每格依關鍵影格換貼圖。 */
  private bellPoses: Phaser.GameObjects.Image[] = [];
  /** 關鍵姿勢 → 貼圖代號（表驅動）。站姿用新娘原本的貼圖；揭面版沒有收鈴圖。 */
  private readonly bellPoseTextures: Record<BellVariant, Partial<Record<BellPoseKey, string>>> = {
    veiled: { rest: 'bride', raised: 'bride-bell-raised', mid: 'bride-bell-mid', down: 'bride-bell-down', recover: 'bride-bell-recover' },
    unveiled: { rest: 'bride-unveiled', raised: 'bride-unveiled-bell-raised', mid: 'bride-unveiled-bell-mid', down: 'bride-unveiled-bell-down' },
  };
  /** 上一次鈴擊命中的時間，用來播命中後 300 ms 的收招。 */
  private bellRecoverAt = -10000;
  /** 這一格的鈴擊關鍵影格（出招中或收招中），姿勢圖層與縮圈圓心共用。 */
  private bellBlend?: { variant: BellVariant; blend: BellPoseBlend; drawn: boolean };
  /** 這一格鈴擊的時間軸狀態（不是鈴擊時為 undefined），update 算一次，繪製縮圈時共用。 */
  private bellFrame?: BellStrikeFrame;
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
  // [舊代碼備查 2026-12-03] private playerHp = 100;
  // 氣血上限改由難度模式決定（ME-02），開場值在 start() 依模式填入。
  private playerHp = difficultyModes[defaultMode].maxPlayerHp;
  /** 目前難度模式。重試（重入喜堂）沿用同一個模式，回首頁才會重選。 */
  private difficulty: DifficultyMode = defaultMode;
  /** 開發用「無敵觀察」：只能從 window.__nightWatch 開，氣血最低停在 1，方便看完整場出招。 */
  godMode = false;
  /** 這顆白燈是否已經誤射罰過。白燈被射中不會消失，用這個旗標確保一顆燈只罰一次。 */
  private whiteLanternPunished = false;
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
  /** 這次紅袖是否已進入子彈時間（用來只在進入那一刻播一次音效）。 */
  private ribbonRush = false;
  private ribbonHits = 0;
  // ── EN-01 胸部惹怒與百鬼迎親（src/rageEasterEgg.ts）──
  /** 惹怒計數（3 秒窗、門檻 8、之後每下 25%、每階段一次）。 */
  private rageMeter = createRageMeter();
  /** 胸部彈簧晃動；位移單位是 LiveBrideRig 的網格座標。 */
  private jiggle = createJiggle();
  /** 已觸發、等空檔插隊出招。 */
  private rageQueued = false;
  /**
   * 終極詛咒（docs/25 待決第 1 題乙）：curseQueued 等空檔插隊；curseCasting 代表目前這次「蓄力」其實是詛咒；
   * curseUsed 一場只放一次（被射鈴打斷也算用掉）。
   */
  private curseQueued = false;
  private curseCasting = false;
  private curseUsed = false;
  /** 怒喝立繪（與站姿同畫布，交叉淡入）。 */
  private rageSprite?: Phaser.GameObjects.Image;
  /** 怒喝立繪淡出的起點（百鬼迎親結束時記錄）。 */
  private rageFadeAt = -10000;
  /** 六個飛行目標的圖層與「是否已射落」。 */
  private paradeSprites: Phaser.GameObjects.Image[] = [];
  private paradeDown: boolean[] = [];
  /** 畫在目標「上面」的光圈與碎紙（主 fx 圖層在目標下面，圈會被圖蓋住，所以另開一層）。 */
  private paradeFx!: Phaser.GameObjects.Graphics;
  /** 射落演出：哪一個、在哪、多大、何時（實際毫秒，不受子彈時間放慢）。 */
  private paradeBursts: { i: number; x: number; y: number; size: number; at: number }[] = [];
  /** 漏網目標撞向鏡頭的演出；damage 在撞到那一刻才扣（applied 防止重複扣）。 */
  // [舊代碼備查 2026-12-04] private paradeCrashing?: { at; items[]; applied }——舊版子彈時間結束才一起撞。改成逐一抵達、各撞各的。
  private paradeCrashes: { i: number; x: number; y: number; size: number; at: number; applied: boolean }[] = [];
  /** 哪些是被射落的（paradeDown 只表示「已離場」，撞上來的也算離場）。 */
  private paradeShot: boolean[] = [];
  /** 這次百鬼迎親已經撞上幾個（提示文字與「受擊只算一次」用）。 */
  private paradeMissed = 0;
  // [舊代碼備查 2026-12-03] private ribbonExit?: { x: number; y: number; at: number };
  // 換掉原因：舊版生效後紅綢會再飛 180 ms 出畫面；新版改成擊破碎片（ribbonShatter）或重傷紅閃（ribbonFailAt）。
  private ribbonShatter?: RibbonShatter;
  private ribbonFailAt = -10000;
  /** 子彈時間倒數上一次響提示音的整數秒，避免同一秒重複響。 */
  private ribbonTickSec = -1;
  private ribbonCountdown!: Phaser.GameObjects.Text;
  private ribbonCountdownLabel!: Phaser.GameObjects.Text;
  private stats = freshStats();
  private orb?: Orb;
  private lanternSprite!: Phaser.GameObjects.Image;
  private lanternArrival?: Burst;
  private lanternBurst?: Burst;
  private shotTrail?: { x: number; y: number; fromX: number; fromY: number; until: number };
  private impact?: { x: number; y: number; until: number; color: number };
  private music = new BattleMusic();
  private sfx = new Sfx();
  private spirit = 40;
  // [舊代碼備查 2026-12-04] private activeElement: 'fire' | 'thunder' | 'wind' = 'fire';
  // 可選符種加入鎮魂符（basic），開戰預設改為鎮魂符，見 talismanChoice.ts。
  private activeElement: TalismanElement = defaultTalisman;
  // [舊代碼備查 2026-12-04] private previousElement: 'fire' | 'thunder' | 'wind' = 'thunder';
  // 輕點規則改為「鎮魂符 ↔ 上一次用的元素符」，所以只需記住最後用的元素符。
  /** 上一次用的元素符：用鎮魂符時輕點換符鈕就切到它。 */
  private lastElemental: ElementalTalisman = defaultElemental;
  /** 換符扇形選單是否開著。開著時遊戲減速到 wheelTuning.slowFactor，且不能擲符、格擋（ME-06）。 */
  private wheelOpen = false;
  private selectedUltId: UltimateId = 'five_elements_star';
  private gesture = createIdleGestureState();
  private gestureLabels: Phaser.GameObjects.Text[] = [];
  private flyingTalismans: FlyingTalisman[] = [];
  private elementalBursts: ElementalBurst[] = [];
  private ultExplosion?: UltimateExplosionFx;
  private isWhiteLantern = false;
  private lanternToggle = 0;
  private secondOrb?: Orb;
  /** EN-02：一紅一白時的白燈（紅燈仍是 orb）。射中會反咒、不消失；擋住額外回咒力。 */
  private whiteOrb?: Orb;
  private whiteSprite!: Phaser.GameObjects.Image;
  private whiteArrival?: Burst;
  private whitePunished = false;
  /** 最近一次被擋的是哪一種燈：格擋彈開動畫要畫在對的那張圖上（小燈不畫彈開，只有劍上的火花）。 */
  private lastContactKind: 'red' | 'white' | 'shard' = 'red';
  /** EN-02：射中大紅燈裂出的小燈（最多兩盞）、它們的圖層與被射落的碎裂演出。 */
  private shards: Shard[] = [];
  private shardSprites: Phaser.GameObjects.Image[] = [];
  private shardBursts: Burst[] = [];
  private butterflies: PaperButterfly[] = [];
  private butterflyCooldown = 6000;
  private windMarkedUntil = -10000;
  private defeatAnimating = false;
  private hintWhiteShown = false;
  private hintUltShown = false;
  private hintCoreShown = false;

  preload() {
    this.load.image('mortuary', 'art/mortuary.webp');
    this.load.image('sword', 'art/peachwood-sword.webp');
    this.load.image('throw-hand', 'art/talisman-left-hand.webp');
    this.load.image('soul-core', 'art/soul-core-jade.webp');
    this.load.image('lantern', 'art/soul-lantern.webp');
    // 白魂燈新造型（2026-12-03 ChatGPT 交付，docs/19 第 16 行）：無火方形木框、上方破紙、底部倒鉤，換輪廓不只換色。
    this.load.image('lantern-white', 'art/soul-lantern-white.webp');
    this.load.image('bride', 'art/ghost-bride.webp');
    this.load.image('bride-unveiled', 'art/ghost-bride-recoil.webp');
    // 鈴擊姿勢（2026-12-03 ChatGPT 交付，docs/19 第 15 行）：抬鈴停住、下扣終點。都是蓋頭未揭的造型，1024 × 1536，腳底與站姿圖對齊。
    this.load.image('bride-bell-raised', 'art/ghost-bride-bell-raised.webp');
    this.load.image('bride-bell-down', 'art/ghost-bride-bell-downstroke.webp');
    // 第二批（docs/19〈鈴擊姿勢圖交付〉）：蓋頭版中段與收鈴、揭面版抬鈴／中段／終點。
    this.load.image('bride-bell-mid', 'art/ghost-bride-bell-downstroke-mid.webp');
    this.load.image('bride-bell-recover', 'art/ghost-bride-bell-recover.webp');
    this.load.image('bride-unveiled-bell-raised', 'art/ghost-bride-unveiled-bell-raised.webp');
    this.load.image('bride-unveiled-bell-mid', 'art/ghost-bride-unveiled-bell-downstroke-mid.webp');
    this.load.image('bride-unveiled-bell-down', 'art/ghost-bride-unveiled-bell-downstroke.webp');
    // EN-01 百鬼迎親素材（docs/19〈百鬼迎親素材〉）。
    this.load.image('bride-rage', 'art/ghost-bride-rage.webp');
    this.load.image('paper-servant', 'art/paper-servant.webp');
    this.load.image('paper-palanquin', 'art/paper-palanquin.webp');
  }

  create() {
    this.music.preload();
    const room = this.add.image(W / 2, H / 2, 'mortuary');
    room.setScale(Math.max(W / room.width, H / room.height));
    this.add.rectangle(W / 2, H / 2, W, H, 0x041018, 0.16);
    this.add.ellipse(652, 593, 258, 34, 0x000000, 0.52);
    this.lightGfx = this.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
    // 燭光改用柔邊漸層貼圖疊加（ADD 混色 = 顏色相加，越疊越亮，像光），位置對準背景圖上的燈籠。
    const glow = ensureGlowTexture(this.textures);
    this.candles = lanternSpots.map((spot, i) => ({
      outer: this.add.image(spot.x, spot.y, glow).setBlendMode(Phaser.BlendModes.ADD),
      core: this.add.image(spot.x, spot.y, glow).setBlendMode(Phaser.BlendModes.ADD),
      flicker: createCandleFlicker(1009 + i * 7919),
    }));
    if (this.textures.exists('bride') && this.textures.exists('bride-unveiled')) {
      bakeBrideMotion(this.textures);
      if (this.game.renderer.type !== Phaser.WEBGL) bakeBellCast(this.textures);
    }
    this.bossSprite = this.add.image(650, 600, 'bride').setOrigin(0.5, 1).setScale(0.32);
    // 鈴擊姿勢疊在新娘上方（先加的在下層）：抬鈴圖在下、下扣圖在上，用透明度交叉淡入。素材缺少時不建立，退回只畫縮圈。
    // [舊代碼備查 2026-12-03] 第一批只有抬鈴、終點兩張時，各建一個圖層固定貼一張圖：
    //   this.bellPoses = [add.image('bride-bell-raised'), add.image('bride-bell-down')];
    // 第二批有五張關鍵姿勢，改成兩個「可換圖」的圖層（下層淡出、上層淡入），每格依關鍵影格換貼圖。
    this.bellPoses = [
      this.add.image(650, 600, 'bride').setOrigin(0.5, 1).setVisible(false),
      this.add.image(650, 600, 'bride').setOrigin(0.5, 1).setVisible(false),
    ];
    if (this.game.renderer.type === Phaser.WEBGL && this.textures.exists('bride') && this.textures.exists('bride-unveiled')) {
      this.liveRigs = [new LiveBrideRig(this, 0), new LiveBrideRig(this, 1)];
    }
    // 怒喝立繪疊在新娘正上方，與站姿同畫布、同原點，所以位置大小直接照抄 bossSprite 就對齊（腳底誤差 < 2 px）。
    if (this.textures.exists('bride-rage')) this.rageSprite = this.add.image(650, 600, 'bride-rage').setOrigin(0.5, 1).setVisible(false);
    this.fx = this.add.graphics();
    this.lanternSprite = this.add.image(0, 0, 'lantern').setOrigin(0.5, 0.43).setVisible(false);
    this.whiteSprite = this.add.image(0, 0, this.textures.exists('lantern-white') ? 'lantern-white' : 'lantern').setOrigin(0.5, 0.5).setVisible(false);
    this.shardSprites = [0, 1].map(() => this.add.image(0, 0, 'lantern').setOrigin(0.5, 0.43).setVisible(false));
    this.soulCore = this.add.image(0, 0, 'soul-core').setVisible(false);
    // 百鬼迎親的六個目標，畫在新娘前面、準心後面。
    this.paradeSprites = paradeLayout.map((t) => this.add.image(0, 0, t.kind === 'servant' ? 'paper-servant' : 'paper-palanquin').setVisible(false));
    this.paradeFx = this.add.graphics();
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
    // 紅袖子彈時間的大字倒數，放在畫面上方中央，層級高於手和劍（depth 1）但低於準星（depth 4）。
    // [舊代碼備查 2026-12-03] 初版把數字和「擊破袖口 n/3」放在同一個 96px 文字裡，兩行太高，數字被畫面上緣切掉。
    this.ribbonCountdown = this.add.text(W / 2, 78, '', {
      fontFamily: 'Noto Serif TC, PMingLiU, serif', fontSize: '84px', fontStyle: 'bold',
      color: '#ffe9b0', stroke: '#4a0d1b', strokeThickness: 11,
      shadow: { offsetX: 0, offsetY: 6, color: '#000000', blur: 12, fill: true, stroke: true },
    }).setDepth(3.5).setOrigin(0.5).setVisible(false);
    this.ribbonCountdownLabel = this.add.text(W / 2, 140, '', {
      fontFamily: 'Microsoft JhengHei, sans-serif', fontSize: '28px', fontStyle: 'bold',
      color: '#ffe0a2', stroke: '#251318', strokeThickness: 6,
    }).setDepth(3.5).setOrigin(0.5).setVisible(false);
    this.gestureLabels = Array.from({ length: 5 }, () =>
      this.add.text(0, 0, '', {
        fontFamily: 'Microsoft JhengHei, sans-serif', fontSize: '20px', fontStyle: 'bold',
        color: '#ffffff', stroke: '#09090b', strokeThickness: 4,
      }).setDepth(7).setOrigin(0.5).setVisible(false),
    );
    this.flames = Array.from({ length: 35 }, (_, i) => ({
      x: (i * 149 + 67) % W, y: 220 + (i * 97) % 450, phase: i * 1.7,
    }));
    this.bindInput();
    // 開發模式才把場景掛到 window，方便用瀏覽器主控台或自動化腳本直接觸發某一招來驗證畫面。
    // import.meta.env.DEV 是 Vite 在建置時替換的常數，正式建置為 false，整段會被移除，不會上線。
    if (import.meta.env.DEV) (window as unknown as { __nightWatch?: NightWatch }).__nightWatch = this;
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
      // [舊代碼備查 2026-12-04] cycleElement: () => this.cycleElement(),
      // 觸控換符改成「輕點切回上一種、按住開扇形選單」（ME-06），鍵盤 Q 仍是輪流切換。
      toggleElement: () => this.toggleElement(),
      setElement: (element) => this.setElement(element),
      wheel: (open) => this.setWheelOpen(open),
      triggerUlt: () => this.tryStartUltimate(),
    });
    // [舊代碼備查 2026-12-04] 1／2／3 原本直接指定火、雷、風；現在再按一次同一個鍵會回鎮魂符。
    this.input.keyboard?.on('keydown-ONE', () => this.setElement(keyTarget(this.activeElement, 'fire')));
    this.input.keyboard?.on('keydown-TWO', () => this.setElement(keyTarget(this.activeElement, 'thunder')));
    this.input.keyboard?.on('keydown-THREE', () => this.setElement(keyTarget(this.activeElement, 'wind')));
    this.input.keyboard?.on('keydown-Q', () => this.cycleElement());
    this.input.keyboard?.on('keydown-E', () => this.tryStartUltimate());
    window.addEventListener('blur', () => { if (this.mode === 'fight') this.pause(); });
    // 手機轉成直向時 layout.ts 會發出這個事件；戰鬥中先暫停，免得玩家轉手機時被打。
    window.addEventListener('layout:portrait', () => { if (this.mode === 'fight') this.pause(); });
    this.input.keyboard?.addCapture(['ESC']);
    this.input.keyboard?.on('keydown-ESC', (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (this.mode === 'fight') this.pause();
      else if (this.mode === 'pause') this.resume();
    });
    ui.action.addEventListener('click', () => {
      this.sfx.unlock();
      // 觸控裝置按下開戰時順便進全螢幕並嘗試鎖橫向。必須在點擊當下呼叫，瀏覽器才允許。
      void enterFullscreenLandscape();
      if (this.mode === 'pause') this.resume();
      // [舊代碼備查 2026-12-03] else this.start();
      // 首頁主按鈕固定進新手模式；結算後的「重入喜堂」沿用剛才的模式（docs/23 確認事項 3）。
      else this.start(this.mode === 'title' ? defaultMode : this.difficulty);
    });
    // 首頁的「挑戰模式」按鈕：氣血 150，給製作者測機制缺口用。只在首頁顯示（hud.ts showPanelText 會把它藏起來）。
    ui.challenge?.addEventListener('click', () => {
      if (this.mode !== 'title') return;
      this.sfx.unlock();
      void enterFullscreenLandscape();
      this.start('challenge');
    });
    ui.themePreview.addEventListener('click', () => {
      if (this.mode !== 'title') return;
      if (this.sfx.muted) ui.mute.click();
      this.music.play('title');
    });
    ui.winView?.addEventListener('click', () => {
      const rear = ui.panel.classList.toggle('win-rear');
      ui.winView.textContent = rear ? '切換正面視角' : '切換背面視角';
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
    phaserInput.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (this.gesture.active) {
        this.handleGestureStroke(p.x, p.y);
        return;
      }
      if (!p.wasTouch) this.readPointer(p);
    });
    phaserInput.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.mode !== 'fight') return;
      if (this.gesture.active) {
        this.handleGestureStroke(p.x, p.y);
        return;
      }
      if (p.wasTouch) return;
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
    // [舊代碼備查 2026-12-04] this.controls.sync(this.mode === 'fight', this.timeMs, this.realMs);
    // 扇形選單開著時視同沒按擲符與格擋（ME-06 定案），避免用「開選單減速」換取格擋時機。
    this.controls.sync(this.mode === 'fight' && !this.wheelOpen, this.timeMs, this.realMs);
  }

  /** 換符扇形選單開關。關閉時重新同步按鍵，讓仍按著的另一根手指立刻恢復擲符或格擋。 */
  private setWheelOpen(open: boolean) {
    this.wheelOpen = open && this.mode === 'fight';
    this.syncButtons();
  }

  private readPointer(pointer: Phaser.Input.Pointer) {
    if (this.aim.x !== pointer.x || this.aim.y !== pointer.y) this.aimGuideUntil = this.timeMs + 730;
    this.aim.x = pointer.x;
    this.aim.y = pointer.y;
  }

  /** 開新的一場：所有戰鬥狀態回到初始值。新增欄位時記得在這裡重設。 */
  private start(mode: DifficultyMode = this.difficulty) {
    this.difficulty = mode;
    this.whiteLanternPunished = false;
    this.spirit = 40;
    this.activeElement = defaultTalisman;
    this.lastElemental = defaultElemental;
    this.wheelOpen = false;
    this.gesture = createIdleGestureState();
    this.gestureLabels.forEach((lbl) => lbl.setVisible(false));
    this.flyingTalismans = [];
    this.elementalBursts = [];
    this.ultExplosion = undefined;
    this.isWhiteLantern = false;
    this.lanternToggle = 0;
    this.secondOrb = undefined;
    this.whiteOrb = this.whiteArrival = undefined;
    this.whitePunished = false;
    this.shards = [];
    this.shardBursts = [];
    this.butterflies = [];
    this.butterflyCooldown = 6000;
    this.windMarkedUntil = -10000;
    this.defeatAnimating = false;
    this.hintWhiteShown = this.hintUltShown = this.hintCoreShown = false;
    this.bossSprite.setAlpha(1);
    this.bellPoses.forEach((img) => img.setVisible(false));
    this.bellFrame = this.bellBlend = undefined;
    this.bellRecoverAt = -10000;
    this.boss = createEnemy();
    this.script = createScript();
    this.stats = freshStats();
    this.timeMs = this.realMs = this.hitStopUntil = 0;
    // [舊代碼備查 2026-12-03] this.playerHp = 100;
    this.playerHp = this.maxHp();
    ui.hp.max = this.maxHp();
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
    this.tauntStarted = -10000;
    this.aimedHit = undefined;
    this.taunt.setVisible(false);
    this.cue.setVisible(false);
    this.orb = this.impact = this.shotTrail = this.aimHit = undefined;
    this.aimGuideUntil = 0;
    this.ribbonShatter = undefined;
    this.ribbonFailAt = -10000;
    this.ribbonTickSec = -1;
    this.hideRibbonCountdown();
    this.ribbonRush = false;
    this.ribbonHits = 0;
    this.rageMeter.reset();
    this.jiggle.reset();
    this.rageQueued = false;
    this.curseQueued = this.curseCasting = this.curseUsed = false;
    document.body.classList.remove('in-nether');
    this.rageFadeAt = -10000;
    this.rageSprite?.setVisible(false);
    this.paradeSprites.forEach((s) => s.setVisible(false));
    this.paradeBursts = [];
    this.paradeCrashes = [];
    this.paradeShot = [];
    this.paradeMissed = 0;
    this.soulHitAt = -10000;
    this.lanternBurst = this.lanternArrival = undefined;
    this.cameras.main.resetFX();
    this.resume();
    this.music.startBattle(() => this.speak('吉時已到……\n你來遲了。', 'entry'));
  }

  private resume() {
    if (this.mode === 'pause') this.music.play('battle');
    this.mode = 'fight';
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
    if (mode === 'pause') this.music.pause();
    if (mode === 'loss') this.music.finish('loss');
    if (mode === 'title') this.music.play('title');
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
    this.whiteSprite.setVisible(false);
    this.shardSprites.forEach((s) => s.setVisible(false));
    this.soulCore.setVisible(false);
    this.accent.setVisible(false);
    showPanelText(title, description, action, mode === 'win');
  }

  private spawnComicSfx(x: number, y: number, text: string, color: string, angleDeg = -8, size = 34) {
    const label = this.add.text(x, y, text, {
      fontFamily: '"Microsoft JhengHei", Impact, sans-serif',
      fontSize: `${size}px`,
      fontStyle: 'bold',
      color,
      stroke: '#09090b',
      strokeThickness: 6,
    }).setOrigin(0.5).setDepth(6).setAngle(angleDeg).setScale(0.5);
    this.tweens.add({
      targets: label,
      scale: 1.12,
      y: y - 26,
      alpha: 0,
      duration: 720,
      ease: 'Back.Out',
      onComplete: () => label.destroy(),
    });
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

  /**
   * 畫面座標換成 LiveBrideRig 的網格座標（512 × 768），再問是否落在胸部判定區。
   * 換算和 hitsBride 相同：先轉回新娘未旋轉的座標系，除以顯示寬高得到 0–1 的 u、v，再乘網格大小。
   */
  private hitsChest(x: number, y: number) {
    const dx = x - this.bossSprite.x;
    const dy = y - this.bossSprite.y;
    const angle = this.bossSprite.rotation;
    const u = (dx * Math.cos(angle) + dy * Math.sin(angle)) / 327.68 + 0.5;
    const v = (-dx * Math.sin(angle) + dy * Math.cos(angle)) / 491.52 + 1;
    const p = { x: u * 512, y: v * 768 };
    return { inside: inChest(this.boss.seal > 0 ? 'veiled' : 'unveiled', p), p };
  }

  /** 百鬼迎親目前的分段；不在百鬼迎親時回傳 undefined。 */
  private paradeNow() {
    if (this.script.move !== 'rage') return undefined;
    return paradeStage(this.script.moveAt - this.timeMs);
  }

  /** 第 i 個目標此刻的位置與大小（已射落或還沒出現時 visible 為 false）。 */
  private paradeTarget(i: number) {
    const now = this.paradeNow();
    if (!now || this.paradeDown[i]) return undefined;
    const t = paradeTargetAt(i, now.stage, now.progress, this.timeMs);
    return t.visible ? t : undefined;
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
    // [舊代碼備查 2026-12-03] this.stats.interrupts++;  三種打斷共用一個數字，改成分來源記數（總數不變）。
    countInterrupt(this.stats, 'bell');
    this.spark(x, y, gold, 320);
    // 打斷的是終極詛咒：這場的詛咒就此用掉，不會再放。
    const brokeCurse = this.curseCasting;
    this.curseCasting = false;
    this.showAccent(brokeCurse ? '詛咒破！' : '鏘！');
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

  /** 紅袖目前的分段；不是紅袖或已生效時回傳 undefined。 */
  private ribbonNow() {
    if (this.script.move !== 'ribbon') return undefined;
    return ribbonStage(this.script.moveAt - this.timeMs);
  }

  /** 紅袖目前的袖口位置與大小（逼近與子彈時間才有）。 */
  private ribbonCuff() {
    const now = this.ribbonNow();
    if (!now || now.stage === 'windup') return undefined;
    return cuffAt(this.anchor(90, -297), now.stage, now.progress, this.timeMs);
  }

  /**
   * 弱點圈位置：只在子彈時間出現。
   * [舊代碼備查 2026-12-03] 舊版：remaining <= rushMs 時回傳 ribbonCounterPoint(this.anchor(90, -297), remaining)。
   */
  private ribbonTarget() {
    const now = this.ribbonNow();
    const cuff = this.ribbonCuff();
    if (!now || now.stage !== 'counter' || !cuff) return undefined;
    return weakPointAt(cuff, this.timeMs);
  }

  /**
   * 畫百鬼迎親：紙人與喜轎的位置／大小、子彈時間的紅暈與倒數（沿用紅袖那組倒數大字）。
   * 圖片本身是透明底 webp，直接 setDisplaySize 依 paradeTargetAt 給的 size 縮放；轎子比紙人寬，寬高比各自保留。
   */
  private drawParade(fx: Phaser.GameObjects.Graphics) {
    const now = this.paradeNow();
    const top = this.paradeFx.clear();
    const touch = document.body.classList.contains('screen-controls');
    // 輪到抵達的目標若還沒被射落，就撞過來（逐一，間隔見 paradeSchedule）。
    if (now?.stage === 'counter') {
      paradeLayout.forEach((_, i) => {
        if (!this.paradeDown[i] && paradeFlight(i, now.progress).arrived) this.paradeCrashIn(i);
      });
      // 全部離場（射落或撞完）就提早收招，不空等慢動作。
      if (this.paradeDown.every(Boolean)) this.script.moveAt = this.timeMs;
    }
    // 撞到那一刻才扣血（放在繪圖裡是因為演出時間用實際毫秒，和這裡的判斷同一個時鐘）。
    for (const c of this.paradeCrashes) {
      if (!c.applied && (this.realMs - c.at) / paradeCrash.durationMs >= paradeCrash.impactAt) {
        c.applied = true;
        this.paradeImpact();
      }
    }
    this.paradeCrashes = this.paradeCrashes.filter((c) => this.realMs - c.at < paradeCrash.durationMs);
    this.paradeBursts = this.paradeBursts.filter((b) => this.realMs - b.at < 520);
    this.paradeSprites.forEach((sprite, i) => {
      const ratio = sprite.width / sprite.height;
      const t = this.paradeTarget(i);
      if (t) {
        sprite.setVisible(true).setAlpha(1).clearTint().setPosition(t.x, t.y).setDisplaySize(t.size * ratio, t.size)
          .setRotation(Math.sin(this.timeMs / 240 + i) * 0.08);
        // 子彈時間的光圈：沿用紅袖弱點圈，外圈隨剩餘時間縮小、青綠轉紅；內圈就是命中範圍。
        if (now?.stage === 'counter') {
          // [舊代碼備查 2026-12-04] 外圈用整招剩餘時間 now.realLeftMs / counterRealMs，六個圈一起縮。改成各自離抵達還剩多少。
          drawWeakPoint(top, t, paradeFlight(i, now.progress).life, 0, 1, paradeHitRadius(t.size, touch), this.realMs);
        }
        return;
      }
      // 射落：圖往上一彈、放大 35%、染橘後淡出（260 ms），同時噴紙片。
      const burst = this.paradeBursts.find((b) => b.i === i);
      const bAge = burst ? (this.realMs - burst.at) / 260 : 1;
      if (burst && bAge < 1) {
        const k = 1 + 0.35 * bAge;
        sprite.setVisible(true).setAlpha(1 - bAge).setTint(0xffb36b).setPosition(burst.x, burst.y - 24 * bAge)
          .setDisplaySize(burst.size * ratio * k, burst.size * k);
        return;
      }
      // 漏網：往畫面中央撞過來，越後面放大越快，撞到後淡出。
      const item = this.paradeCrashes.find((c) => c.i === i);
      const crashAge = item ? (this.realMs - item.at) / paradeCrash.durationMs : 1;
      if (item && crashAge < 1) {
        const f = paradeCrashFrame(crashAge);
        const pull = Math.min(1, crashAge * 1.2);
        sprite.setVisible(true).clearTint().setAlpha(f.alpha)
          .setPosition(item.x + (W / 2 - item.x) * pull, item.y + (H * 0.55 - item.y) * pull)
          .setDisplaySize(item.size * ratio * f.scale, item.size * f.scale);
        return;
      }
      sprite.setVisible(false);
    });
    for (const b of this.paradeBursts) drawRibbonShatter(top, { x: b.x, y: b.y, r: b.size * 0.5, at: b.at }, this.realMs);
    if (!now) return;
    const vignette = now.stage === 'counter' ? 1 : now.stage === 'summon' ? now.progress * 0.6 : 0;
    drawRedVignette(fx, vignette, W, H);
    if (now.stage !== 'counter') { this.hideRibbonCountdown(); return; }
    const left = now.realLeftMs / 1000;
    const beat = 1 - (left % 1);
    const down = this.paradeShot.filter(Boolean).length;
    this.ribbonCountdown.setVisible(true).setText(left.toFixed(1))
      .setScale(1 + Math.max(0, 0.25 - beat) * 1.2)
      .setColor(left < 0.7 ? '#ff8a8a' : '#ffe9b0');
    this.ribbonCountdownLabel.setVisible(true).setText('射落迎親隊 ' + down + ' / ' + paradeLayout.length);
  }

  /** 收起子彈時間的倒數大字與小標。 */
  private hideRibbonCountdown() {
    this.ribbonCountdown.setVisible(false);
    this.ribbonCountdownLabel.setVisible(false);
  }

  /** 弱點圈判定半徑：觸控瞄準比滑鼠粗，所以觸控模式放大。 */
  private ribbonRadius() {
    return document.body.classList.contains('screen-controls') ? 66 : 50;
  }

  /** 擊破紅袖（打滿弱點或大招震碎）：碎片演出、新娘踉蹌、給較長的破綻。 */
  // [舊代碼備查 2026-12-03] private shatterRibbon(text: string) {
  // 多帶 source 參數：射破與五行陣震碎在結算分開記（docs/22 第二輪第 3 點），只有射破計入技能點。
  private shatterRibbon(text: string, source: 'ribbon' | 'ultRibbon') {
    const cuff = this.ribbonCuff();
    // [舊代碼備查 2026-12-03] if (cuff) this.ribbonShatter = { ...cuff, at: this.timeMs };
    // 換掉原因：畫面改回紅綢後，看得到的綢頭只有 r × ribbonHeadScale 寬，碎片範圍跟著縮，才會從紅綢上炸開。
    if (cuff) this.ribbonShatter = { ...cuff, r: cuff.r * ribbonHeadScale, at: this.timeMs };
    this.hideRibbonCountdown();
    cancelMove(this.script, this.timeMs, scriptTiming.ribbonKnockbackRecoveryMs);
    // [舊代碼備查 2026-12-03] this.stats.interrupts++;
    countInterrupt(this.stats, source);
    this.recoilUntil = this.timeMs + 520;
    this.triggerBrideMotion(-0.7);
    this.showAccent('擊破！');
    this.spawnComicSfx(cuff?.x ?? 640, (cuff?.y ?? 360) - 40, text, '#82f9d1', -8, 40);
    this.shake('unveil');
    this.hitStop(hitStopMs.interrupt);
    this.sfx.play('interrupt');
  }

  private classifyAim(x: number, y: number): AimTarget {
    // 百鬼迎親：目標擋在所有東西前面，最先判定。判定半徑 = 顯示大小 × 0.4（觸控 × 0.5），最小 26 px。
    if (this.script.move === 'rage') {
      const touch = document.body.classList.contains('screen-controls');
      for (let i = 0; i < paradeLayout.length; i++) {
        const t = this.paradeTarget(i);
        const r = t && paradeHitRadius(t.size, touch);
        if (t && r && inEllipse(x, y, t.x, t.y, r, r)) return 'parade';
      }
    }
    // [舊代碼備查 2026-12-03] const ribbonRadius = document.body.classList.contains('screen-controls') ? 58 : 47;
    const ribbon = this.ribbonTarget();
    const ribbonRadius = this.ribbonRadius();
    if (ribbon && inEllipse(x, y, ribbon.x, ribbon.y, ribbonRadius, ribbonRadius)) return 'ribbon';
    // 巨大的紅綢擋在新娘前面：打在綢頭上但沒打中弱點算「無效」，不會穿過去打到新娘。
    const cuff = this.ribbonCuff();
    // [舊代碼備查 2026-12-03] if (cuff && cuff.r > 60 && inEllipse(x, y, cuff.x, cuff.y, cuff.r * 1.05, cuff.r * 0.9)) return 'blocked';
    // 換掉原因：舊擋板對應袖口正面（約 560 × 480 px），換成紅綢後畫面上看不到那麼大的東西，打空白處卻顯示「無效」會讓人困惑。
    // 改成綢頭附近的圓（半徑 r × ribbonShieldScale，子彈時間約 110–130 px），蓋得住弱點圈圓心繞行的範圍（最遠約 74 px）。
    const shield = cuff ? cuff.r * ribbonShieldScale : 0;
    if (cuff && shield > 60 && inEllipse(x, y, cuff.x, cuff.y, shield, shield)) return 'blocked';
    if (this.script.move === 'charge') {
      const bell = this.bellPoint(this.chargePoseTime());
      if (this.timeMs < this.script.moveAt && inEllipse(x, y, bell.x, bell.y, 40, 40)) return 'bell';
      return this.hitsBride(x, y) ? 'blocked' : 'none';
    }
    // [舊代碼備查 2026-12-04] 只判 this.orb 一盞：if (this.orb) { radius = lanternRadius(...); if (inEllipse(...)) return 'lantern'; }
    // EN-02 後場上可能同時有紅燈、白燈、兩盞小燈，統一交給 lanternHitAt。
    if (this.lanternHitAt(x, y)) return 'lantern';
    if (this.boss.seal > 0 && inEllipse(x, y, this.seal.x, this.seal.y, 25, 36)) return 'veil';
    if (this.boss.seal === 0 && inEllipse(x, y, this.core.x, this.core.y, 35, 32)) return 'core';
    return this.hitsBride(x, y) ? 'body' : 'none';
  }

  /** 切換目前選用的符種。選元素符時順便記下來，之後輕點換符鈕就能從鎮魂符直接切回它。 */
  private setElement(el: TalismanElement) {
    if (this.mode !== 'fight' || this.activeElement === el) return;
    if (el !== 'basic') this.lastElemental = el;
    this.activeElement = el;
    this.showAccent(`切換${TALISMAN_SPECS[el].label}`);
    this.sfx.play('wardRecharge');
  }

  /** 觸控輕點換符鈕：用元素符時回鎮魂符，用鎮魂符時切到上一次用的元素符。 */
  private toggleElement() {
    this.setElement(toggleTarget(this.activeElement, this.lastElemental));
  }

  /** 鍵盤 Q：鎮魂符 → 火 → 雷 → 風 輪流。 */
  private cycleElement() {
    // [舊代碼備查 2026-12-04] 舊版只在火、雷、風三種之間輪流。
    this.setElement(cycleTarget(this.activeElement));
  }

  /** 目前這一張實際會擲出的符（咒力不夠付元素符時是鎮魂符）。擲符、HUD、準星圓點共用。 */
  private nextThrow() {
    return resolveThrow(this.activeElement, this.spirit, (element) => TALISMAN_SPECS[element].spiritCost);
  }

  private tryStartUltimate() {
    if (this.mode !== 'fight' || this.gesture.active || this.defeatAnimating) return;
    const def = ULTIMATE_REGISTRY[this.selectedUltId];
    if (this.spirit < def.spiritCost) {
      this.showAccent(`咒力不足 ${def.spiritCost}`);
      return;
    }
    this.controls.reset();
    startBulletTimeGesture(this.gesture, this.selectedUltId, this.realMs);
    this.input.setDefaultCursor('crosshair');
    this.showAccent('子彈時間・一筆連陣!');
    this.sfx.play('phaseTurn');
  }

  private handleGestureStroke(x: number, y: number) {
    const res = advanceGestureAt(this.gesture, x, y);
    if (res === 'hit') {
      this.sfx.play('bellHit', 1 + this.gesture.connectedCount * 0.14);
      this.spark(x, y, gold, 180);
    } else if (res === 'complete') {
      this.resolveUltimate(true);
    }
  }

  private resolveUltimate(fullPower: boolean) {
    if (!this.gesture.active) return;
    const def = ULTIMATE_REGISTRY[this.gesture.ultId];
    const connected = this.gesture.connectedCount;
    this.gesture.active = false;
    this.gestureLabels.forEach((lbl) => lbl.setVisible(false));
    this.input.setDefaultCursor('none');
    if (fullPower) {
      this.spirit = Math.max(0, this.spirit - def.spiritCost);
      this.ultExplosion = { born: this.timeMs, duration: 760, fullPower: true };
      this.boss.hp = Math.max(0, this.boss.hp - def.fullDamage);
      this.feedback.number(650, 290, def.fullDamage, 'core', this.timeMs);
      this.spawnComicSfx(650, 220, `${def.name}!!`, '#facc15', -5, 42);
      // 紅袖逼近中放出大招：直接震碎紅袖，當作大招的爽快回報（2026-12-03 拍板）。
      const ribbonNow = this.ribbonNow();
      if (ribbonNow && ribbonNow.stage !== 'windup') {
        this.shatterRibbon('五行震碎紅袖!!', 'ultRibbon');
      } else if (this.script.move === 'charge' || this.script.move === 'bell' || this.script.move === 'ribbon') {
        cancelMove(this.script, this.timeMs, scriptTiming.interruptRecoveryMs);
        // [舊代碼備查 2026-12-03] this.stats.interrupts++;
        countInterrupt(this.stats, 'ult');
      }
      if (this.boss.seal > 0) {
        this.boss.seal = 0;
        this.sealBroken();
      } else {
        this.boss.coreUntil = Math.max(this.boss.coreUntil, this.timeMs + 2800);
      }
      this.recoilUntil = this.timeMs + 600;
      this.triggerBrideMotion(-0.85);
      this.shake('unveil');
      this.sfx.play('chargeBurst');
    } else if (connected >= 3) {
      this.spirit = Math.max(0, this.spirit - Math.round(def.spiritCost * 0.5));
      this.ultExplosion = { born: this.timeMs, duration: 480, fullPower: false };
      this.boss.hp = Math.max(0, this.boss.hp - def.partialDamage);
      this.feedback.number(650, 310, def.partialDamage, 'boss', this.timeMs);
      this.spawnComicSfx(650, 240, '三才震擊!', '#38bdf8', -6, 34);
      this.shake('interrupt');
      this.sfx.play('interrupt');
    } else {
      this.showAccent('結印中斷');
      this.sfx.play('blocked');
    }
  }

  /** 擲出一張符：在發射當下用準星位置判定打到什麼，再分派各自的效果。 */
  private fire() {
    // [舊代碼備查 2026-12-04] const element = this.spirit >= chosenSpec.spiritCost ? this.activeElement : 'basic';
    // 判斷集中到 talismanChoice.ts 的 resolveThrow，HUD 與準星圓點共用同一套規則。
    const { element } = this.nextThrow();
    const spec = TALISMAN_SPECS[element];
    if (spec.spiritCost > 0) this.spirit = Math.max(0, this.spirit - spec.spiritCost);

    this.nextShot = this.realMs + spec.cooldownMs;
    const { x, y } = this.aim;
    const from = this.throwOrigin(1);
    this.shotTrail = { x, y, fromX: from.x, fromY: from.y, until: this.timeMs + 106 };
    this.flyingTalismans.push({
      fromX: from.x, fromY: from.y, toX: x, toY: y, born: this.timeMs,
      duration: element === 'wind' ? 115 : 145, element, spinSign: Math.random() > 0.5 ? 1 : -1,
    });
    this.elementalBursts.push({ x, y, born: this.timeMs + 75, duration: 240, element });

    const bfRadius = element === 'wind' ? 42 : 28;
    for (let i = this.butterflies.length - 1; i >= 0; i--) {
      const bf = this.butterflies[i];
      if (inEllipse(x, y, bf.x, bf.y, bfRadius, bfRadius)) {
        this.butterflies.splice(i, 1);
        // [舊代碼備查 2026-12-03] this.ward.energy = Math.min(32, this.ward.energy + 12);
        // [舊代碼備查 2026-12-03] this.feedback.number(x, y, 12, 'ward', this.timeMs);
        // ME-02 第 2 題（H1）：紙蝶改回氣血 +6，不再回護身符。護身符只靠格擋經濟運作，回血來源才有意義。
        this.heal(healTuning.butterfly, x, y);
        this.spirit = Math.min(100, this.spirit + 8);
        this.spark(x, y, teal, 200);
        this.sfx.play('wardRecharge');
        this.sfx.play('throw');
        return;
      }
    }

    const target = this.classifyAim(x, y);
    if (target !== 'none' && target !== 'blocked') this.aimHit = { x, y, until: this.timeMs + 115 };

    if (target === 'ribbon') {
      this.ribbonHits++;
      this.spark(x, y, spec.color, 160);
      this.sfx.play('ribbonHit', (430 + 150 * this.ribbonHits) / 430);
      // [舊代碼備查 2026-12-03] 舊版打 2 下就 cancelMove + 「擊退！」「退散!!」，沒有碎裂演出。
      // 新版需要 ribbonTiming.breakHits（3）下，擊破時給碎片、頓幀與咒力，獎勵冒險去打。
      if (this.ribbonHits >= ribbonTiming.breakHits) {
        this.spirit = Math.min(100, this.spirit + 12);
        // ME-02 第 2 題（H1）：冒險射破紅袖回氣血 +10。只有射擊打破才回，大招震碎不回（docs/23 差異 13）。
        const cuff = this.ribbonCuff();
        this.heal(healTuning.ribbonShatter, cuff?.x ?? x, (cuff?.y ?? y) + 40);
        this.shatterRibbon('紅袖破!!', 'ribbon');
      }
    } else if (target === 'bell') {
      const bell = this.bellPoint(this.chargePoseTime());
      this.bellHits += spec.breakHits;
      if (this.bellHits >= this.breakHits) this.stopCast(bell.x, bell.y);
      else {
        this.spark(bell.x, bell.y, spec.color, 175);
        this.sfx.play('bellHit', (650 + this.bellHits * 86) / 650);
      }
    } else if (target === 'blocked') {
      this.spark(x, y, 0x736187);
      this.showAccent('無效');
      this.sfx.play('blocked');
    } else if (target === 'lantern') {
      // [舊代碼備查 2026-12-04] 舊版只有一盞燈：if (this.isWhiteLantern) { 反咒 } else { 碎裂、orb = undefined、咒力 +8 }。
      // EN-02：先找出打中的是哪一盞，白燈反咒、紅燈分裂、小燈碎裂。
      const which = this.lanternHitAt(x, y);
      if (which?.kind === 'white') {
        if (!this.whitePunished) {
          this.whitePunished = true;
          const backfire = whiteLanternBackfire(this.playerHp);
          this.loseHp(backfire.taken);
          if (backfire.counted) this.stats.hits++;
          this.feedback.number(x, y, backfire.taken, 'player', this.timeMs);
          this.showAccent('白燈反咒！');
          this.sfx.play('hurt');
          this.shake('hurt');
        }
        this.spark(x, y, 0xe0f2fe, 260);
      } else if (which?.kind === 'red' && this.orb) {
        // 射中大紅燈：碎裂演出照舊、咒力 +8 當下就給（射中就有回報），同時裂出兩盞小燈往左右散開。
        const progress = Math.min(1, (this.timeMs - this.orb.born) / this.orb.duration);
        this.lanternBurst = { x: this.orb.x, y: this.orb.y, at: this.timeMs };
        this.shards = splitLantern(this.orb, progress, this.boss.phase, this.timeMs, W);
        this.orb = undefined;
        this.spirit = Math.min(100, this.spirit + 8);
        this.spark(x, y, spec.color, 235);
        this.showAccent('燈裂了！');
        this.sfx.play('lanternBreak');
      } else if (which?.kind === 'shard') {
        const shard = this.shards[which.index];
        this.shardBursts.push({ x: shard.orb.x, y: shard.orb.y, at: this.timeMs });
        this.shards.splice(which.index, 1);
        this.spark(x, y, spec.color, 180);
        this.sfx.play('lanternBreak', 1.35);
      }
      // [舊代碼備查 2026-12-04] 舊版單燈的完整處理（白燈反咒的寫法已搬到上面的 which.kind === 'white'）：
      // if (this.isWhiteLantern) {
      // // [舊代碼備查 2026-12-03] 舊版射中白燈：lanternBurst + orb = undefined + isWhiteLantern = false（燈直接消失），
      // //   playerHp − 8 但不算受擊。等於花 8 血就能把燈清掉，「勿射」沒有真正的代價。
      // // ME-02 第 4 題：燈不消失、照樣飛來；一顆燈只罰一次（避免按住連射被連扣），並算受擊。
      // if (!this.whiteLanternPunished) {
      // this.whiteLanternPunished = true;
      // const backfire = whiteLanternBackfire(this.playerHp);
      // this.loseHp(backfire.taken);
      // if (backfire.counted) this.stats.hits++;
      // this.feedback.number(x, y, backfire.taken, 'player', this.timeMs);
      // this.showAccent('白燈反咒！');
      // this.sfx.play('hurt');
      // this.shake('hurt');
      // }
      // this.spark(x, y, 0xe0f2fe, 260);
      // } else {
      // this.lanternBurst = { x: this.orb.x, y: this.orb.y, at: this.timeMs };
      // this.orb = undefined;
      // this.spirit = Math.min(100, this.spirit + 8);
      // this.spark(x, y, spec.color, 235);
      // this.sfx.play('lanternBreak');
      // }
    } else if (target === 'parade') {
      // 射落最近的一個（同一點可能疊到兩個時只打掉一個）。
      let best = -1;
      let bestD = Infinity;
      paradeLayout.forEach((_, i) => {
        const t = this.paradeTarget(i);
        if (!t) return;
        const d = Math.hypot(t.x - x, t.y - y);
        if (d < bestD) { bestD = d; best = i; }
      });
      if (best >= 0) {
        const hit = this.paradeTarget(best)!;
        this.paradeBursts.push({ i: best, x: hit.x, y: hit.y, size: hit.size, at: this.realMs });
        this.paradeDown[best] = true;
        this.paradeShot[best] = true;
        this.spark(x, y, 0xffb36b, 260);
        this.sfx.play('lanternBreak');
        const left = this.paradeDown.filter((d) => !d).length;
        if (left === 0) {
          if (this.paradeShot.every(Boolean)) this.spawnComicSfx(640, 300, '百鬼退散!!', '#82f9d1', -6, 46);
          this.hitStop(hitStopMs.interrupt);
          // 全部射落就提早收招：把生效時間拉到現在，下一幀 resolveParade 結算（0 個漏網＝不扣血），不讓玩家空等慢動作跑完。
          this.script.moveAt = this.timeMs;
        }
      }
    } else if (target === 'veil') {
      const previousSeal = this.boss.seal;
      shootEnemy(this.boss, 'seal', this.timeMs);
      if (element === 'fire' && this.boss.seal > 0) shootEnemy(this.boss, 'seal', this.timeMs);
      if (element === 'fire' && this.timeMs < this.windMarkedUntil && this.boss.seal > 0) {
        shootEnemy(this.boss, 'seal', this.timeMs);
        this.windMarkedUntil = -10000;
        this.spawnComicSfx(x, y - 36, '風助火勢!!', '#fb923c', -10, 32);
      }
      this.feedback.number(x, y, previousSeal - this.boss.seal, 'veil', this.timeMs);
      if (this.boss.seal === 0) this.sealBroken();
      else this.spark(x, y, spec.color);
    } else if (target === 'core' || target === 'body') {
      if (element === 'wind') this.windMarkedUntil = this.timeMs + 4000;
      const rawDamage = shootEnemy(this.boss, target, this.timeMs);
      // [舊代碼備查 2026-12-04] let finalDamage = element === 'basic' ? Math.round(rawDamage * 0.72) : rawDamage;
      // 鎮魂符改為全額傷害：它是基礎符，「基礎」體現在沒有特殊效果，不再另外打七折二。
      let finalDamage = rawDamage;
      if (element === 'fire' && this.timeMs < this.windMarkedUntil && rawDamage > 0) {
        finalDamage = Math.round(rawDamage * 1.6);
        this.windMarkedUntil = -10000;
        this.spawnComicSfx(x + 40, y - 34, '風助火勢!!', '#fb923c', -8, 32);
      }
      const diff = finalDamage - rawDamage;
      if (diff !== 0) this.boss.hp = Phaser.Math.Clamp(this.boss.hp - diff, 0, tuning.maxBossHp);
      if (finalDamage > 0) {
        this.feedback.number(x, y, finalDamage, target === 'core' ? 'core' : 'boss', this.timeMs);
        if (target === 'body') this.reactToAim(x, y);
        else this.soulHitAt = this.timeMs;
      }
      if (target === 'body' && fanService) this.chestHit(x, y);
      this.spark(x, y, target === 'core' ? teal : spec.color);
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
      this.speak('你這淫賊！', 'retort');
    }
  }

  private speak(line: string, voice: 'entry' | 'retort' | 'turn') {
    this.tauntDuration = Math.max(1250, (this.music.speak(voice) ?? 0) * 1000);
    this.taunt.setText(line);
    this.tauntStarted = this.timeMs;
  }

  private drawTaunt() {
    const age = this.timeMs - this.tauntStarted;
    this.taunt.setVisible(age >= 0 && age < this.tauntDuration);
    if (!this.taunt.visible) return;
    const bounce = Math.sin(Math.min(1, age / 460) * Math.PI * 2) * Math.max(0, 1 - age / 460);
    const rightSide = this.bossSprite.x < W * 0.57;
    const distance = (rightSide ? 1 : -1) * (116 + this.taunt.width / 2);
    const x = Phaser.Math.Clamp(this.bossSprite.x + distance, this.taunt.width / 2 + 20, W - this.taunt.width / 2 - 20);
    this.taunt.setPosition(x + bounce * 9, Math.max(125, this.seal.y + 24 - age * 0.014))
      .setScale(0.90 + bounce * 0.26).setRotation((rightSide ? -0.14 : 0.14) + bounce * 0.13)
      .setAlpha(Math.min(1, (1250 - age) / 245));
  }

  /**
   * 打中胸部（EN-01）：每次都晃；魂印沒露出時累計惹怒，觸發後排隊等空檔放百鬼迎親。
   * 晃動方向：從命中點往外推、再往下壓一點（像被戳到），速度單位是網格座標／秒。
   */
  private chestHit(x: number, y: number) {
    const { inside, p } = this.hitsChest(x, y);
    if (!inside) return;
    const zone = this.boss.seal > 0 ? { x: 283, y: 206 } : { x: 296, y: 182 };
    const dx = p.x - zone.x;
    const dy = p.y - zone.y;
    const len = Math.hypot(dx, dy) || 1;
    this.jiggle.impulse((-dx / len) * 120, 260 + (-dy / len) * 80);
    const result = this.rageMeter.hit(this.timeMs, this.boss.phase, this.boss.seal === 0);
    if (result === 'trigger') {
      this.rageQueued = true;
      this.showAccent('……！');
    }
  }

  /**
   * 百鬼迎親生效：子彈時間結束時還沒射落的目標，每個扣 paradeTiming.missDamage 氣血。
   * 暫定不能格擋（是否經過護身符移交 ME-04），所以不走 damage()，直接扣氣血並播受擊演出。
   */
  private resolveParade() {
    // 正常情況每個目標都已在自己的抵達時間撞上或被射落；這裡只是保險：還留在場上的照樣撞過來。
    paradeLayout.forEach((_, i) => { if (!this.paradeDown[i]) this.paradeCrashIn(i); });
    this.rageFadeAt = this.timeMs;
    this.hideRibbonCountdown();
  }

  /**
   * 第 i 個目標抵達鏡頭前：離場並開始撞鏡頭演出，撞到那一刻（paradeCrash.impactAt）才由 drawParade 呼叫 paradeImpact 扣血。
   * [舊代碼備查 2026-12-04] 舊版在 resolveParade 一次扣「漏網數 × 8」，所有漏網目標一起撞。改成逐一抵達、逐一扣。
   */
  private paradeCrashIn(i: number) {
    this.paradeDown[i] = true;
    this.paradeCrashes.push({ i, ...paradeTargetAt(i, 'counter', 1, this.timeMs), at: this.realMs, applied: false });
  }

  /** 一個漏網目標撞到鏡頭：扣 paradeTiming.missDamage，紅閃＋震動。受擊次數整招只算一次。 */
  private paradeImpact() {
    this.paradeMissed++;
    const amount = paradeTiming.missDamage;
    if (this.paradeMissed === 1) this.stats.hits++;
    this.loseHp(amount);
    this.feedback.number(W * 0.34, H * 0.78, amount, 'player', this.timeMs);
    this.ribbonFailAt = this.timeMs;
    this.showAccent(this.paradeMissed >= 4 ? '迎親隊撞上了！' : '漏了 ' + this.paradeMissed + ' 個！');
    this.shake(this.paradeMissed >= 3 ? 'heavy' : 'hurt');
    this.sfx.play('hurt');
  }

  /**
   * 怒喝立繪：百鬼迎親期間由站姿交叉淡入（250 ms），結束後 300 ms 淡出。
   * 淡入淡出公式沿用鈴擊姿勢：上層透明度 = t，下層 = 1 − max(0, 2t − 1)²，重疊時人物不會變淡。
   */
  private updateRagePose() {
    const rage = this.rageSprite;
    if (!rage) return;
    let t = 0;
    if (this.script.move === 'rage') {
      const elapsed = this.timeMs - (this.script.moveAt - moveTable.rage.lead[this.boss.phase]);
      t = Math.min(1, Math.max(0, elapsed / 250));
    } else if (this.timeMs - this.rageFadeAt < 300) {
      t = 1 - (this.timeMs - this.rageFadeAt) / 300;
    }
    if (t <= 0 || this.defeatAnimating) {
      if (rage.visible) {
        rage.setVisible(false);
        if (!this.defeatAnimating) this.bossSprite.setAlpha(1);
      }
      return;
    }
    const { x, y, rotation } = this.bossSprite;
    rage.setVisible(true).setPosition(x, y).setRotation(rotation).setDisplaySize(327.68, 491.52).setAlpha(t);
    const fade = Math.max(0, 2 * t - 1);
    this.bossSprite.setAlpha(1 - fade * fade);
  }

  /** 場上還有任何燈（大紅燈、白燈、小燈）在飛嗎？有的話 Boss 不出下一招，避免疊招。 */
  private lanternBusy() {
    return !!this.orb || !!this.whiteOrb || this.shards.length > 0;
  }

  /**
   * 準心下是哪一盞燈。小燈最小、最急，優先判；紅白重疊時算紅燈（對玩家有利，不會因為疊到就誤射白燈）。
   * 判定範圍沿用舊版：橢圓、半徑至少 21 × 23 px。
   */
  private lanternHitAt(x: number, y: number):
    { kind: 'red' } | { kind: 'white' } | { kind: 'shard'; index: number } | undefined {
    const hits = (o: Orb, r: number) => inEllipse(x, y, o.x, o.y, Math.max(21, r), Math.max(23, r * 1.12));
    for (let i = this.shards.length - 1; i >= 0; i--) {
      if (hits(this.shards[i].orb, shardRadius(this.shards[i], this.timeMs))) return { kind: 'shard', index: i };
    }
    if (this.orb && hits(this.orb, lanternRadius(this.orb, this.timeMs))) return { kind: 'red' };
    if (this.whiteOrb && hits(this.whiteOrb, lanternRadius(this.whiteOrb, this.timeMs))) return { kind: 'white' };
    return undefined;
  }

  /** 畫 EN-02 的白燈與分裂小燈（大紅燈仍由 drawLantern 畫）。 */
  private drawLanternVolley(fx: Phaser.GameObjects.Graphics) {
    const done = drawLantern(fx, this.whiteSprite, {
      orb: this.whiteOrb, arrival: this.whiteArrival, white: true,
      contact: this.lastContactKind === 'white' ? this.guardContact : undefined,
      timeMs: this.timeMs, realMs: this.realMs, width: W, height: H,
    });
    if (done.arrival) this.whiteArrival = undefined;
    // 白燈外加一圈冷白描邊（沿用舊版白燈的提示圈），遠看也分得出紅白。
    if (this.whiteOrb) {
      const r = lanternRadius(this.whiteOrb, this.timeMs);
      fx.lineStyle(3, 0xe0f2fe, 0.9).strokeCircle(this.whiteOrb.x, this.whiteOrb.y, r * 1.15);
    }
    this.shardSprites.forEach((sprite, i) => {
      const shard = this.shards[i];
      if (!shard) { sprite.setVisible(false); return; }
      const r = shardRadius(shard, this.timeMs);
      fx.fillStyle(0xb5353a, 0.18).fillCircle(shard.orb.x, shard.orb.y, r * 1.5);
      sprite.setVisible(true).setAlpha(1).setPosition(shard.orb.x, shard.orb.y).setDisplaySize(r * 3, r * 3)
        .setRotation(Math.sin(this.timeMs / 90 + i * 2) * 0.2);
    });
    this.shardBursts = this.shardBursts.filter((b) => drawLanternBurst(fx, b, this.timeMs, lanternTuning.shardScale));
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
    if (!this.hintCoreShown) {
      this.hintCoreShown = true;
      this.spawnComicSfx(650, 175, '紅蓋頭已破・瞄準玉佩靈核!', '#82f9d1', 0, 26);
    }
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
      // [舊代碼備查 2026-12-03] 舊版子彈時間時顯示「擊退 n/2 · x.x 秒」小字；新版倒數改由畫面上方的大字負責，這裡只在逼近前提示。
      : move === 'ribbon' ? this.ribbonTarget() ? '' : '紅袖逼近'
      : move === 'charge' ? (this.curseCasting ? '終極詛咒 · ' : '') + '破咒 ' + this.bellHits + '/' + this.breakHits + ' · ' + (Math.max(0, moveAt - this.timeMs) / 1000).toFixed(1) + ' 秒'
      : this.boss.seal === 0 ? '魂印 · ' + Math.ceil((this.boss.coreUntil - this.timeMs) / 1000) + ' 秒' : '';
    this.cue.setVisible(!!cue);
    if (cue) this.cue.setText(cue).setPosition(this.bossSprite.x + 186, this.seal.y + (this.ribbonTarget() ? 28 : 109));
  }

  // [舊代碼備查 2026-12-03] 第一批版本：bellScreenPoint(frame) 只在蓋頭版用 bellArtPoint(frame)（站姿 → 抬鈴 → 終點），
  //   揭面固定用 anchor(-136, -373)；updateBellPose() 用兩張固定圖層交叉淡入。
  //   換掉原因：第二批補齊中段、收鈴與揭面三張，改為分段關鍵影格，兩種造型各用各的鈴位（揭面版中段比蓋頭版低）。

  /** 鈴在畫面上的位置：跟著目前關鍵影格內插；沒有在畫姿勢圖時（素材缺、立繪被骨架取代）用站姿的鈴位。 */
  private bellScreenPoint() {
    const pose = this.bellBlend;
    if (!pose || !pose.drawn) return this.boss.seal > 0 ? this.anchor(-122, -279) : this.anchor(-136, -373);
    const art = bellPosePoint(pose.variant, pose.blend);
    // 原圖 1024 × 1536，顯示時縮成 0.32 倍，原點在腳底中央（origin 0.5, 1）。
    return this.anchor((art.x - 512) * 0.32, (art.y - 1536) * 0.32);
  }

  /**
   * 鈴擊縮圈：停住時一圈最大的淡金圈「預告」，下扣 400 ms 內縮到鈴身，縮到底就是命中。
   * 進入精準窗（最後 perfectGuardMs，250 ms）換成青綠色並加粗——看到變色就按，就是精準格擋。
   * 內圈固定大小，標出「縮到哪裡算到底」。
   */
  private drawBellRing(fx: Phaser.GameObjects.Graphics, frame: BellStrikeFrame) {
    const bell = this.bellScreenPoint();
    const inner = 24;
    const radius = inner + frame.ring * 96;
    const color = frame.perfect ? teal : gold;
    const appear = frame.stage === 'raise' ? frame.raise : 1;
    fx.lineStyle(2, color, 0.55 * appear).strokeCircle(bell.x, bell.y, inner);
    // [舊代碼備查 2026-12-03] 舊版停住段畫「輕輕呼吸的淡金大圈」（透明度 0.35 + 0.15 × sin(t/90)），只有下扣段才畫實線縮圈。
    // 換掉原因：縮圈改成從停住就開始縮（bellStrike.ts），停住段也要是清楚的實線，玩家才看得出它在倒數。
    // 抬鈴段圈還沒開始縮，維持細線淡入；停住與下扣都畫實線，下扣段再加粗，提示「快到了」。
    if (frame.stage === 'raise') {
      fx.lineStyle(2, gold, 0.6 * appear).strokeCircle(bell.x, bell.y, radius);
    } else {
      fx.lineStyle(frame.perfect ? 5 : frame.stage === 'down' ? 3.5 : 2.5, color, 0.95).strokeCircle(bell.x, bell.y, radius);
    }
  }

  /**
   * 鈴擊姿勢（每格呼叫一次）：
   * 出招中 站姿 → 抬鈴 → 停住 → 中段 → 終點（命中）；命中後 300 ms 終點 → 收鈴 → 站姿（揭面版終點 → 站姿）。
   * 畫法：兩個圖層，下層貼 from、上層貼 to。上層透明度 = t；下層前半段全不透明、後半段以 1 − (2t − 1)² 讓出，
   * 身體重疊處的合成不透明度維持在約 90% 以上，又不會在結尾留下舊手臂。
   * 姿勢圖層顯示時把新娘本體設為全透明（由圖層代替），結束時還原。
   */
  private updateBellPose() {
    const remaining = this.script.moveAt - this.timeMs;
    this.bellFrame = this.script.move === 'bell' ? bellStrikeFrame(this.boss.phase, remaining) : undefined;
    const variant: BellVariant = this.boss.seal > 0 ? 'veiled' : 'unveiled';
    const blend = this.bellFrame
      ? bellStrikeBlend(this.bellFrame, remaining)
      : bellRecoverBlend(this.timeMs - this.bellRecoverAt, variant);
    const keys = this.bellPoseTextures[variant];
    const fromKey = blend && keys[blend.from];
    const toKey = blend && keys[blend.to];
    const ready = !!blend && !!fromKey && !!toKey && this.textures.exists(fromKey) && this.textures.exists(toKey)
      && this.bellPoses.length === 2 && this.bossSprite.visible && !this.defeatAnimating;
    this.bellBlend = blend ? { variant, blend, drawn: ready } : undefined;
    if (!ready) {
      if (this.bellPoses.some((img) => img.visible)) {
        this.bellPoses.forEach((img) => img.setVisible(false));
        if (!this.defeatAnimating) this.bossSprite.setAlpha(1);
      }
      return;
    }
    const [bottom, top] = this.bellPoses;
    const { x, y, rotation } = this.bossSprite;
    bottom.setTexture(fromKey!);
    top.setTexture(toKey!);
    for (const img of this.bellPoses) img.setPosition(x, y).setRotation(rotation).setDisplaySize(327.68, 491.52).setVisible(true);
    top.setAlpha(blend!.t);
    // [舊代碼備查 2026-12-03] bottom.setAlpha(1 - t²)：收招後段（t≈0.8）兩層都半透明，暗背景上整個新娘看起來變淡。
    // 改成下層前半段維持全不透明，後半段才以 1 − (2t − 1)² 讓出：t = 0.78 時合成不透明度約 93%（舊算法約 87%）。
    const fade = Math.max(0, 2 * blend!.t - 1);
    bottom.setAlpha(blend!.from === blend!.to ? 1 : 1 - fade * fade);
    this.bossSprite.setAlpha(0);
  }

  private spark(x: number, y: number, color: number, duration = 108) {
    this.impact = { x, y, color, until: this.timeMs + duration };
  }

  /** 目前難度模式的氣血上限。 */
  private maxHp() {
    return difficultyModes[this.difficulty].maxPlayerHp;
  }

  /** 回氣血（紙蝶、射破紅袖），不超過模式上限，並在 (x, y) 跳綠色「氣血 +N」。滿血時不跳字。 */
  private heal(amount: number, x: number, y: number) {
    const before = this.playerHp;
    this.playerHp = healPlayer(this.playerHp, amount, this.maxHp());
    if (this.playerHp > before) this.feedback.number(x, y, this.playerHp - before, 'heal', this.timeMs);
  }

  /** 扣氣血。開發用無敵觀察開著時最低停在 1，戰鬥不會結束。 */
  private loseHp(amount: number) {
    this.playerHp = Math.max(this.godMode ? 1 : 0, this.playerHp - amount);
  }

  // [舊代碼備查 2026-12-03] 舊版 damage() 開頭：
  //   const rawGuard = guardQuality(...);
  //   const guard = source === 'ribbon' && rawGuard === 'perfect' ? 'normal' : rawGuard;
  //   const guardFactor = source === 'ribbon' ? ribbonTiming.guardFactor : undefined;
  //   if (guard !== 'none') { ...格擋演出、guards++、咒力 +22/+10... }
  //   const hit = resolvePlayerHit(amount, guard, this.ward, this.playerHp, this.timeMs, guardFactor);
  // 舊版「先播格擋演出、再結算」：ME-01 加入「護身符不夠付就擋不住」後，按了格擋不一定擋得住，
  // 先播「鏘！」再扣血會讓玩家誤以為擋住了。改為先結算，依結果決定播格擋、破防或受擊演出。
  /**
   * 玩家被攻擊打到：先結算（resolvePlayerHit），再依結果播回饋。
   * 結果有四種：精準格擋（全擋、回護身符）、一般格擋（付護身符）、擋不住破防、沒擋或破防中被打。
   * 紅袖過渡規則：精準視同一般（perfectAsNormal），沒有精準加成也沒有回補（docs/23 確認事項 1）。
   */
  /** 結算一次 Boss 攻擊（格擋、護身符、扣血、演出）。回傳是否擋住（2026-12-04 新增回傳值，白燈的格擋獎勵要用）。 */
  private damage(amount: number, source: GuardSource): boolean {
    const rawGuard = guardQuality(this.controls.warding, this.realMs - this.controls.guardPressedAt);
    const brokenBefore = isBroken(this.ward, this.timeMs);
    const hit = resolvePlayerHit(amount, rawGuard, this.ward, this.playerHp, this.timeMs, { perfectAsNormal: source === 'ribbon' });
    // 真的擋住了：有按格擋、不在破防中、而且護身符付得起（或精準）。
    const blocked = rawGuard !== 'none' && !brokenBefore && !hit.broke;
    if (blocked) {
      const perfect = rawGuard === 'perfect' && source !== 'ribbon';
      this.guardImpactAt = this.timeMs;
      const sword = this.swordPose(this.timeMs);
      const c = Math.cos(sword.angle);
      const s = Math.sin(sword.angle);
      const x = sword.x - 151 * c + 115 * s;
      const y = sword.y - 151 * s - 115 * c;
      this.guardContact = { x, y, at: this.realMs, source, perfect };
      this.hitStop(guardStop(perfect));
      if (source === 'charge') this.chargeBurstAt = -10000;
      this.stats.guards++;
      this.spirit = Math.min(100, this.spirit + (perfect ? 22 : 10));
      if (perfect) {
        this.stats.perfectGuards++;
        this.spawnComicSfx(x - 60, y - 40, 'メメタァ!! 咒力+22', '#82f9d1', -12, 30);
      }
      this.showAccent(perfect ? '鏘！精準格擋' : '鏘！');
      this.sfx.play(perfect ? 'perfectGuard' : 'guard');
      this.shake(perfect ? 'perfectGuard' : 'guard');
    }
    // [舊代碼備查 2026-12-03] 舊版在這裡直接 this.hitCount++，一般格擋減傷後也算受擊（附錄 A1）。
    // 改由 resolvePlayerHit 決定是否計數，規則集中在 playerHit.ts 並有單元測試。
    // [舊代碼備查 2026-12-03] if (guard === 'perfect') return;
    // 紅袖的精準現在照一般格擋付護身符，所以改用「這一擊什麼都沒付、也沒受傷」判斷精準全擋。
    if (blocked && hit.absorbed === 0 && hit.taken === 0) return true;
    if (hit.counted) this.stats.hits++;
    this.loseHp(hit.taken);
    if (hit.absorbed) this.feedback.number(W * 0.42, H * 0.74, hit.absorbed, 'ward', this.timeMs);
    if (hit.taken) this.feedback.number(W * 0.34, H * 0.78, hit.taken, 'player', this.timeMs);
    if (hit.broke) {
      // 破防：護身符付不起，劍被震開。用大字讓玩家知道「不是沒按到，是手力用完了」。
      this.spawnComicSfx(W * 0.5, H * 0.62, '破防！', '#ff8a78', -6, 44);
    } else if (hit.counted && brokenBefore && rawGuard !== 'none') {
      // 破防期間按格擋無效，提示原因，避免玩家以為輸入沒吃到。
      this.showAccent('破防中・擋不住');
    }
    // [舊代碼備查 2026-12-03] if (guard === 'none' && source === 'ribbon') / if (guard === 'none') { ...受擊演出 }
    // 改用 hit.counted：擋不住破防、破防中被打，也都要有受擊演出。
    if (hit.counted && source === 'ribbon') {
      this.ribbonFailAt = this.timeMs;
      if (!hit.broke) this.showAccent('重傷！');
    }
    if (hit.counted) {
      this.spark(W / 2, H * 0.72, 0xf08266, 230);
      const heavy = amount >= moveTable.charge.damage || hit.broke;
      this.shake(heavy ? 'heavy' : 'hurt');
      if (heavy) this.hitStop(hitStopMs.heavyHit);
    }
    // [舊代碼備查 2026-12-03] this.sfx.play(this.ward.energy > 0 ? 'hurtWard' : 'hurt');
    // 舊版依「護身符還有沒有」選音效；現在沒格擋不經過護身符，改依這一擊有沒有傷到氣血。
    this.sfx.play(hit.counted ? 'hurt' : 'hurtWard');
    return blocked;
  }

  /**
   * Boss 出招：排程（何時出哪一招）交給 bossScript.ts，這裡只負責每招開始與生效時的演出和傷害。
   * [舊代碼備查 2026-12-03] 舊版用三元運算式寫死前搖：
   *   const lead = move === 'charge' ? this.chargeMs : move === 'bell' ? (phase === 1 ? 1600 : 1200) : move === 'ribbon' ? 950 : 720;
   * 換成 moveTable 後，新增招式或調數值只改表，不必改這個函式。
   */
  private attack() {
    const phase = this.boss.phase;
    // 惹怒已觸發：等到空檔、場上沒有紅魂燈時插隊出百鬼迎親，不等出招間隔。
    if (this.rageQueued && !this.lanternBusy() && interjectMove(this.script, 'rage', phase, this.timeMs)) {
      this.rageQueued = false;
      this.paradeDown = paradeLayout.map(() => false);
      this.paradeShot = paradeLayout.map(() => false);
      this.paradeMissed = 0;
      // 不走 speak()：speak 會播既有的語音檔，台詞對不上。這裡只顯示文字泡泡。
      this.tauntDuration = 1700;
      this.taunt.setText('無禮之徒！\n迎親隊——起轎！');
      this.tauntStarted = this.timeMs;
      this.spawnComicSfx(640, 200, '百鬼迎親', '#ff8a78', -4, 52);
      this.shake('unveil');
      this.sfx.play('phaseTurn');
    }
    // 終極詛咒：門檻到了就在下一個空檔插隊，外觀與破咒操作沿用蓄力（charge），只在結算時改成拖入陰界。
    if (this.curseQueued && !this.rageQueued && !this.lanternBusy() && interjectMove(this.script, 'charge', phase, this.timeMs)) {
      this.curseQueued = false;
      this.curseUsed = true;
      this.curseCasting = true;
      this.lanternReleaseAt = this.timeMs + 720;
      this.bellHits = 0;
      this.chargeX = this.bossSprite.x;
      this.sfx.play('chargeStart');
      this.tauntDuration = 2400;
      this.taunt.setText('黃泉路上，\n陪我走一程吧。');
      this.tauntStarted = this.timeMs;
      this.spawnComicSfx(640, 200, '終極詛咒・陰界之門', '#c084fc', -4, 46);
      this.shake('unveil');
    }
    // [舊代碼備查 2026-12-04] beginNextMove(..., !!this.orb)：只看大燈。小燈和白燈還在飛時也要等，不然會跟下一招疊在一起。
    const started = beginNextMove(this.script, phase, this.timeMs, this.lanternBusy());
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
    const ribbonNow = this.ribbonNow();
    if (ribbonNow?.stage === 'counter') {
      if (!this.ribbonRush) {
        this.ribbonRush = true;
        this.ribbonTickSec = -1;
        this.sfx.play('ribbonRush');
      }
      // 倒數每過一個整數秒響一聲，越接近 0 音越高，給玩家「快來不及了」的提示。
      const sec = Math.ceil(ribbonNow.realLeftMs / 1000);
      if (sec !== this.ribbonTickSec) {
        this.ribbonTickSec = sec;
        this.sfx.play('ribbonTick', 1 + (ribbonTiming.counterRealMs / 1000 - sec) * 0.25);
      }
    }
    const due = dueMove(this.script, this.timeMs);
    if (!due) return;
    if (due === 'charge' && this.curseCasting) {
      // 終極詛咒沒被打斷：不扣血，改成把玩家拖進陰界。
      this.curseCasting = false;
      this.lanternReleaseAt = -1000;
      finishMove(this.script, phase, this.timeMs);
      this.enterNether();
      return;
    }
    if (due === 'charge') {
      this.chargeBurstAt = this.timeMs;
      this.lanternReleaseAt = -1000;
      this.showAccent('轟——！');
      this.sfx.play('chargeBurst');
      this.damage(moveTable.charge.damage, 'charge');
    }
    // [舊代碼備查 2026-12-03] 舊版生效時 this.ribbonExit = {...}; this.showAccent('唰——！');
    // 新版的生效演出（重傷紅閃或格擋火花）都在 damage() 裡依格擋結果決定。
    if (due === 'ribbon') this.hideRibbonCountdown();
    if (due === 'lantern') {
      const { x, y } = this.bellPoint(0);
      this.triggerBrideMotion(0.66);
      this.lanternToggle++;
      // [舊代碼備查 2026-12-04] this.isWhiteLantern = phase === 2 && this.lanternToggle % 2 === 0;
      // 舊版二階紅白輪流、白燈單獨出現。EN-02 改成：每盞紅燈射中都會分裂；二階 35% 機率一紅一白同時飛，白燈不再單獨出現。
      this.isWhiteLantern = false;
      this.whiteLanternPunished = false;
      const volley = rollVolley(phase);
      this.showAccent(volley === 'pair' ? '一紅一白・白燈勿射!' : '叮鈴——');
      if (volley === 'pair' && !this.hintWhiteShown) {
        this.hintWhiteShown = true;
        this.spawnComicSfx(x, y - 48, '白燈勿射・橫劍格擋!', '#e0f2fe', -5, 24);
      }
      // 一紅一白時各偏一邊落下（紅左白右），最後衝到臉上時不會疊成一團；白燈晚 160 ms 到，兩盞不同時撞。
      this.orb = { x, y, fromX: x, fromY: y, born: this.timeMs, duration: scriptTiming.lanternFlightMs[phase],
        toX: volley === 'pair' ? W / 2 - 110 : undefined };
      this.whitePunished = false;
      this.whiteOrb = volley === 'pair'
        ? { x: x + 90, y: y - 10, fromX: x + 90, fromY: y - 10, born: this.timeMs, duration: scriptTiming.lanternFlightMs[phase] + 160, toX: W / 2 + 120 }
        : undefined;
      if (phase === 2 && this.boss.hp <= tuning.maxBossHp * 0.25) {
        this.secondOrb = { x: x + 70, y: y - 16, fromX: x + 70, fromY: y - 16, born: this.timeMs, duration: scriptTiming.lanternFlightMs[phase] + 180 };
      }
      this.sfx.play('lanternRelease');
    }
    if (due === 'bell') {
      this.bellRecoverAt = this.timeMs;
      // docs/22 第二輪：下扣終點、鈴響、命中同一刻。沿用 bellHit 音色，音調壓低到 0.75 倍，和玩家射中鈴的清脆聲區別。
      this.sfx.play('bellHit', 0.75);
    }
    if (due === 'bell' || due === 'ribbon') this.damage(moveTable[due].damage, due);
    if (due === 'rage') this.resolveParade();
    finishMove(this.script, phase, this.timeMs);
  }

  /**
   * 被終極詛咒拖入陰界：收掉戰鬥介面，暫停本場景，疊上陰界倖存戰場景。
   * 進場規則（試玩假設，docs/25 待決第 2 題）：帶著目前氣血進去；咒力、護身符、首領血量都凍結不動。
   * Phaser 的 scene.launch 會把陰界場景加在場景清單最後，所以畫在喜堂上面；scene.pause 讓喜堂的 update 和輸入都停住。
   */
  private enterNether() {
    this.mode = 'nether';
    document.body.classList.add('in-nether');
    this.resetTouch();
    this.controls.reset();
    this.gesture.active = false;
    this.gestureLabels.forEach((lbl) => lbl.setVisible(false));
    showFightHud(false);
    ui.panel.hidden = true;
    this.input.setDefaultCursor('default');
    this.taunt.setVisible(false);
    this.cue.setVisible(false);
    this.sfx.play('phaseTurn');
    const entry: SurvivorEntry = {
      hp: this.playerHp,
      maxHp: this.maxHp(),
      onExit: (result) => this.leaveNether(result),
    };
    this.scene.launch('survivor', entry);
    this.scene.pause();
  }

  /**
   * 從陰界回來：活著走出門就帶著剩下的氣血回喜堂繼續打；在陰界倒下就等於這場輸了。
   * 首領趁機恢復的處罰、或走出陰界的獎勵都還沒定（docs/25 待決第 2 題），目前兩者皆無。
   */
  private leaveNether(result: { win: boolean; hp: number }) {
    this.scene.resume();
    document.body.classList.remove('in-nether');
    this.playerHp = Math.max(0, Math.min(this.maxHp(), result.hp));
    if (!result.win) {
      this.stats.timeMs = this.timeMs;
      this.mode = 'loss';
      this.showPanel('loss', '你被留在陰界', settlementText(this.stats, difficultyModes[this.difficulty].label), '重入喜堂');
      return;
    }
    this.mode = 'fight';
    showFightHud(true);
    this.input.setDefaultCursor('none');
    // 不走 speak()：speak 會播既有語音檔，台詞對不上，這裡只顯示文字泡泡（同百鬼迎親）。
    this.tauntDuration = 1800;
    this.taunt.setText('……竟走得出來？');
    this.tauntStarted = this.timeMs;
    this.shake('unveil');
  }

  private animateFire(stepMs: number) {
    const orb = this.orb;
    if (orb) {
      const t = Math.min(1, (this.timeMs - orb.born) / orb.duration);
      const path = lanternPath(orb, t, W, H);
      orb.x = path.x;
      orb.y = path.y;
      if (t === 1) {
        this.orb = undefined;
        this.isWhiteLantern = false;
        if (!this.controls.warding) this.lanternArrival = { x: orb.x, y: orb.y, at: this.timeMs };
        this.lastContactKind = 'red';
        this.damage(moveTable.lantern.damage, 'lantern');
      }
    }
    // EN-02 白燈：和紅燈一樣飛過來打 12；擋住了（含精準）額外回咒力 lanternTuning.whiteGuardSpirit。
    const white = this.whiteOrb;
    if (white) {
      const t = Math.min(1, (this.timeMs - white.born) / white.duration);
      const path = lanternPath(white, t, W, H);
      white.x = path.x;
      white.y = path.y;
      if (t === 1) {
        this.whiteOrb = undefined;
        if (!this.controls.warding) this.whiteArrival = { x: white.x, y: white.y, at: this.timeMs };
        this.lastContactKind = 'white';
        if (this.damage(moveTable.lantern.damage, 'lantern')) {
          this.spirit = Math.min(100, this.spirit + lanternTuning.whiteGuardSpirit);
          this.spawnComicSfx(white.x, white.y - 70, '擋下白燈・咒力+' + lanternTuning.whiteGuardSpirit, '#e0f2fe', 5, 24);
        }
      }
    }
    // EN-02 分裂小燈：各自沿弧線撲過來，撞到扣 lanternTuning.shardDamage，可以格擋。
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const shard = this.shards[i];
      const local = shardLocal(shard, this.timeMs);
      const p = shardPath(shard, local, H);
      shard.orb.x = p.x;
      shard.orb.y = p.y;
      if (local === 1) {
        this.shards.splice(i, 1);
        this.lastContactKind = 'shard';
        this.damage(lanternTuning.shardDamage, 'lantern');
      }
    }
    if (this.secondOrb) {
      const sOrb = this.secondOrb;
      const t2 = Math.min(1, (this.timeMs - sOrb.born) / sOrb.duration);
      const path2 = lanternPath(sOrb, t2, W, H);
      sOrb.x = W - path2.x;
      sOrb.y = path2.y;
      if (t2 === 1) {
        this.secondOrb = undefined;
        this.damage(moveTable.lantern.damage, 'lantern');
      }
    }
    if (this.boss.phase === 2) {
      this.butterflyCooldown -= stepMs;
      if (this.butterflyCooldown <= 0 && this.butterflies.length < 2) {
        this.butterflyCooldown = 6800;
        const fromLeft = Math.random() > 0.5;
        const baseY = 230 + Math.random() * 220;
        this.butterflies.push({
          x: fromLeft ? 120 : W - 120,
          y: baseY,
          baseY,
          vx: (fromLeft ? 1 : -1) * (125 + Math.random() * 45),
          phase: Math.random() * Math.PI * 2,
        });
      }
      for (let i = this.butterflies.length - 1; i >= 0; i--) {
        const bf = this.butterflies[i];
        bf.x += bf.vx * (stepMs / 1000);
        bf.y = bf.baseY + Math.sin(this.timeMs * 0.008 + bf.phase) * 26;
        if (bf.x < 80 || bf.x > W - 80) this.butterflies.splice(i, 1);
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
    if (this.defeatAnimating) {
      this.realMs += Math.min(dt, 64);
      this.timeMs += Math.min(dt, 64) * 0.25;
      this.draw(this.timeMs / 1000);
      return;
    }
    const inputStep = Math.min(dt, 64);
    // [舊代碼備查 2026-12-03] const counterTime = this.script.move === 'ribbon' && this.script.moveAt - this.timeMs <= rushMs;
    // 2026-12-04：百鬼迎親的子彈時間與紅袖共用同一套「慢動作」，倍率各自從自己的表讀。
    const counterTime = this.ribbonNow()?.stage === 'counter';
    const paradeSlow = this.paradeNow()?.stage === 'counter';
    const baseScale = this.gesture.active
      ? ULTIMATE_REGISTRY[this.gesture.ultId].bulletTimeScale
      : counterTime
        ? ribbonTiming.slowFactor
        : paradeSlow
          ? paradeTiming.slowFactor
          : 1;
    // 扇形選單開著時減速到 0.3 倍；若同時在更慢的子彈時間（紅袖 0.25、大招 0.14），取較慢的那個，
    // 開選單不會讓子彈時間反而變快。
    const timeScale = this.wheelOpen ? Math.min(baseScale, wheelTuning.slowFactor) : baseScale;
    const step = inputStep * timeScale;
    this.realMs += inputStep;
    if (this.gesture.active && this.realMs >= this.gesture.expiresAt) {
      this.resolveUltimate(false);
    }
    // [舊代碼備查 2026-12-03] if (this.guardContact && this.realMs - this.guardContact.at < guardStop(this.guardContact.perfect))
    // 頓幀原本只給格擋用，改成通用的 hitStopUntil，破咒、揭面、重擊也能共用。
    if (this.realMs < this.hitStopUntil) {
      this.draw(this.timeMs / 1000);
      this.updateHud();
      return;
    }
    this.timeMs += step;
    if (!this.gesture.active) {
      this.spirit = Math.min(100, this.spirit + 2.5 * (step / 1000));
      if (!this.hintUltShown && this.spirit >= ULTIMATE_REGISTRY[this.selectedUltId].spiritCost) {
        this.hintUltShown = true;
        this.spawnComicSfx(640, 145, '咒力已滿・按 [E] 畫五芒星大陣!', '#facc15', 0, 26);
      }
    }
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
    if (held && !warding && !this.gesture.active && !this.wheelOpen && this.realMs >= this.nextShot) this.fire();
    this.animateFire(step);
    if (this.boss.hp <= 0 || this.playerHp <= 0) {
      const win = this.playerHp > 0;
      if (win) {
        this.defeatAnimating = true;
        this.music.finish('win');
        this.gesture.active = false;
        this.gestureLabels.forEach((lbl) => lbl.setVisible(false));
        this.controls.reset();
        this.boss.seal = 0;
        // 鈴擊途中被打倒時，先收掉鈴擊姿勢圖，否則會蓋在倒下演出上面。
        this.bellPoses.forEach((img) => img.setVisible(false));
        this.bellFrame = undefined;
        this.bossSprite.setAlpha(1);
        this.bossSprite.setVisible(true).setTexture('bride-unveiled');
        this.liveRigs.forEach((rig) => rig.draw(this.bossSprite, 0, false, 0, 0));
        this.spawnComicSfx(650, 250, '陰婚破散・伏魔!!', '#facc15', -6, 44);
        this.shake('unveil');
        this.sfx.play('unveil');
        this.tweens.add({
          targets: this.bossSprite,
          y: 638,
          alpha: 0.22,
          angle: -8,
          duration: 920,
          ease: 'Cubic.Out',
          onComplete: () => {
            this.defeatAnimating = false;
            this.stats.timeMs = this.timeMs;
            this.showPanel('win', '冥婚曲終', settlementText(this.stats, difficultyModes[this.difficulty].label), '重入喜堂');
          },
        });
        return;
      }
      this.stats.timeMs = this.timeMs;
      this.showPanel('loss', '你被留在喜堂', settlementText(this.stats, difficultyModes[this.difficulty].label), '重入喜堂');
      return;
    }
    if (this.boss.phase === 1 && this.boss.hp <= tuning.maxBossHp / 2 && this.script.move === 'idle') {
      this.boss.phase = 2;
      this.orb = undefined;
      this.secondOrb = undefined;
      this.whiteOrb = undefined;
      this.shards = [];
      this.isWhiteLantern = false;
      this.interrupt = undefined;
      startTurn(this.script, this.timeMs);
      this.music.enterPhaseTwo();
      this.speak('既來了，\n就留下喝杯喜酒。', 'turn');
      this.lanternReleaseAt = -1000;
      this.sfx.play('phaseTurn');
      this.shake('unveil');
    }
    if (this.boss.phase === 2 && this.boss.hp <= tuning.maxBossHp * .25) this.music.addPressure();
    if (!this.curseQueued && shouldQueueCurse(this.boss.phase as 1 | 2, this.boss.hp, tuning.maxBossHp, this.curseUsed)) {
      this.curseQueued = true;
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
    // 胸部晃動要靠變形網格顯示：彈簧還在擺、而且不是鈴擊姿勢圖或怒喝立繪蓋在上面時，才切到網格。
    const jiggleOffset = this.jiggle.step(step);
    const bellCovering = move === 'bell' || this.timeMs - this.bellRecoverAt < 300;
    const canDeform = fanService && !bellCovering && move !== 'rage';
    const phaseTwoMotion = canDeform && this.boss.phase === 2;
    const jiggling = canDeform && this.jiggle.active();
    const chestMotion = phaseTwoMotion ? {
      x: jiggleOffset.x * 1.45 + Math.sin(t * 7) * 2.2,
      y: jiggleOffset.y * 1.45 + Math.sin(t * 10) * (move === 'ribbon' ? 5 : 3),
    } : jiggling ? jiggleOffset : undefined;
    // [舊代碼備查 2026-12-04] const drawRig = this.liveRigs.length > 0 && liveCastActive(elapsed);
    const drawRig = this.liveRigs.length > 0 && !bellCovering && move !== 'rage'
      && (liveCastActive(elapsed) || chestMotion !== undefined);
    this.bossSprite.setVisible(!drawRig);
    // [舊代碼備查 2026-12-04] rig.draw(this.bossSprite, elapsed, drawRig && index === Number(this.boss.seal === 0), blend, flinch)
    this.liveRigs.forEach((rig, index) => rig.draw(this.bossSprite, elapsed, drawRig && index === Number(this.boss.seal === 0), blend, flinch,
      chestMotion, phaseTwoMotion ? 0.5 : 0));
    this.updateBellPose();
    this.updateRagePose();
    this.draw(t);
    this.updateHud();
  }

  private updateHud() {
    const ultCost = ULTIMATE_REGISTRY[this.selectedUltId].spiritCost;
    const next = this.nextThrow();
    const spec = TALISMAN_SPECS[next.element];
    refreshHud({
      bossHp: this.boss.hp,
      playerHp: this.playerHp,
      ward: this.ward.energy,
      spirit: this.spirit,
      // 選了元素符但咒力不足時，提示玩家現在擲的是鎮魂符。
      elementBadge: next.fallback ? `📜 鎮魂符（${TALISMAN_SPECS[this.activeElement].label}咒力不足）` : spec.badge,
      phase: this.boss.phase,
      warding: this.controls.warding,
      held: this.controls.held,
      ultReady: this.spirit >= ultCost && !this.gesture.active,
      // [舊代碼備查 2026-12-04] 換符鈕原本顯示實際擲出的符（咒力不夠時是聚氣符）。
      // 換符鈕顯示「選用中」的符種，而不是實際擲出的；咒力不足時從徽章文字得知。
      element: this.activeElement,
      ultCharge: this.spirit / ultCost,
    });
  }

  /** 畫靈堂的環境光：兩盞燈籠的燭光，以及新娘身後的氣場。 */
  private drawMortuaryLights(t: number) {
    const lg = this.lightGfx.clear();
    const flicker = 0.85 + Math.sin(t * 3.7) * 0.08 + Math.sin(t * 8.3) * 0.07;
    const isP2 = this.boss.phase === 2;
    const lanternColor = isP2 ? 0xd946ef : 0xffb347;
    // [舊代碼備查 2026-12-03] for (const lx of [175, 1105]) {
    //   lg.fillStyle(lanternColor, 0.10 * flicker).fillCircle(lx, 215, 130 * flicker);
    //   lg.fillStyle(0xffe2a2, 0.15 * flicker).fillCircle(lx, 215, 52 * flicker);
    // }
    // 換掉原因：製作者反映燭光很假。實跑截圖查到三個問題：光暈在 x 175／1105，偏離背景燈籠（x 55／1226）約 120 px，
    // 變成柱子上兩片灰圓；fillCircle 是硬邊圓；兩條正弦波週期固定、左右同步，像呼吸燈。
    // 新寫法：柔邊漸層貼圖對準燈籠，亮度用 createCandleFlicker（不規則晃動＋偶發被風吹暗），兩盞各用不同種子。
    const dt = this.lightLastT ? (t - this.lightLastT) * 1000 : 16;
    this.lightLastT = t;
    for (const c of this.candles) {
      const k = c.flicker.step(dt);
      // 外層：暖色大光暈，半徑與亮度都跟著晃；內層：燈芯熱點，小幅位移模擬火焰左右擺。
      c.outer.setTint(lanternColor).setAlpha(0.32 * k).setDisplaySize(330 * (0.94 + 0.06 * k), 330 * (0.94 + 0.06 * k));
      c.core.setTint(isP2 ? 0xf5d0fe : 0xffd9a0).setAlpha(0.45 * k).setDisplaySize(120 * k, 135 * k)
        .setX(c.outer.x + (k - 0.95) * 6);
    }
    if (this.mode === 'fight' && !this.defeatAnimating) {
      if (isP2) {
        this.drawPhaseTwoAura(lg, t);
        return;
      }
      const auraColor = this.script.move === 'charge' ? 0xd946ef : teal;
      lg.fillStyle(auraColor, (this.script.move === 'charge' ? 0.18 : 0.07) * flicker)
        .fillCircle(this.bossSprite.x, this.bossSprite.y - 240, 175);
    }
  }

  private drawPhaseTwoAura(fx: Phaser.GameObjects.Graphics, t: number) {
    const { x, y } = this.bossSprite;
    for (let i = 0; i < 9; i++) {
      const drift = (t * 0.48 + i / 9) % 1;
      const side = i % 2 === 0 ? -1 : 1;
      const baseX = x + side * (70 + 58 * Math.sin(i * 2.4 + drift * Math.PI));
      const baseY = y - 35 - drift * 415;
      const opacity = Math.sin(drift * Math.PI);
      const color = i % 3 === 0 ? 0xee2558 : 0x8738c8;
      for (let layer = 0; layer < 2; layer++) {
        fx.lineStyle(layer === 0 ? 19 : 5, color, opacity * (layer === 0 ? 0.09 : 0.3));
        fx.beginPath().moveTo(baseX, baseY);
        for (let step = 1; step <= 8; step++) {
          const fade = step / 8;
          const wave = Math.sin(fade * 4.5 + t * 3.6 + i) - Math.sin(t * 3.6 + i);
          fx.lineTo(baseX + wave * 32 + side * fade * 26, baseY - fade * 103);
        }
        fx.strokePath();
      }
    }
  }

  private draw(t: number) {
    this.drawMortuaryLights(t);
    const fx = this.fx.clear();
    const isP2 = this.boss.phase === 2;
    for (const mote of this.flames) {
      const color = isP2 && mote.phase % 2 > 1 ? teal : gold;
      fx.fillStyle(color, 0.16 + (1 + Math.sin(t + mote.phase)) * 0.14);
      fx.fillCircle(mote.x + Math.sin(t * 0.6 + mote.phase) * 17, mote.y - (t * (isP2 ? 15 : 9) + mote.phase) % 95, isP2 ? 2.1 : 1.5);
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
    // [舊代碼備查 2026-12-03] 舊版鈴擊畫三圈固定週期向外擴散的光圈：
    //   for (ring 0..2) { spread = (t * 1.9 + ring / 3) % 1; strokeEllipse(bell, 26 + spread * 100, 18 + spread * 66); }
    // 光圈節奏和命中時間無關（ME-04 指出），玩家無法靠它抓格擋時機。改為縮圈：縮到鈴身就是命中（docs/22 第二輪第 1 點）。
    if (move === 'bell' && this.bellFrame) this.drawBellRing(fx, this.bellFrame);
    // [舊代碼備查 2026-12-03] 舊版這裡畫 drawRibbonStrike / drawRibbonCounter，生效後再用 ribbonExit 畫 180 ms 的飛出。
    const ribbonNow = move === 'ribbon' ? this.ribbonNow() : undefined;
    if (ribbonNow) {
      const vignette = ribbonNow.stage === 'counter' ? 1 : ribbonNow.stage === 'approach' ? ribbonNow.progress ** 2 * 0.75 : 0;
      drawRedVignette(fx, vignette, W, H);
      drawRibbonSleeve(fx, this.anchor(90, -297), ribbonNow.stage, ribbonNow.progress, this.timeMs);
      const weak = this.ribbonTarget();
      if (weak) {
        drawWeakPoint(fx, weak, ribbonNow.realLeftMs / ribbonTiming.counterRealMs, this.ribbonHits,
          ribbonTiming.breakHits, this.ribbonRadius(), this.realMs);
        // 倒數用實際時間顯示到小數一位；每過一秒字放大一下再縮回。
        const left = ribbonNow.realLeftMs / 1000;
        const beat = 1 - (left % 1);
        this.ribbonCountdown.setVisible(true).setText(left.toFixed(1))
          .setScale(1 + Math.max(0, 0.25 - beat) * 1.2)
          .setColor(left < 0.7 ? '#ff8a8a' : '#ffe9b0');
        this.ribbonCountdownLabel.setVisible(true).setText('擊破袖口 ' + this.ribbonHits + ' / ' + ribbonTiming.breakHits);
      } else this.hideRibbonCountdown();
    } else if (move !== 'rage') this.hideRibbonCountdown();
    this.drawParade(fx);
    if (this.ribbonShatter) {
      if (this.timeMs - this.ribbonShatter.at >= 520) this.ribbonShatter = undefined;
      else drawRibbonShatter(fx, this.ribbonShatter, this.timeMs);
    }
    drawRibbonFailFlash(fx, this.timeMs - this.ribbonFailAt, W, H);
    // [舊代碼備查 2026-12-03] this.lanternSprite.setTint(this.isWhiteLantern ? 0xcffafe : 0xffffff);
    // 舊版白燈只是把紅燈染淡藍，製作者實玩「看不出哪個白白的是甚麼」。改用輪廓不同的白燈圖（GB-09：靜音、小螢幕也要分得出）。
    // 只在燈還在飛時決定外觀：燈抵達或被擊落後 isWhiteLantern 已重設，抵達與碎裂動畫要沿用原本的外觀。
    if (this.orb) {
      const look = this.isWhiteLantern && this.textures.exists('lantern-white') ? 'lantern-white' : 'lantern';
      if (this.lanternSprite.texture.key !== look) {
        // 紅燈原圖的燈身中心偏上（0.43），白燈圖的燈身在正中（0.5），換圖時一起換原點，讓命中判定圓對準燈身。
        this.lanternSprite.setTexture(look).setOrigin(0.5, look === 'lantern-white' ? 0.5 : 0.43);
      }
    }
    if (this.orb && this.isWhiteLantern) {
      const r = lanternRadius(this.orb, this.timeMs);
      fx.lineStyle(3, 0xe0f2fe, 0.9).strokeCircle(this.orb.x, this.orb.y, r * 1.15);
    }
    if (this.secondOrb) {
      const r2 = lanternRadius(this.secondOrb, this.timeMs);
      fx.fillStyle(0xe0f2fe, 0.72).fillCircle(this.secondOrb.x, this.secondOrb.y, r2 * 0.7);
      fx.lineStyle(2.5, 0xbae6fd, 0.92).strokeCircle(this.secondOrb.x, this.secondOrb.y, r2 * 1.15);
    }
    if (this.timeMs < this.windMarkedUntil) {
      fx.lineStyle(2, 0x34d399, 0.65).strokeEllipse(this.bossSprite.x, this.bossSprite.y - 240, 140, 46);
    }
    for (const bf of this.butterflies) {
      const flap = 0.5 + Math.abs(Math.sin(t * 16 + bf.phase)) * 0.5;
      fx.fillStyle(0xe0f2fe, 0.85);
      fx.fillTriangle(bf.x, bf.y, bf.x - 14 * flap, bf.y - 10, bf.x - 10 * flap, bf.y + 9);
      fx.fillTriangle(bf.x, bf.y, bf.x + 14 * flap, bf.y - 10, bf.x + 10 * flap, bf.y + 9);
      fx.lineStyle(1.5, teal, 0.7).strokeCircle(bf.x, bf.y, 18);
    }
    // [舊代碼備查 2026-12-04] contact: this.guardContact（不分哪盞燈）。EN-02 後只把彈開動畫交給最近被擋的那一盞。
    const finished = drawLantern(fx, this.lanternSprite, {
      orb: this.orb, arrival: this.lanternArrival, burst: this.lanternBurst,
      contact: this.lastContactKind === 'red' ? this.guardContact : undefined,
      white: this.isWhiteLantern,
      timeMs: this.timeMs, realMs: this.realMs, width: W, height: H,
    });
    if (finished.arrival) this.lanternArrival = undefined;
    if (finished.burst) this.lanternBurst = undefined;
    this.drawLanternVolley(fx);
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
    drawFlyingTalismans(fx, this.flyingTalismans, this.timeMs);
    drawElementalBursts(fx, this.elementalBursts, this.timeMs);
    if (this.ultExplosion && drawUltimateExplosion(fx, this.ultExplosion, this.timeMs)) {
      this.ultExplosion = undefined;
    }
    drawBulletTimeGesture(fx, this.gestureLabels, this.gesture, this.realMs);
    const cursor = this.sights.clear();
    const { x, y } = this.aim;
    const hit = this.aimHit;
    const aimTarget = this.classifyAim(x, y);
    if (aimTarget === 'core' || aimTarget === 'veil') {
      const lockColor = aimTarget === 'core' ? teal : gold;
      const lr = 16 + Math.sin(t * 14) * 3;
      cursor.lineStyle(2, lockColor, 0.88).strokeCircle(x, y, lr);
    }
    const confirmed = !!hit && hit.until > this.timeMs && Math.hypot(x - hit.x, y - hit.y) < 20;
    // 小圓點顯示「下一張實際會擲出的符」：選了元素符但咒力不夠時會改擲鎮魂符，所以和 HUD 共用 nextThrow()。
    const nextSpec = TALISMAN_SPECS[this.nextThrow().element];
    drawCombatSight(cursor, this.throwOrigin(kick), this.aim, aimTarget,
      !this.controls.warding && (this.controls.held || this.timeMs < this.aimGuideUntil), confirmed, nextSpec.color);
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

// [舊代碼備查 2026-12-03] new Phaser.Game({...}) 沒有保留回傳值。
// 換掉原因：手機橫向滿版要在執行中切換 Scale 模式（FIT ↔ ENVELOP），layout.ts 需要拿到 game。
const game = new Phaser.Game({
  type: Phaser.AUTO, parent: 'game', width: W, height: H,
  // [舊代碼備查 2026-12-04] scene: NightWatch,
  // 加上陰界倖存戰場景：清單第一個會自動開始，第二個要等終極詛咒用 scene.launch 才啟動。
  backgroundColor: '#10191a', scene: [NightWatch, SurvivorScene],
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
});
setupLayout(game);
