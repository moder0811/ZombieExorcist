"""Render the original instrumental demo for Yin Wedding Banquet."""
import wave
from pathlib import Path

import numpy as np

RATE = 44100
BEAT = 60 / 82
LENGTH = 36 * BEAT + 3.5
RANDOM = np.random.default_rng(609)
mix = np.zeros((int(RATE * LENGTH), 2), dtype=np.float64)


def add(signal, start, gain, pan):
    frame = int(start * RATE)
    end = min(len(mix), frame + len(signal))
    balance = (pan + 1) * np.pi / 4
    mix[frame:end, 0] += signal[:end - frame] * gain * np.cos(balance)
    mix[frame:end, 1] += signal[:end - frame] * gain * np.sin(balance)


def note(instrument, key, start, beats, gain, pan=0):
    hz = 440 * 2 ** ((key - 69) / 12)
    length = beats * BEAT
    tail = 1.6 if instrument == 'bell' else 1.25 if instrument == 'pad' else 0.5
    t = np.arange(int((length + tail) * RATE)) / RATE
    p = 2 * np.pi * hz * t
    release = np.exp(-np.maximum(0, t - length) * 12)

    if instrument == 'bell':
        partials = ((1, .70, 2.1), (2.01, .35, 2.8), (2.79, .23, 3.5), (4.16, .12, 6), (5.42, .09, 9))
        voice = sum(a * np.exp(-t * decay) * np.sin(p * mult) for mult, a, decay in partials)
        voice *= 1 - np.exp(-t * 140)
    elif instrument == 'pluck':
        voice = (.7 * np.sin(p) + .28 * np.sin(p * 2.003) + .18 * np.sin(p * 3.002)
                 + .12 * np.exp(-t * 24) * np.sin(p * 5.014))
        voice *= (1 - np.exp(-t * 120)) * np.exp(-t * 3.3) * release
    elif instrument == 'pad':
        voice = .67 * np.sin(p) + .23 * np.sin(p * 1.004) + .13 * np.sin(p * 2.005)
        voice *= np.minimum(1, t / 0.57) * np.exp(-np.maximum(0, t - length) * 4) * (0.75 + .25 * np.sin(t * 1.7))
    else:
        noise = RANDOM.standard_normal(t.size)
        soft = np.convolve(noise, np.ones(20) / 20, mode='same')
        voice = np.sin(2 * np.pi * (42 * t + (1 - np.exp(-t * 31)) * 0.72)) * np.exp(-t * 10)
        voice += soft * np.exp(-t * 28) * 0.46
        voice *= 1 - np.exp(-t * 240)
    fade = min(int(RATE * 0.085), len(voice))
    voice[-fade:] *= np.linspace(1, 0, fade)
    add(voice, start * BEAT, gain, pan)


def legato_reed(melody):
    end = (melody[-1][0] + melody[-1][2]) * BEAT + 0.88
    t = np.arange(int(end * RATE), dtype=np.float64) / RATE
    pitch = np.full_like(t, melody[0][1], dtype=np.float64)
    volume = np.zeros_like(t)
    first = int(melody[0][0] * BEAT * RATE)
    volume[first:] = 0.82
    previous = melody[0][1]
    for beat, key, span in melody:
        frame = int(beat * BEAT * RATE)
        glide = min(int((0.083 if abs(key - previous) < 5 else 0.113) * RATE), len(t) - frame)
        transition = np.linspace(0, 1, glide)
        eased = transition * transition * (3 - 2 * transition)
        pitch[frame:frame + glide] = previous + (key - previous) * eased
        pitch[frame + glide:] = key
        tail = np.arange(len(t) - frame) / RATE
        accent = (0.11 + span * 0.025) * np.exp(-tail * 6.4)
        volume[frame:] += accent * (1 - np.exp(-tail * 36))
        previous = key

    start_time = melody[0][0] * BEAT
    attack = np.clip((t - start_time) / 0.28, 0, 1)
    release = np.clip((end - t) / 0.88, 0, 1)
    phrasing = 0.83 + 0.13 * np.sin((t / BEAT - 1) * 2 * np.pi / 8)
    for rest_beat in (12.1, 23.1, 31.65):
        phrasing *= 1 - .25 * np.exp(-((t - rest_beat * BEAT) / 0.22) ** 2)
    vibrato = 0.12 * np.sin(2 * np.pi * 5.25 * t) * attack
    frequency = 440 * 2 ** ((pitch + vibrato - 69) / 12)
    phase = (2 * np.pi / RATE) * np.cumsum(frequency)
    sound = (.77 * np.sin(phase) + .16 * np.sin(phase * 2 + .18)
             + .075 * np.sin(phase * 3) + .026 * np.sin(phase * 5))
    sound *= volume * phrasing * attack ** 1.5 * release ** 1.6
    add(sound, 0, .22, -.13)


# The rising minor third and falling semitone return in the middle and the coda.
motif = [
    (1, 62, 1), (2.5, 65, .65), (3.25, 69, .69),
    (4, 72, 1.25), (5.5, 70, .67), (6.25, 69, 1.25),
    (8, 65, .72), (9, 67, .80), (10, 63, .67), (11, 62, .9),
    (13, 62, .60), (14, 65, .60), (14.75, 69, .72), (15.5, 72, .45),
    (16, 74, 1.1), (17.3, 77, .68), (18.05, 76, .45), (18.55, 75, .42), (19, 74, .92),
    (20, 70, .85), (21.2, 69, .76), (22, 65, 1.4),
    (24, 62, .8), (25.15, 65, .7), (26, 69, .78), (27.05, 72, .80),
    (28, 75, .70), (29, 74, 1.15), (30.5, 69, 1.15), (32, 65, .9), (33.6, 62, 1.8),
]
legato_reed(motif)

chords = [(38, 50, 53, 57), (34, 46, 53, 58), (39, 51, 55, 58), (38, 50, 53, 57),
          (34, 46, 53, 57), (36, 48, 55, 60), (38, 50, 53, 57), (39, 51, 55, 58),
          (38, 50, 53, 57)]
for bar, (root, low, mid, high) in enumerate(chords):
    beat = 4 * bar
    for pitch, volume, pan in [(root, .12, 0), (low, .06, -.38), (mid, .045, .4), (high, .033, .25)]:
        note('pad', pitch, beat, 3.82, volume, pan)
    for slot, pitch in [(0, low), (.8, mid), (1.5, high), (2.35, mid), (3.2, high)]:
        note('pluck', pitch, beat + slot, .65, .12 if bar > 2 else .075, .44)
    if 2 <= bar <= 7:
        for hit in ((0, .21), (2.25, .16), (3.45, .085)):
            note('drum', 36, beat + hit[0], .25, hit[1], -.06)

for beat, pitch, gain in [(0, 74, .24), (2, 81, .10), (6.7, 77, .14), (11.8, 75, .21),
                          (15.8, 86, .18), (19.85, 82, .13), (24, 74, .20), (27.8, 87, .15),
                          (31.8, 81, .12), (35.5, 74, .20)]:
    note('bell', pitch, beat, .85, gain, .20)

# Cross-channel reflections keep the center open for the melody and sound effects.
dry = mix.copy()
for delay, gain in [(.091, .14), (.147, .11), (.237, .09), (.383, .06), (.592, .04)]:
    samples = int(delay * RATE)
    mix[samples:] += dry[:-samples, ::-1] * gain
fade = int(RATE * 1.7)
mix[-fade:] *= np.linspace(1, 0, fade)[:, None]
mix = np.tanh(mix * 1.45)
mix *= 0.84 / np.max(np.abs(mix))
pcm = (mix * 32767).astype('<i2')

destination = Path(__file__).with_name('ghost-bride-theme-demo-v02.wav')
with wave.open(str(destination), 'wb') as output:
    output.setparams((2, 2, RATE, len(pcm), 'NONE', ''))
    output.writeframes(pcm.tobytes())
print(f'{destination.name}: {len(pcm) / RATE:.1f}s, stereo {RATE} Hz, peak {np.max(np.abs(mix)):.2f}')
