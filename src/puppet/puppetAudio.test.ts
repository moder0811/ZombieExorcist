import { afterEach, expect, it, vi } from 'vitest';
import { PuppetAudio } from './puppetAudio';

afterEach(() => vi.unstubAllGlobals());

it('fades the current reaction when the precision guard cue starts', async () => {
  const voiceStop = vi.fn();
  const cueStart = vi.fn();
  const connect = vi.fn().mockReturnThis();
  const parameter = {
    value: 0,
    setTargetAtTime: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  };
  const context = {
    currentTime: 1,
    createGain: () => ({ gain: parameter, connect }),
    createBufferSource: () => ({ connect, start: vi.fn(), stop: voiceStop }),
    createOscillator: () => ({ connect, frequency: parameter, start: cueStart, stop: vi.fn() }),
    decodeAudioData: async () => ({}),
  };
  vi.stubGlobal('window', { AudioContext: class { constructor() { return context; } } });
  vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }));
  const audio = new PuppetAudio();
  audio.loadVoices();
  await vi.waitFor(() => expect(audio.playVoice('react-hit-60')).toBe(true));

  audio.playLanternCue('window');

  expect(parameter.setTargetAtTime).toHaveBeenCalledWith(0, 1, 0.012);
  expect(voiceStop).toHaveBeenCalledWith(1.045);
  expect(cueStart).toHaveBeenCalled();
});
