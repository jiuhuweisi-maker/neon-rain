"""Measure SHORT against the same separated peaks before and after charting."""
import json
from collections import Counter
from pathlib import Path

import numpy as np
from scipy.signal import find_peaks

from stem_chart import FPS, attacks, load, syllables

ROOT = Path(__file__).resolve().parents[1]
CURRENT = ROOT / 'public/audio/charts'
BEFORE = ROOT / 'artifacts/shinjuku-14/before'
STEMS = ROOT / 'artifacts/demucs-short'


def read(folder, name):
    return json.loads((folder / (name + '.json')).read_text(encoding='utf8'))


def peaks(y, threshold=.48):
    onset, _ = attacks(y)
    return find_peaks(onset, height=threshold, distance=9, prominence=.20)[0] / FPS


def coverage(seconds, times):
    selected = times[(times >= 5.15) & (times < 93.75)]
    return round(100 * float(np.mean([min(abs(seconds - t)) < .030 for t in selected])), 1)


def main():
    vocals = load(STEMS, 'vocals')
    drums = load(STEMS, "drums")
    drum, voice = peaks(drums), peaks(vocals)
    strong_drum, strong_voice = peaks(drums, 1.), peaks(vocals, 1.)
    words = syllables(vocals)
    starts = np.array([v["t"] for v in words])
    for diff in ['easy', 'hard']:
        pack = read(CURRENT, diff)
        if BEFORE.exists():
            assert pack['full'] == read(BEFORE, diff)['full']
        for folder in [BEFORE, CURRENT]:
            if not folder.exists():
                continue
            meta = read(folder, "manifest")
            notes = read(folder, diff)["short"]
            times = np.array([meta["firstBeatSec"] + n["at"] * meta["beatSec"] for n in notes])
            gaps = np.diff(np.unique(times))
            print(folder.name, diff, len(notes), '30ms coverage %', coverage(times, drum), coverage(times, voice),
                  'strong D/V', coverage(times, strong_drum), coverage(times, strong_voice),
                  'gaps <135ms', int(np.sum(gaps < .135)))
        manual = any(n["source"]=="manual" for n in notes)
        if len(gaps):
            assert np.min(gaps) >= (.11299 if manual else .251 if diff=="easy" else .121)
        by_section = {}
        for n in notes:
            by_section.setdefault(n["section"], Counter())[n["source"]] += 1
        print("lead parts", {key: counts.most_common(1)[0][0] for key,counts in by_section.items()})
        pairs = set()
        for t, n in zip(times, notes):
            if n["source"]=="manual":
                continue
            if n["chordCount"] == 2:
                assert n["source"] == "drums" and min(abs(drum-t)) < .035
                pairs.add(t)
            if n["duration"]:
                v = words[np.argmin(abs(starts-t))]
                assert n["source"] == "vocals" and abs(v["t"]-t) < .055
                assert v["end"] >= t+n["duration"]*meta["beatSec"]-.001
        print(len(pairs), "drum pairs", Counter(n["type"] for n in notes))


if __name__ == "__main__":
    main()
