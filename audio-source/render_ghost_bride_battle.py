"""Create the looping battle arrangement of the Ghost Bride's title motif."""
from pathlib import Path
import wave

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'audio-source'
RUNTIME = ROOT / 'public' / 'audio'
RATE = 44100
BEAT = 60 / 144
TOTAL = int(64 * BEAT * RATE)
rng = np.random.default_rng(7261)
score = np.zeros((TOTAL, 2))


def add(samples, beat, gain, pan=0):
    location = int(beat * BEAT * RATE)
    indexes = (location + np.arange(len(samples))) % TOTAL
    angle = np.pi * (pan + 1) / 4
    score[indexes] += samples[:, None] * gain * np.array([np.cos(angle), np.sin(angle)])


def pluck(midi, beat, length, gain, pan):
    t = np.arange(int((length * BEAT + .11) * RATE)) / RATE
    p = 2 * np.pi * 440 * 2 ** ((midi - 69) / 12) * t
    env = (1 - np.exp(-t * 98)) * np.exp(-t * 5.5)
    env *= np.clip((len(t) / RATE - t) / .075, 0, 1)
    wave_shape = .72 * np.sin(p + .34 * np.sin(p * 2)) + .17 * np.sin(p * 3.01) + .09 * np.sin(p * 5.02)
    add(wave_shape * env, beat, gain, pan)


def bowed(midi, beat, length, gain):
    t = np.arange(int((length * BEAT + .19) * RATE)) / RATE
    p = 2 * np.pi * 440 * 2 ** ((midi - 69) / 12) * t
    phase = p + .25 * np.sin(2 * np.pi * 6.7 * t)
    env = np.minimum(1, t / .028) * np.clip((len(t) / RATE - t) / .17, 0, 1)
    shape = .72 * np.sin(phase) + .22 * np.sin(phase * 2.002) + .12 * np.sin(phase * 3)
    add(shape * env, beat, gain, -.17)


def drum(beat, weight, rim=False):
    t = np.arange(int(RATE * (.16 if rim else .33))) / RATE
    hz = 112 if rim else 48
    phase = 2 * np.pi * (hz * t + (1 - np.exp(-t * 37)) * .72)
    noise = np.convolve(rng.standard_normal(t.size), np.ones(9) / 9, 'same')
    body = np.sin(phase) * np.exp(-t * (20 if rim else 9))
    snap = noise * np.exp(-t * 34) * (.61 if rim else .35)
    end = np.clip((len(t) / RATE - t) / .085, 0, 1)
    add((body + snap) * (1 - np.exp(-t * 290)) * end, beat, weight, .24 if rim else 0)


def accent_bell(beat, pitch, gain):
    t = np.arange(int(1.04 * RATE)) / RATE
    p = 2 * np.pi * 440 * 2 ** ((pitch - 69) / 12) * t
    env = np.exp(-t * 4.1) * (1 - np.exp(-t * 145)) * np.clip((1.04 - t) / .12, 0, 1)
    add((np.sin(p) + .23 * np.sin(p * 2.71)) * env, beat, gain, .48)


bass_roots = (38, 38, 34, 39, 38, 38, 36, 33, 38, 38, 34, 39, 38, 41, 34, 33)
for bar, midi in enumerate(bass_roots):
    beat = bar * 4
    for offset, strength in [(0, .34), (1.5, .19), (2.25, .27), (3.5, .16)]:
        drum(beat + offset, strength * (.79 if bar < 4 else 1))
    for offset in (1, 2.75, 3.25):
        drum(beat + offset, .08 if bar < 4 else .12, rim=True)
    for i, key in enumerate([0, 12, 7, 12, 0, 12, 7, 13 if bar % 4 == 3 else 12]):
        pluck(midi + key, beat + i / 2, .52, .19 if i % 4 == 0 else .105, -.46 if i % 2 == 0 else .33)

phrases = [
    (0, [(0, 62, .7), (1, 65, .37), (1.5, 69, .38), (2, 72, 1.1), (3.5, 70, .4),
         (4, 69, 1), (5.25, 65, .55), (6, 63, .43), (6.5, 62, 1.15)]),
    (16, [(0, 62, .52), (.75, 65, .49), (1.5, 69, .48), (2.25, 74, 1), (3.5, 72, .37),
          (4, 70, .78), (5.1, 69, .58), (6, 65, .37), (6.5, 63, .4), (7, 62, .75)]),
    (32, [(0, 74, .63), (1, 77, .41), (1.5, 81, .4), (2, 84, .93), (3.25, 82, .46),
          (4, 81, 1.2), (5.6, 77, .44), (6.3, 75, .38), (7, 74, .8)]),
    (48, [(0, 74, .65), (1, 77, .5), (1.66, 81, .47), (2.45, 84, .95), (3.7, 86, .3),
          (4, 84, .64), (5, 81, .68), (6, 77, .66), (7, 75, .35), (7.5, 74, .60)]),
]
for start, phrase in phrases:
    for beat, pitch, length in phrase:
        bowed(pitch, start + beat, length, .172 if start >= 32 else .135)
        pluck(pitch + 12, start + beat, length, .028, .38)
for beat, pitch in [(0, 74), (7.8, 86), (15, 75), (24, 77), (30.5, 81), (32, 86), (44, 83), (56, 86), (62, 81)]:
    accent_bell(beat, pitch, .095)

dry = score.copy()
for delay, gain in [(.081, .14), (.149, .09), (.241, .06), (.384, .04)]:
    score += np.roll(dry[:, ::-1], int(delay * RATE), axis=0) * gain
score = np.tanh(score * 1.33)
score *= .85 / np.max(np.abs(score))


def save(path, samples, rate):
    data = np.clip(samples * 32767, -32768, 32767).astype('<i2')
    with wave.open(str(path), 'wb') as out:
        out.setparams((data.shape[1], 2, rate, len(data), 'NONE', ''))
        out.writeframes(data.tobytes())


RUNTIME.mkdir(parents=True, exist_ok=True)
save(SOURCE / 'ghost-bride-battle-loop-v01.wav', score, RATE)
# The web mix preserves the loop and keeps the transfer small.
save(RUNTIME / 'ghost-bride-battle.wav', score[::2].mean(axis=1, keepdims=True), RATE // 2)
with wave.open(str(SOURCE / 'ghost-bride-theme-demo-v02.wav'), 'rb') as intro:
    raw = np.frombuffer(intro.readframes(intro.getnframes()), '<i2').reshape(-1, 2)
    title = raw[::2].mean(axis=1, keepdims=True) / 32768
save(RUNTIME / 'ghost-bride-title.wav', title, RATE // 2)
print(f'Battle loop: {len(score) / RATE:.2f} s, stereo master and mono web mixes.')
