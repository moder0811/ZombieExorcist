// 《紙偶夜行：紙紮花娘》Web Audio 程式化配樂與音效引擎（免外部音檔也能即時演奏）。
// 特色：使用中國五聲音階（宮商角徵羽：D, E, F#, A, B / 小調羽調式）彈撥合成古箏／琵琶懸疑伴奏，
// 並提供「紅絲斷裂聲（高頻脆響）」、「青金靈燈彈反（清脆銅磬共鳴）」與「紙心魂印暴擊」音效。
// 自學關鍵字：五聲音階（Pentatonic Scale）、Web Audio API、BiquadFilterNode、撥弦合成（Plucked String Envelope）。

const voiceClips = [
  'react-retort-01', 'react-retort-02', 'react-hit-80', 'react-hit-60', 'react-hit-35',
  'cue-awaken', 'cue-parade',
] as const;
export type PuppetVoiceClip = typeof voiceClips[number];

export class PuppetAudio {
  private ctx?: AudioContext;
  private master?: GainNode;
  private score?: GainNode;
  private muted = false;
  private paused = false;
  private line?: SpeechSynthesisUtterance;
  private bgmTimer?: number;
  private scoreRevision = 0;
  private workshopScore?: Promise<AudioBuffer[] | undefined>;
  private workshopTracks: { source: AudioBufferSourceNode; gain: GainNode }[] = [];
  private step = 0;
  private voiceBuffers = new Map<PuppetVoiceClip, AudioBuffer>();
  private voiceLoad?: Promise<unknown>;
  private voice?: { source: AudioBufferSourceNode; gain: GainNode };

  public loadVoices(): void {
    const ctx = this.ensureCtx();
    if (!ctx || this.voiceLoad) return;
    this.voiceLoad = Promise.allSettled(voiceClips.map(async (clip) => {
      const response = await fetch(`audio/puppet/voice/${clip}.wav`);
      if (!response.ok) return;
      this.voiceBuffers.set(clip, await ctx.decodeAudioData(await response.arrayBuffer()));
    }));
  }

  public stopVoice(): void {
    if (!this.ctx || !this.voice) return;
    const { source, gain } = this.voice;
    const now = this.ctx.currentTime;
    gain.gain.setTargetAtTime(0, now, 0.012);
    source.stop(now + 0.045);
    this.voice = undefined;
  }

  public playVoice(clip: PuppetVoiceClip, priority = false): boolean {
    if (this.muted || this.paused || !this.ctx || !this.master) return false;
    const buffer = this.voiceBuffers.get(clip);
    if (!buffer || (!priority && (this.voice || this.line))) return false;
    this.stopVoice();
    if (priority && this.line) window.speechSynthesis.cancel();
    const source = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    source.buffer = buffer;
    gain.gain.value = priority ? 0.65 : 0.32;
    source.connect(gain).connect(this.master);
    this.voice = { source, gain };
    source.onended = () => {
      if (this.voice?.source === source) this.voice = undefined;
      source.disconnect();
      gain.disconnect();
    };
    source.start();
    return true;
  }

  private ensureCtx(): AudioContext | undefined {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
      return this.ctx;
    }
    const AudioCls = window.AudioContext;
    if (!AudioCls) return undefined;
    this.ctx = new AudioCls();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.75;
    this.master.connect(this.ctx.destination);
    this.score = this.ctx.createGain();
    this.score.gain.value = 1;
    this.score.connect(this.master);
    return this.ctx;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.stopVoice();
    if (muted && this.line) window.speechSynthesis.cancel();
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.75, this.ctx.currentTime, 0.04);
    }
  }

  /** 啟動五聲音階暗黑民俗循環配樂（一階懸疑慢板 / 二階急促緊湊）。 */
  public startBgm(getPhase: () => 1 | 2, adaptive = false): void {
    this.stopBgm();
    const ctx = this.ensureCtx();
    if (adaptive && ctx) {
      const revision = this.scoreRevision;
      this.workshopScore ??= Promise.all([1, 2].map(async (phase) => {
        const response = await fetch(`audio/puppet/bgm-phase${phase}.wav`);
        if (!response.ok) throw new Error('Workshop score file unavailable');
        return ctx.decodeAudioData(await response.arrayBuffer());
      })).catch(() => undefined);
      void this.workshopScore.then((buffers) => {
        if (revision !== this.scoreRevision) return;
        if (buffers) this.startWorkshopScore(ctx, buffers, getPhase());
        else {
          this.workshopScore = undefined;
          this.startSynthScore(getPhase, adaptive);
        }
      });
      return;
    }
    this.startSynthScore(getPhase, adaptive);
  }

  private startWorkshopScore(ctx: AudioContext, buffers: AudioBuffer[], phase: 1 | 2): void {
    if (!this.score) return;
    const score = this.score;
    const start = ctx.currentTime + 0.03;
    this.workshopTracks = buffers.map((buffer, index) => {
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buffer;
      source.loop = true;
      gain.gain.value = phase === index + 1 ? 0.7 : 0;
      source.connect(gain).connect(score);
      source.start(start);
      return { source, gain };
    });
  }

  public setWorkshopPhase(phase: 1 | 2): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.workshopTracks.forEach(({ gain }, index) => {
      gain.gain.setTargetAtTime(phase === index + 1 ? 0.7 : 0, now, 0.16);
    });
  }

  private startSynthScore(getPhase: () => 1 | 2, adaptive: boolean): void {
    this.step = 0;
    // 羽調式五聲音階頻率（Hz）：A3, C4, D4, E4, G4, A4, C5, D5
    const scale = [220, 261.63, 293.66, 329.63, 392.0, 440, 523.25, 587.33];
    const pattern1 = [0, 3, 2, 4, 3, 1, 2, 0];
    const pattern2 = [0, 5, 4, 7, 5, 3, 6, 4];

    const tick = () => {
      const phase = getPhase();
      this.bgmTimer = window.setTimeout(tick, adaptive ? (phase === 1 ? 312.5 : 224) : 320);
      const ctx = this.ctx;
      if (!ctx || !this.score || this.paused || ctx.state !== 'running') return;
      const pat = phase === 2 ? pattern2 : pattern1;
      const idx = pat[this.step % pat.length];
      const freq = scale[idx];
      const now = ctx.currentTime;

      // 撥弦主音（三角波＋低通濾波快速收斂，像古箏／三味線）
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = phase === 2 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(phase === 2 ? 2200 : 1400, now);
      filter.frequency.exponentialRampToValueAtTime(280, now + 0.38);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(phase === 2 ? 0.08 : 0.06, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.42);
      osc.connect(filter).connect(gain).connect(this.score);
      osc.start(now);
      osc.stop(now + 0.44);

      // 每 4 拍補一記低沉堂鼓
      if (this.step % 4 === 0) {
        const drum = ctx.createOscillator();
        const dGain = ctx.createGain();
        drum.type = 'sine';
        drum.frequency.setValueAtTime(phase === 2 ? 95 : 78, now);
        drum.frequency.exponentialRampToValueAtTime(38, now + 0.24);
        dGain.gain.setValueAtTime(0.14, now);
        dGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        drum.connect(dGain).connect(this.score);
        drum.start(now);
        drum.stop(now + 0.3);
      }
      this.step++;
    };

    tick();
  }

  public stopBgm(): void {
    this.scoreRevision++;
    for (const { source, gain } of this.workshopTracks) {
      source.stop();
      source.disconnect();
      gain.disconnect();
    }
    this.workshopTracks = [];
    if (this.bgmTimer !== undefined) {
      window.clearTimeout(this.bgmTimer);
      this.bgmTimer = undefined;
    }
  }

  public pause(): void {
    this.paused = true;
    if (this.line) window.speechSynthesis.pause();
    void this.ctx?.suspend().catch(() => undefined);
  }

  public resume(): void {
    this.paused = false;
    if (this.line) window.speechSynthesis.resume();
    void this.ctx?.resume().catch(() => undefined);
  }

  public duckScore(level: number): void {
    if (!this.ctx || !this.score) return;
    this.score.gain.setTargetAtTime(level, this.ctx.currentTime, 0.06);
  }

  public speak(text: string): void {
    if (this.muted || !('speechSynthesis' in window)) return;
    const speech = window.speechSynthesis;
    const voices = speech.getVoices().filter((voice) => voice.localService && /^zh(?:-|_)/i.test(voice.lang));
    const voice = voices.find(({ lang }) => /zh[-_]tw/i.test(lang)) ?? voices[0];
    if (!voice) return;
    if (this.line) speech.cancel();
    const line = new SpeechSynthesisUtterance(text);
    this.line = line;
    line.voice = voice;
    line.lang = voice.lang;
    line.rate = 0.82;
    const finish = () => {
      if (this.line !== line) return;
      this.line = undefined;
      this.duckScore(1);
    };
    line.onend = line.onerror = finish;
    this.duckScore(0.4);
    speech.speak(line);
  }

  public playEnding(win: boolean): void {
    this.playStitchCue(win ? 'resolve' : 'impact');
    if (win) this.speak('帳冊在案桌底下。沿水路去寒嶺古驛。');
  }

  /** 雙網的拉絲、裂結與失衡共用弦音，靠音高走向與起音辨識。 */
  public playStitchCue(cue: 'pull' | 'chip' | 'collapse' | 'impact' | 'resolve' | 'body' | 'release'): void {
    this.playActionCue(cue);
  }

  public playLanternCue(cue: 'windup' | 'flick' | 'window'): void {
    this.stopVoice();
    this.playActionCue(cue);
  }

  public playSweepCue(cue: 'strain' | 'slash'): void {
    this.playActionCue(cue);
  }

  public playSilkCue(cue: 'gather' | 'seal' | 'unravel' | 'lash'): void {
    this.playActionCue(cue);
  }

  public playButterflyCue(cue: 'flutter' | 'reward'): void {
    this.playActionCue(cue);
  }

  private playActionCue(cue: 'pull' | 'chip' | 'collapse' | 'impact' | 'resolve' | 'body' | 'release'
    | 'windup' | 'flick' | 'window' | 'strain' | 'slash' | 'gather' | 'seal' | 'unravel' | 'lash' | 'flutter' | 'reward'): void {
    const ctx = this.ensureCtx();
    if (!ctx || !this.master) return;
    const tones = {
      pull: [185, 340, 0.29, 0.09],
      chip: [960, 540, 0.075, 0.09],
      collapse: [245, 64, 0.28, 0.19],
      impact: [205, 76, 0.17, 0.14],
      resolve: [294, 441, 0.82, 0.13],
      body: [330, 108, 0.10, 0.12],
      release: [122, 440, 0.22, 0.15],
      windup: [638, 414, 0.23, 0.075],
      flick: [436, 117, 0.185, 0.13],
      window: [1080, 882, 0.095, 0.069],
      strain: [153, 296, 0.38, 0.10],
      slash: [880, 95, 0.22, 0.14],
      gather: [138, 335, 0.48, 0.09],
      seal: [525, 170, 0.21, 0.13],
      unravel: [720, 290, 0.27, 0.11],
      lash: [280, 61, 0.28, 0.17],
      flutter: [845, 1320, 0.12, 0.065],
      reward: [620, 930, 0.25, 0.10],
    } as const;
    const [from, to, length, volume] = tones[cue];
    const now = ctx.currentTime;
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    tone.type = 'triangle';
    tone.frequency.setValueAtTime(from, now);
    tone.frequency.exponentialRampToValueAtTime(to, now + length);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + (cue === 'pull' ? 0.07 : 0.007));
    gain.gain.exponentialRampToValueAtTime(0.001, now + length);
    tone.connect(gain).connect(this.master);
    tone.start(now);
    tone.stop(now + length);
  }

  /** 紅絲牽線斷裂的脆響（高頻琴弦崩斷音）。 */
  public playThreadSnap(): void {
    const ctx = this.ensureCtx();
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.19);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
    osc.connect(gain).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  /** 青金靈燈彈反成功（雙層銅磬清亮共鳴）。 */
  public playParryClang(): void {
    const ctx = this.ensureCtx();
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;
    for (const [f0, f1, g] of [[880, 1320, 0.14], [1760, 1740, 0.08]] as const) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.exponentialRampToValueAtTime(f1, now + 0.08);
      gain.gain.setValueAtTime(g, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.connect(gain).connect(this.master);
      osc.start(now);
      osc.stop(now + 0.46);
    }
  }
}
