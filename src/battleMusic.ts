type Cue = 'title' | 'battle' | 'quiet';

export class BattleMusic {
  private readonly tracks = {
    title: document.getElementById('music-title') as HTMLAudioElement,
    battle: document.getElementById('music-battle') as HTMLAudioElement,
  };
  private cue: Cue = 'quiet';
  private muted = false;
  private animation = 0;
  private change = 0;

  play(cue: Cue) {
    this.cue = cue;
    this.sync();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.sync();
  }

  private sync() {
    cancelAnimationFrame(this.animation);
    const change = ++this.change;
    const cue = this.muted ? 'quiet' : this.cue;
    if (cue === 'quiet') {
      for (const track of Object.values(this.tracks)) {
        track.pause();
        track.volume = 0;
      }
      return;
    }
    const next = this.tracks[cue];
    const previous = this.tracks[cue === 'title' ? 'battle' : 'title'];
    const fromNext = next.paused ? 0 : next.volume;
    const fromPrevious = previous.paused ? 0 : previous.volume;
    next.volume = fromNext;
    void next.play().then(() => {
      if (change !== this.change) return;
      const start = performance.now();
      const target = cue === 'title' ? 0.30 : 0.24;
      const mix = (at: number) => {
        const t = Math.min(1, (at - start) / 460);
        next.volume = fromNext + (target - fromNext) * t;
        previous.volume = fromPrevious * (1 - t);
        if (t < 1) this.animation = requestAnimationFrame(mix);
        else previous.pause();
      };
      this.animation = requestAnimationFrame(mix);
    }, () => {
      if (change === this.change) {
        next.pause();
        previous.pause();
      }
    });
  }
}