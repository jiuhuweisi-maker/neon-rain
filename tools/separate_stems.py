"""Cache local HTDemucs stems for short-chart analysis only."""
import hashlib
import json
import os
from pathlib import Path
import subprocess

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parents[1]
AUDIO = ROOT / "public/audio/aizo.mp3"
STEMS = ROOT / "artifacts/demucs-short"
NAMES = ("drums", "vocals", "other")


def separate():
    # Keep inference out of the runtime and never publish the stem audio.
    import torch
    from demucs.apply import apply_model
    from demucs.pretrained import get_model
    torch.set_num_threads(min(8, os.cpu_count() or 1))
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = get_model("htdemucs").eval()
    rate = model.samplerate
    print("HTDemucs", device, model.sources, flush=True)
    raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(AUDIO),
                                   "-t", "100", "-ar", str(rate), "-ac", "2", "-f", "f32le", "-"])
    x = torch.from_numpy(np.frombuffer(raw, dtype="<f4").reshape(-1, 2).T.copy())
    mono = x.mean(0)
    mean, std = mono.mean(), mono.std()
    with torch.inference_mode():
        result = apply_model(model, ((x - mean) / std)[None], device=device,
                             shifts=0, overlap=.25, progress=True)[0]*std + mean
    tracks = dict(zip(model.sources, result.cpu().numpy()))
    tracks["other"] += tracks["bass"]
    STEMS.mkdir(parents=True, exist_ok=True)
    for name in NAMES:
        sf.write(STEMS / (name+".wav"), tracks[name].T, rate, subtype="FLOAT")
    info = dict(model="htdemucs", rate=rate, samples=x.shape[1],
                sha256=hashlib.sha256(AUDIO.read_bytes()).hexdigest())
    (STEMS / "source.json").write_text(json.dumps(info), encoding="utf8")


def ensure_stems():
    stamp = STEMS / "source.json"
    if stamp.exists() and all((STEMS / (name+".wav")).exists() for name in NAMES):
        info = json.loads(stamp.read_text(encoding="utf8"))
        if info["sha256"] == hashlib.sha256(AUDIO.read_bytes()).hexdigest():
            return STEMS
    separate()
    return STEMS


if __name__ == "__main__":
    print(ensure_stems())
