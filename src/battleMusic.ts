const assetNames = [
  'phase-1', 'phase-2', 'pressure', 'turn', 'win', 'loss',
  'voice-entry', 'voice-retort', 'voice-turn',
] as const;

type Asset = typeof assetNames[number];
type Mode = 'title' | 'battle' | 'quiet';
type Voice = 'entry' | 'retort' | 'turn';
type Playing = { source: AudioBufferSourceNode; gain: GainNode };

const BAR_SECONDS = 2;

export class BattleMusic {
  private context?: AudioContext;
  private master?: GainNode;
  private scoreBus?: GainNode;
  private voiceRoom?: ConvolverNode;
  private title = new Audio('audio/ghost-bride-title.wav');
  private buffers = new Map<Asset, AudioBuffer>();
  private assets = new Map<Asset, Promise<ArrayBuffer | undefined>>();
  private ready?: Promise<void>;
  private active = new Set<Playing>();
  private phaseTrack?: Playing;
  private voiceTrack?: Playing;
  private voiceEffects: Playing[] = [];
  private mode: Mode = 'quiet';
  private muted = false;
  private paused = false;
  private battleStart = 0;
  private phase = 1;
  private pressure = false;
  private revision = 0;

  public preload(): void {
    for (const name of assetNames) {
      if (this.assets.has(name)) continue;
      this.assets.set(name, fetch('audio/bride/' + name + '.wav')
        .then(response => response.ok ? response.arrayBuffer() : undefined)
        .catch(() => undefined));
    }
  }

  private getAudio(): AudioContext | undefined {
    if (this.context) return this.context;
    const AudioClass = window.AudioContext;
    if (!AudioClass) return;
    const context = new AudioClass();
    this.context = context;
    this.master = context.createGain();
    this.master.gain.value = this.muted ? 0 : .8;
    this.master.connect(context.destination);
    this.scoreBus = context.createGain();
    this.scoreBus.gain.value = .55;
    this.scoreBus.connect(this.master);
    this.voiceRoom = context.createConvolver();
    const impulse = context.createBuffer(2, Math.floor(context.sampleRate * .85), context.sampleRate);
    for (let channel = 0; channel < impulse.numberOfChannels; channel++) {
      const tail = impulse.getChannelData(channel);
      for (let sample = 0; sample < tail.length; sample++) {
        tail[sample] = (Math.random() * 2 - 1) * (1 - sample / tail.length) ** 3;
      }
    }
    this.voiceRoom.buffer = impulse;
    this.voiceRoom.connect(this.master);
    this.preload();
    this.ready = Promise.all(assetNames.map(async name => {
      try {
        const bytes = await this.assets.get(name);
        if (bytes) this.buffers.set(name, await context.decodeAudioData(bytes));
      } catch {
        // Silence for an unavailable asset keeps the match and subtitles usable.
      }
    })).then(() => { this.assets.clear(); });
    return context;
  }

  public play(mode: Mode): void {
    if (mode === 'battle' && this.paused && this.context) {
      this.paused = false;
      void this.context.resume().catch(() => undefined);
      return;
    }
    this.reset();
    this.mode = mode;
    if (mode === 'title') {
      this.title.loop = true;
      this.title.volume = .38;
      this.title.muted = this.muted;
      void this.title.play().catch(() => undefined);
    }
  }

  public startBattle(onReady: () => void): void {
    this.play('battle');
    const context = this.getAudio();
    if (!context) { onReady(); return; }
    void context.resume().catch(() => undefined);
    const revision = this.revision;
    void this.ready?.then(() => {
      if (revision !== this.revision) return;
      this.battleStart = context.currentTime + .04;
      this.phaseTrack = this.schedule(this.phase === 2 ? 'phase-2' : 'phase-1', this.battleStart, true);
      if (this.pressure) this.schedule('pressure', this.battleStart, true, .65);
      if (this.phase === 1 && !this.voiceTrack) onReady();
    });
  }

  public pause(): void {
    if (this.mode !== 'battle' || this.paused) return;
    this.paused = true;
    void this.context?.suspend().catch(() => undefined);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.title.muted = muted;
    if (this.context && this.master) {
      this.master.gain.setTargetAtTime(muted ? 0 : .8, this.context.currentTime, .045);
    }
  }

  public enterPhaseTwo(): void {
    if (this.mode !== 'battle' || this.phase === 2) return;
    this.phase = 2;
    const context = this.context;
    if (!context) return;
    const now = context.currentTime;
    this.schedule('turn', now, false, .7);
    if (!this.phaseTrack) return;
    const next = this.nextBar(now, .18);
    this.fadeOut(this.phaseTrack, next, .16);
    this.phaseTrack = this.schedule('phase-2', next, true, 1, .16);
  }

  public addPressure(): void {
    if (this.mode !== 'battle' || this.phase !== 2 || this.pressure) return;
    this.pressure = true;
    if (this.context && this.phaseTrack) {
      this.schedule('pressure', this.nextBar(this.context.currentTime, .12), true, .65);
    }
  }

  public finish(result: 'win' | 'loss'): void {
    if (this.mode !== 'battle') return;
    this.mode = 'quiet';
    this.revision++;
    if (!this.context) return;
    const now = this.context.currentTime;
    for (const playing of this.active) this.fadeOut(playing, now, .2);
    this.scoreBus?.gain.cancelAndHoldAtTime(now);
    this.scoreBus?.gain.linearRampToValueAtTime(.55, now + .14);
    this.schedule(result, now, false, .9);
  }

  public speak(line: Voice): number | undefined {
    if (this.mode !== 'battle' || !this.context || !this.scoreBus) return;
    const duration = this.buffers.get(`voice-${line}`)?.duration;
    if (!duration) return;
    const now = this.context.currentTime;
    if (this.voiceTrack) this.fadeOut(this.voiceTrack, now, .06);
    const asset = `voice-${line}` as const;
    this.voiceTrack = this.schedule(asset, now, false, .87, .012, this.master);
    for (const effect of this.voiceEffects) {
      if (this.active.has(effect)) this.fadeOut(effect, now, .06);
    }
    const haunted = line === 'turn';
    const reverberation = this.schedule(asset, now + .025, false, haunted ? .23 : .11, .025, this.voiceRoom);
    const shadow = this.schedule(asset, now + .035, false, haunted ? .23 : .13, .025,
      this.master, 2 ** (-(haunted ? 2 : 1) / 12));
    this.voiceEffects = [reverberation, shadow].filter((effect): effect is Playing => effect !== undefined);
    const gain = this.scoreBus.gain;
    gain.cancelAndHoldAtTime(now);
    gain.linearRampToValueAtTime(.26, now + .07);
    gain.setValueAtTime(.26, now + Math.max(.08, duration - .07));
    gain.linearRampToValueAtTime(.55, now + duration + .22);
    return duration;
  }

  private nextBar(now: number, lead: number): number {
    return this.battleStart + Math.max(0, Math.ceil((now + lead - this.battleStart) / BAR_SECONDS)) * BAR_SECONDS;
  }

  private schedule(name: Asset, when: number, loop: boolean, volume = 1, attack = .02,
    bus: AudioNode | undefined = this.scoreBus, rate = 1): Playing | undefined {
    const context = this.context;
    const buffer = this.buffers.get(name);
    if (!context || !buffer || !bus) return;
    const source = context.createBufferSource();
    const gain = context.createGain();
    const playing = { source, gain };
    source.buffer = buffer;
    source.loop = loop;
    source.playbackRate.value = rate;
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(volume, when + attack);
    source.connect(gain).connect(bus);
    source.onended = () => {
      this.active.delete(playing);
      if (this.voiceTrack === playing) this.voiceTrack = undefined;
      source.disconnect();
      gain.disconnect();
    };
    this.active.add(playing);
    source.start(when);
    return playing;
  }

  private fadeOut(playing: Playing, when: number, duration: number): void {
    playing.gain.gain.cancelAndHoldAtTime(when);
    playing.gain.gain.linearRampToValueAtTime(0, when + duration);
    playing.source.stop(when + duration);
  }

  private reset(): void {
    this.revision++;
    this.title.pause();
    this.title.currentTime = 0;
    this.paused = false;
    this.phase = 1;
    this.pressure = false;
    this.phaseTrack = undefined;
    this.voiceTrack = undefined;
    this.voiceEffects = [];
    if (!this.context || !this.scoreBus) return;
    const now = this.context.currentTime;
    for (const playing of this.active) this.fadeOut(playing, now, .06);
    this.scoreBus.gain.cancelScheduledValues(now);
    this.scoreBus.gain.setValueAtTime(.55, now);
  }
}
