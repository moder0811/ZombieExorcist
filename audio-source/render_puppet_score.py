"""Render the two synchronized paper workshop battle loops."""
from pathlib import Path
import wave

import numpy as np


RATE = 24000
BEAT = 60 / 108
FRAMES = round(32 * BEAT * RATE)
OUT = Path(__file__).resolve().parents[1] / "public/audio/puppet"
MOTIF = (
    (0, 57), (0.75, 60), (1.5, 64), (2.75, 67), (3.5, 64),
    (4.5, 62), (5.25, 60), (6, 57), (7.25, 55),
)
BASS = (45, 43, 48, 40, 45, 43, 50, 40)


def render(awakened):
    rng = np.random.default_rng(422)
    score = np.zeros(FRAMES)

    def note(kind, beat, midi, duration, level):
        t = np.arange(round(duration * RATE)) / RATE
        freq = 440 * 2 ** ((midi - 69) / 12)
        phase = 2 * np.pi * freq * t
        if kind == "string":
            pitch = phase + np.sin(2 * np.pi * 4.4 * t) * 0.16
            sample = (np.sin(pitch) * np.exp(-3.6 * t)
                      + 0.44 * np.sin(2 * pitch) * np.exp(-10 * t)
                      + 0.20 * np.sin(3 * pitch) * np.exp(-17 * t))
        elif kind == "drone":
            sample = (np.sin(phase) + 0.21 * np.sin(2.003 * phase)) * (0.75 + 0.25 * np.sin(9 * t))
        elif kind == "wood":
            sample = (np.sin(phase) + 0.31 * np.sin(2.71 * phase)) * np.exp(-41 * t)
            sample += rng.normal(0, 0.1, len(t)) * np.exp(-80 * t)
        else:
            sample = np.sin(phase + 15 * (1 - np.exp(-16 * t))) * np.exp(-8 * t)
        envelope = np.minimum(1, t / (0.18 if kind == "drone" else 0.007))
        envelope *= np.clip((duration - t) / (0.22 if kind == "drone" else 0.055), 0, 1)
        start = round(beat * BEAT * RATE)
        for delay, wet in [(0, 1), (0.093, 0.16), (0.23, 0.075)]:
            indexes = start + round(delay * RATE) + np.arange(len(t))
            score[indexes % FRAMES] += sample * envelope * level * wet

    for phrase in range(4):
        for beat, midi in MOTIF:
            pitch = midi + (2 if phrase == 2 else 0)
            note("string", 8 * phrase + beat, pitch, 0.8, 0.25)
            if awakened and beat in (0, 1.5, 4.5, 6):
                note("string", 8 * phrase + beat + .25, pitch + 12, .48, .12)
    for bar, root in enumerate(BASS):
        at = bar * 4
        note("drone", at, root - 12, 2.35, 0.085 if awakened else 0.06)
        for beat in ((0, 1.25, 2.5, 3.5) if awakened else (0, 2.5)):
            note("string", at + beat, root, 0.9, 0.13)
        for beat in ((0.5, 1.75, 2.75, 3.5) if awakened else (1, 3.25)):
            note("wood", at + beat, 76 if beat < 2 else 71, 0.18, 0.13)
        for beat in ((0, 1.5, 2.5, 3.75) if awakened else (0,)):
            note("drum", at + beat, 33, 0.65, 0.24 if awakened else 0.16)
    return np.tanh(score * 1.35) * 0.9


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for phase in (1, 2):
        data = render(phase == 2)
        with wave.open(str(OUT / f"bgm-phase{phase}.wav"), "wb") as output:
            output.setparams((1, 2, RATE, FRAMES, "NONE", ""))
            output.writeframes((data * 32767).astype("<i2").tobytes())
        print(f"phase {phase}: {FRAMES / RATE:.3f}s, peak {np.max(np.abs(data)):.3f}")
