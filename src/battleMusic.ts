// 鬼新娘中式民俗聲學配樂引擎：使用 Karplus-Strong 古箏物理撥弦、二胡濾波揉弦、太鼓銅鑼與祠堂空間殘響（徹底擺脫紅白機電子方波感）。
type Cue = 'title' | 'battle' | 'quiet';

// D 陰調五聲音階頻率 (D3, F3, G3, A3, C4, D4, F4, G4, A4, C5, D5)
const PENTATONIC = [146.83, 174.61, 196.0, 220.0, 261.63, 293.66, 349.23, 392.0, 440.0, 523.25, 587.33];
const TITLE_MOTIF = [5, 6, 8, 6, 5, 3, 2, 3, 5, 8, 9, 8, 6, 5, 3, 0];
const BATTLE_MOTIF = [5, 8, 6, 5, 3, 5, 6, 8, 10, 9, 8, 6, 8, 5, 3, 2];

export class BattleMusic {
  private ctx?: AudioContext;
  private master?: GainNode;
  private dryBus?: GainNode;
  private wetBus?: ConvolverNode;
  private cue: Cue = 'quiet';
  private muted = false;
  private timer?: number;
  private step = 0;

  private ensureAudio(): boolean {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return true;
    }
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return false;
    const ctx = new Ctor();
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.42;
    master.connect(ctx.destination);

    const dryBus = ctx.createGain();
    dryBus.gain.value = 0.72;
    dryBus.connect(master);

    // 祠堂空間殘響脈衝響應 (1.8 秒立體聲自然衰減)
    const convolver = ctx.createConvolver();
    const irLen = Math.floor(ctx.sampleRate * 1.8);
    const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      for (let i = 0; i < irLen; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 2.8);
      }
    }
    convolver.buffer = ir;
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.42;
    convolver.connect(wetGain);
    wetGain.connect(master);

    this.ctx = ctx;
    this.master = master;
    this.dryBus = dryBus;
    this.wetBus = convolver;
    return true;
  }

  public play(cue: Cue): void {
    this.cue = cue;
    if (cue === 'quiet') {
      this.stopLoop();
      return;
    }
    if (!this.ensureAudio()) return;
    this.startLoop();
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.05);
    }
  }

  private stopLoop(): void {
    if (this.timer !== undefined) {
      window.clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  private startLoop(): void {
    this.stopLoop();
    this.step = 0;
    const intervalMs = this.cue === 'title' ? 520 : 210;
    this.tick();
    this.timer = window.setInterval(() => this.tick(), intervalMs);
  }

  private tick(): void {
    if (!this.ctx || !this.dryBus || !this.wetBus || this.muted || this.cue === 'quiet') return;
    const s = this.step++;
    if (this.cue === 'title') {
      const idx = TITLE_MOTIF[s % TITLE_MOTIF.length];
      this.playGuzheng(PENTATONIC[idx], 1.45, 0.24);
      if (s % 4 === 0) this.playTaiko(58, 0.26);
      if (s % 8 === 0) this.playErhu(PENTATONIC[idx] * 0.5, 2.0, 0.14);
      if (s % 16 === 0) this.playGong(0.18);
    } else {
      const idx = BATTLE_MOTIF[s % BATTLE_MOTIF.length];
      this.playGuzheng(PENTATONIC[idx], 0.65, 0.25);
      // 戰鼓與戲曲木魚節奏
      if (s % 4 === 0) this.playTaiko(64, 0.34);
      else if (s % 4 === 2) this.playTaiko(88, 0.18);
      if (s % 2 === 1) this.playWoodblock(0.11);
      if (s % 8 === 0) this.playErhu(PENTATONIC[idx], 1.35, 0.16);
      if (s % 16 === 0) this.playGong(0.20);
    }
  }

  /** Karplus-Strong 物理撥弦模型：真實模擬古箏彈撥泛音與衰減。 */
  private playGuzheng(freq: number, durSec: number, vol: number): void {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const delaySamples = Math.max(2, Math.round(sr / freq));
    const totalSamples = Math.floor(sr * durSec);
    const buffer = ctx.createBuffer(1, totalSamples, sr);
    const out = buffer.getChannelData(0);

    // 初始撥弦噪音激勵
    const ring = new Float32Array(delaySamples);
    for (let i = 0; i < delaySamples; i++) ring[i] = Math.random() * 2 - 1;
    let ptr = 0;
    const damping = 0.992;
    for (let i = 0; i < totalSamples; i++) {
      const nextPtr = (ptr + 1) % delaySamples;
      const sample = (ring[ptr] + ring[nextPtr]) * 0.5 * damping;
      ring[ptr] = sample;
      out[i] = sample;
      ptr = nextPtr;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3400, ctx.currentTime);
    lp.frequency.exponentialRampToValueAtTime(950, ctx.currentTime + durSec);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durSec);

    src.connect(lp).connect(gain);
    gain.connect(this.dryBus!);
    gain.connect(this.wetBus!);
    src.start();
  }

  /** 二胡模擬：帶共振峰帶通濾波與 LFO 揉弦的拉弦長音。 */
  private playErhu(freq: number, durSec: number, vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq * 0.94, now);
    osc.frequency.exponentialRampToValueAtTime(freq, now + 0.16);

    const vibrato = ctx.createOscillator();
    vibrato.frequency.value = 5.4;
    const vibGain = ctx.createGain();
    vibGain.gain.value = freq * 0.018;
    vibrato.connect(vibGain).connect(osc.frequency);

    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.value = 1150;
    formant.Q.value = 2.6;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.22);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durSec);

    osc.connect(formant).connect(gain);
    gain.connect(this.dryBus!);
    gain.connect(this.wetBus!);
    osc.start(now);
    vibrato.start(now);
    osc.stop(now + durSec + 0.05);
    vibrato.stop(now + durSec + 0.05);
  }

  /** 戰鼓／大鼓：低頻包絡下潛。 */
  private playTaiko(baseFreq: number, vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq * 2.1, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.65, now + 0.22);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

    osc.connect(gain);
    gain.connect(this.dryBus!);
    gain.connect(this.wetBus!);
    osc.start(now);
    osc.stop(now + 0.36);
  }

  /** 戲曲木魚：短促木質共鳴。 */
  private playWoodblock(vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(720, now + 0.045);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    osc.connect(gain).connect(this.dryBus!);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  /** 喜堂銅鑼：多頻泛音共鳴。 */
  private playGong(vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    for (const ratio of [1, 1.41, 1.73, 2.24]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = 110 * ratio;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(vol / ratio, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 2.2);
      osc.connect(gain).connect(this.wetBus!);
      osc.start(now);
      osc.stop(now + 2.25);
    }
  }
}
