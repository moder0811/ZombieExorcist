"""Render licensed Kokoro Mandarin dry lines. Run with sherpa-onnx and the Kokoro v1.1 int8 bundle."""
from argparse import ArgumentParser
from pathlib import Path
import wave

import numpy as np
import sherpa_onnx

parser = ArgumentParser(description=__doc__)
parser.add_argument("model_dir", type=Path)
args = parser.parse_args()
root = args.model_dir
model_path = root / "model.int8.onnx"
if not model_path.is_file():
    model_path = root / "model.onnx"
model = sherpa_onnx.OfflineTtsConfig(
    model=sherpa_onnx.OfflineTtsModelConfig(
        kokoro=sherpa_onnx.OfflineTtsKokoroModelConfig(
            model=str(model_path),
            voices=str(root / "voices.bin"),
            tokens=str(root / "tokens.txt"),
            lexicon=",".join(str(root / name) for name in ("lexicon-us-en.txt", "lexicon-zh.txt")),
        ),
        num_threads=2,
    ),
)
if not model.validate():
    raise ValueError("Invalid Kokoro model directory")
tts = sherpa_onnx.OfflineTts(model)
rate = tts.sample_rate
dest = Path(__file__).resolve().parents[1] / "public/audio/bride"
dest.mkdir(parents=True, exist_ok=True)

lines = {
    "entry": [("吉时已到。", .94, .25), ("你来迟了。", .88, 0)],
    "retort": [("你这淫贼！", 1.12, 0)],
    "turn": [("既来了，", .97, .18), ("就留下喝杯喜酒。", .90, 0)],
}

for name, phrases in lines.items():
    pieces = []
    for phrase, speed, pause in phrases:
        result = tts.generate(phrase, sid=3, speed=speed)
        audio = np.array(result.samples, dtype=float)
        audible = np.flatnonzero(np.abs(audio) > .009)
        if len(audible):
            audio = audio[max(0, audible[0] - 288):audible[-1] + 480]
        edge = min(144, len(audio) // 2)
        ramp = np.linspace(0, 1, edge)
        if edge:
            audio[:edge] *= ramp
            audio[-edge:] *= ramp[::-1]
        pieces.append(audio)
        pieces.append(np.zeros(round(rate * pause)))
    dry = np.concatenate(pieces)
    peak = np.max(np.abs(dry), initial=0)
    if peak < .01:
        raise ValueError(f"No voice output for {name}")
    pcm = (dry * (.73 * 32767 / peak)).astype("<i2")
    with wave.open(str(dest / f"voice-{name}.wav"), "wb") as file:
        file.setparams((1, 2, rate, len(pcm), "NONE", ""))
        file.writeframes(pcm.tobytes())
    print(f"{name}: {len(pcm) / rate:.2f} s")
