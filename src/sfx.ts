// 戰鬥音效：每個事件由幾層聲音疊成，用 Web Audio 即時合成，不需要音檔。
// 一個打擊音通常分三層：起音（很短的雜訊，像紙或木頭被打到）、主體（有音高的振盪器）、
// 尾音（低頻或較長的餘韻）。舊版每個事件只有一層振盪器，聽起來像早期電子遊戲。
// 自學關鍵字：Web Audio API、OscillatorNode、BiquadFilterNode、ADSR envelope、layered sound design。

type Wave = OscillatorType | 'noise';

/**
 * 一層聲音。
 * - wave：振盪器波形，或 'noise' 代表白雜訊經帶通濾波。
 * - from / to：起訖頻率（Hz）。noise 時是濾波器的中心頻率。
 * - seconds：長度；gain：最大音量（0–1）；delay：相對事件開始的延遲秒數。
 */
type Layer = { wave: Wave; from: number; to: number; seconds: number; gain: number; delay?: number; q?: number };

/**
 * 事件音效表。每列第一層都是舊版 tone() 的原始參數，後面才是新增的層，
 * 這樣原本調好的音高與長度不會跑掉。
 */
const cues = {
  throw: [
    { wave: 'triangle', from: 330, to: 110, seconds: 0.065, gain: 0.07 },
    { wave: 'noise', from: 2400, to: 900, seconds: 0.05, gain: 0.05, q: 1.2 },
  ],
  bossHit: [
    { wave: 'triangle', from: 150, to: 85, seconds: 0.10, gain: 0.08 },
    { wave: 'noise', from: 1500, to: 500, seconds: 0.045, gain: 0.07, q: 1.5 },
  ],
  coreHit: [
    { wave: 'triangle', from: 150, to: 85, seconds: 0.10, gain: 0.08 },
    { wave: 'sine', from: 1320, to: 990, seconds: 0.16, gain: 0.05 },
    { wave: 'noise', from: 3200, to: 1600, seconds: 0.04, gain: 0.05, q: 2 },
  ],
  blocked: [
    { wave: 'triangle', from: 145, to: 88, seconds: 0.1, gain: 0.065 },
    { wave: 'noise', from: 600, to: 300, seconds: 0.06, gain: 0.04, q: 3 },
  ],
  lanternBreak: [
    { wave: 'triangle', from: 620, to: 160, seconds: 0.22, gain: 0.10 },
    { wave: 'noise', from: 1800, to: 400, seconds: 0.18, gain: 0.08, q: 0.8 },
  ],
  ribbonHit: [
    { wave: 'triangle', from: 430, to: 130, seconds: 0.16, gain: 0.13 },
    { wave: 'noise', from: 2200, to: 800, seconds: 0.07, gain: 0.06, q: 1.4 },
  ],
  bellHit: [
    { wave: 'triangle', from: 650, to: 330, seconds: 0.13, gain: 0.13 },
    { wave: 'sine', from: 1950, to: 1900, seconds: 0.30, gain: 0.03 },
  ],
  interrupt: [
    { wave: 'triangle', from: 920, to: 290, seconds: 0.23, gain: 0.13 },
    { wave: 'sine', from: 2760, to: 2700, seconds: 0.6, gain: 0.04 },
    { wave: 'sine', from: 90, to: 40, seconds: 0.3, gain: 0.16 },
    { wave: 'noise', from: 3000, to: 1000, seconds: 0.08, gain: 0.07, q: 1 },
  ],
  unveil: [
    { wave: 'triangle', from: 780, to: 180, seconds: 0.33, gain: 0.18 },
    { wave: 'sine', from: 65, to: 34, seconds: 0.4, gain: 0.16 },
    { wave: 'noise', from: 2600, to: 700, seconds: 0.25, gain: 0.07, q: 0.7 },
  ],
  guard: [
    { wave: 'triangle', from: 820, to: 240, seconds: 0.19, gain: 0.16 },
    { wave: 'noise', from: 4200, to: 2500, seconds: 0.05, gain: 0.07, q: 2 },
    { wave: 'sine', from: 110, to: 60, seconds: 0.14, gain: 0.10 },
  ],
  perfectGuard: [
    { wave: 'triangle', from: 1100, to: 240, seconds: 0.19, gain: 0.16 },
    { wave: 'sine', from: 2200, to: 2150, seconds: 0.45, gain: 0.05 },
    { wave: 'noise', from: 5000, to: 3000, seconds: 0.05, gain: 0.08, q: 2 },
    { wave: 'sine', from: 120, to: 55, seconds: 0.18, gain: 0.12 },
  ],
  hurtWard: [
    { wave: 'triangle', from: 255, to: 39, seconds: 0.23, gain: 0.19 },
    { wave: 'noise', from: 900, to: 300, seconds: 0.1, gain: 0.06, q: 1 },
  ],
  hurt: [
    { wave: 'triangle', from: 97, to: 39, seconds: 0.23, gain: 0.19 },
    { wave: 'noise', from: 500, to: 150, seconds: 0.2, gain: 0.10, q: 0.8 },
    { wave: 'sine', from: 60, to: 30, seconds: 0.3, gain: 0.16 },
  ],
  chargeStart: [{ wave: 'triangle', from: 175, to: 67, seconds: 0.68, gain: 0.17 }],
  chargeBurst: [
    { wave: 'triangle', from: 71, to: 26, seconds: 0.47, gain: 0.26 },
    { wave: 'noise', from: 400, to: 80, seconds: 0.5, gain: 0.12, q: 0.6 },
  ],
  bellStart: [{ wave: 'triangle', from: 65, to: 210, seconds: 0.55, gain: 0.16 }],
  ribbonStart: [{ wave: 'sine', from: 83, to: 48, seconds: 0.42, gain: 0.21 }],
  ribbonRush: [
    { wave: 'triangle', from: 480, to: 72, seconds: 0.26, gain: 0.16 },
    { wave: 'noise', from: 1200, to: 3000, seconds: 0.26, gain: 0.05, q: 0.9 },
  ],
  // 紅袖子彈時間的倒數提示音：短促的高音「叮」加一點木魚感的雜訊，每秒一聲，越接近 0 音越高（由 pitch 控制）。
  ribbonTick: [
    { wave: 'square', from: 880, to: 860, seconds: 0.09, gain: 0.06 },
    { wave: 'noise', from: 1400, to: 900, seconds: 0.04, gain: 0.05, q: 4 },
  ],
  lanternRelease: [{ wave: 'triangle', from: 124, to: 255, seconds: 0.35, gain: 0.12 }],
  wardRecharge: [{ wave: 'sine', from: 210, to: 530, seconds: 0.24, gain: 0.13 }],
  phaseTurn: [
    { wave: 'sine', from: 70, to: 35, seconds: 0.78, gain: 0.24 },
    { wave: 'noise', from: 300, to: 60, seconds: 0.9, gain: 0.08, q: 0.5 },
  ],
} satisfies Record<string, Layer[]>;
// `satisfies` 會檢查每列都符合 Layer[]，同時保留 cues 的鍵名，讓 SfxCue 能列出所有事件名稱。

export type SfxCue = keyof typeof cues;

export class Sfx {
  private context?: AudioContext;
  private noise?: AudioBuffer;
  muted = false;

  /** 瀏覽器規定 AudioContext 必須在使用者點擊後才能啟動，所以由按鈕事件呼叫。 */
  unlock() {
    this.context ??= new AudioContext();
    void this.context.resume();
  }

  /**
   * 播放一個事件。`pitch` 會乘到所有層的頻率上，例如連續打鈴時一聲比一聲高。
   * 靜音或尚未解鎖時直接略過。
   */
  play(cue: SfxCue, pitch = 1) {
    const context = this.context;
    if (this.muted || !context) return;
    const now = context.currentTime;
    for (const layer of cues[cue] as Layer[]) this.layer(context, now + (layer.delay ?? 0), layer, pitch);
  }

  private layer(context: AudioContext, start: number, layer: Layer, pitch: number) {
    const envelope = context.createGain();
    // 包絡線：12ms 內從近乎無聲升到最大音量，再以指數曲線淡出，避免爆音。
    envelope.gain.setValueAtTime(0.001, start);
    envelope.gain.linearRampToValueAtTime(layer.gain, start + 0.012);
    envelope.gain.exponentialRampToValueAtTime(0.001, start + layer.seconds);
    envelope.connect(context.destination);
    const end = start + layer.seconds;
    if (layer.wave === 'noise') {
      const source = context.createBufferSource();
      source.buffer = this.noiseBuffer(context);
      const filter = context.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = layer.q ?? 1;
      filter.frequency.setValueAtTime(layer.from * pitch, start);
      filter.frequency.exponentialRampToValueAtTime(layer.to * pitch, end);
      source.connect(filter).connect(envelope);
      source.start(start);
      source.stop(end);
      return;
    }
    const oscillator = context.createOscillator();
    oscillator.type = layer.wave;
    oscillator.frequency.setValueAtTime(layer.from * pitch, start);
    oscillator.frequency.exponentialRampToValueAtTime(layer.to * pitch, end);
    oscillator.connect(envelope);
    oscillator.start(start);
    oscillator.stop(end);
  }

  /** 白雜訊只產生一次（1 秒）重複使用，避免每發符都配置新的緩衝區。 */
  private noiseBuffer(context: AudioContext) {
    if (this.noise) return this.noise;
    const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noise = buffer;
    return buffer;
  }
}
