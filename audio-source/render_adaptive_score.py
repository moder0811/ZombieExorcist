"""Render original Ghost Bride music using CC0 cello samples and synthesized ritual percussion."""
from pathlib import Path
import wave

import numpy as np

HERE = Path(__file__).parent
OUT = HERE.parent / "public/audio/bride"
RATE = 24000
BEAT = 0.5
OUT.mkdir(parents=True, exist_ok=True)


def read_sample(name):
    with wave.open(str(HERE / "samples" / name), "rb") as source:
        raw = source.readframes(source.getnframes())
        width = source.getsampwidth()
        if width == 2:
            samples = np.frombuffer(raw, "<i2").astype(float) / 32768
        else:
            assert width == 3
            parts = np.frombuffer(raw, "uint8").reshape(-1, 3).astype("int32")
            values = parts[:, 0] | parts[:, 1] << 8 | parts[:, 2] << 16
            samples = ((values ^ 0x800000) - 0x800000) / 8388608
        return samples.reshape(-1, source.getnchannels()).mean(axis=1), source.getframerate()


def save(name, samples, rate=RATE):
    with wave.open(str(OUT / (name + ".wav")), "wb") as out:
        out.setparams((1, 2, rate, len(samples), "NONE", ""))
        out.writeframes((np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes())


SAMPLES = {kind: read_sample(file) for kind, file in
           [("pluck", "cello-pizz.wav"), ("bow", "cello-vibrato.wav")]}


class Score:
    def __init__(self, beats, loop=True):
        self.data = np.zeros(round(beats * BEAT * RATE))
        self.loop = loop
        self.rng = np.random.default_rng(1642)

    def note(self, kind, beat, midi, length, gain):
        t = np.arange(round(length * BEAT * RATE)) / RATE
        f = 440 * 2 ** ((midi - 69) / 12)
        if kind in SAMPLES:
            source, rate = SAMPLES[kind]
            positions = t * rate * 2 ** ((midi - 62) / 12)
            signal = np.interp(positions, np.arange(len(source)), source, right=0)
        elif kind == "bell":
            signal = sum(np.sin(2 * np.pi * f * t * partial) * np.exp(-t * decay) * volume
                         for partial, decay, volume in [(1, 2, .65), (2.41, 4, .25), (3.71, 7, .13)])
        else:
            phase = 2 * np.pi * (f * t + 1.4 * (1 - np.exp(-30 * t)))
            signal = np.sin(phase) * np.exp(-8 * t)
            signal += self.rng.normal(0, .16, len(t)) * np.exp(-30 * t)
        envelope = np.minimum(1, t / (.055 if kind == "bow" else .008))
        envelope *= np.clip((len(t) / RATE - t) / .11, 0, 1)
        start = round(beat * BEAT * RATE)
        for delay, wet in [(0, 1), (0.082, .16), (0.177, .09), (0.304, .055)]:
            indexes = start + round(delay * RATE) + np.arange(len(t))
            if self.loop:
                self.data[indexes % len(self.data)] += gain * wet * envelope * signal
            else:
                count = max(0, min(len(t), len(self.data) - indexes[0]))
                self.data[indexes[:count]] += gain * wet * envelope[:count] * signal[:count]

    def export(self, name):
        save(name, np.tanh(self.data * 1.3) * .88)


THEMES = [
    [(0, 62, 1.55), (2, 65, .8), (3.25, 69, .65), (4, 70, 1.3), (5.75, 69, .95), (7, 63, .8)],
    [(0, 62, .65), (.75, 65, .65), (1.5, 69, 1.15), (3, 74, .75), (4, 73, 1.25),
     (5.75, 70, .7), (6.5, 69, .65), (7.25, 65, .65)],
]
ROOTS = [(50, 46, 51, 45, 50, 53, 46, 45), (50, 51, 46, 45, 50, 48, 46, 45)]
for phase in (0, 1):
    stage = Score(32)
    for bar, root in enumerate(ROOTS[phase]):
        beat = 4 * bar
        stage.note("bow", beat, root, 3.65, .3)
        plucks = [(0, 12), (1.5, 19), (3, 24)] if phase == 0 else [(0, 12), (.75, 19), (1.5, 24), (2.5, 19), (3.25, 12)]
        for offset, interval in plucks:
            stage.note("pluck", beat + offset, root + interval, 1.15, .52)
        drums = [(0, .26), (2.5, .13)] if phase == 0 else [(0, .39), (1.5, .23), (2.25, .32), (3.5, .2)]
        for offset, gain in drums:
            stage.note("drum", beat + offset, 32 + (offset != 0) * 5, .85, gain)
        if bar % 2 == 0:
            phrase = THEMES[phase] if bar % 4 == 0 else THEMES[1 - phase]
            for offset, pitch, length in phrase:
                stage.note("bow", beat + offset, pitch + 5 * phase, length, .72)
                stage.note("pluck", beat + offset + .08, pitch + 12, .9, .18)
        if bar in (0, 3, 7):
            stage.note("bell", beat + (0 if bar == 0 else 3.5), 74 + 5 * phase, 2.4, .12)
    stage.export(f"phase-{phase + 1}")

pressure = Score(4)
for at, midi, gain in [(0, 38, .24), (.75, 46, .12), (1.5, 42, .18), (2, 38, .21), (2.75, 46, .12), (3.5, 42, .16)]:
    pressure.note("drum", at, midi, .65, gain)
pressure.export("pressure")

for name, pitches in [("turn", [50, 62]), ("win", [69, 65, 62]), ("loss", [62, 63, 50])]:
    ending = Score(7, loop=False)
    for i, pitch in enumerate(pitches):
        ending.note("bell", i * 1.15, pitch, 3.4, .25)
        ending.note("bow", i * 1.15, pitch - 12, 2.5, .45)
    ending.export(name)
