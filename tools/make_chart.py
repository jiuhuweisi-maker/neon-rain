"""Generate AIZO charts. SHORT uses cached local HTDemucs tracks.
First run requires demucs, torch, torchaudio and ffmpeg in addition to the analyzer.
"""
import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from analyze_aizo import generate
from separate_stems import ensure_stems
from chart_segment import CONFIG, RULES_PATH, apply_segments, read


def validate(notes, meta):
    # A long note consumes one hand until its exclusive end, even across lanes.
    busy = []
    peak = 0
    previous = -float("inf")
    for n in notes:
        start = n["at"]
        duration = n.get("duration", 0)
        if start < previous or duration < 0 or n["lane"] not in range(4):
            raise ValueError(f"Invalid note {n}")
        previous = start
        busy = [end for end in busy if end > start]
        busy.append(start + max(duration, .030 / meta["beatSec"]))
        peak = max(peak, len(busy))
        if peak > 2 or meta["firstBeatSec"] + start * meta["beatSec"] < 5:
            raise ValueError(f"Intro or simultaneous-note violation at {start}")
    if not peak:
        raise ValueError("Empty chart")
    return peak


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bpm", type=float, help="override detected quarter-note BPM")
    parser.add_argument("--offset", type=float, help="absolute beat-zero time in seconds")
    parser.add_argument("--out", type=Path, default=ROOT / "public/audio/charts")
    parser.add_argument("--overrides", type=Path, default=CONFIG)
    args = parser.parse_args()
    config = read(args.overrides)
    rules = read(RULES_PATH)
    if args.bpm is not None and not 30 <= args.bpm <= 400:
        parser.error("BPM must be between 30 and 400")
    if args.offset is not None and not -5 <= args.offset <= 5:
        parser.error("offset must be within +/-5 seconds")
    stems = ensure_stems()
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / "source.wav"
        subprocess.run(["ffmpeg", "-v", "error", "-i", str(ROOT / "public/audio/aizo.mp3"),
                        "-ac", "1", "-ar", "22050", str(wav)], check=True)
        data, report = generate(wav, args.bpm, args.offset, stems=stems)
    meta = data["meta"]
    meta["beatSec"] = 60 / meta["bpm"]
    files = {}
    manifest = {"version": 1, "rulesVersion": rules["version"], "referenceBenchmark": rules["referenceChart"]["bvid"], "fullPlayBenchmark": rules["referenceChart"].get("fullPlayBvid", ""), **meta, "sections": data["sections"], "energy1Hz": data["energy1Hz"], "charts": {}, "maxSimultaneousNotes": 0}
    for name, source in (("easy", "simple"), ("hard", "hard")):
        pack = data["charts"][source]
        try:
            pack["short"] = apply_segments(pack["short"], manifest, config, name)
        except (ValueError, KeyError, TypeError) as exc:
            parser.error(f"{name} override: {exc}")
        peak = max(validate(pack[key], meta) for key in ("short", "full"))
        manifest["maxSimultaneousNotes"] = max(peak, manifest["maxSimultaneousNotes"])
        path = name + ".json"
        files[path] = pack
        manifest["charts"][name] = {"file": path, "maxSimultaneousNotes": peak,
            "counts": {k: len(v) for k,v in pack.items()}, "cleaned": report["cleanedCounts"][source]}
    files["manifest.json"] = manifest
    args.out.mkdir(parents=True, exist_ok=True)
    for filename, payload in files.items():
        dest = args.out / filename
        staged = dest.with_suffix(".json.tmp")
        staged.write_text(json.dumps(payload, ensure_ascii=False, allow_nan=False,
                          indent=2 if filename == "manifest.json" else None), encoding="utf8")
        staged.replace(dest)
    print(json.dumps(manifest["charts"]))


if __name__ == "__main__":
    main()
