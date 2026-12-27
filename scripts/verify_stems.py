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
            assert np.min(gaps) >= (.0649 if (diff == "hard" and not manual) else .11299 if manual else .251 if diff=="easy" else .0649)
        if diff == "hard" and not manual:
            divs = (1, 2, 3, 4)
            for n in notes:
                assert any(abs(n["at"] * d - round(n["at"] * d)) <= 1e-3 * d for d in divs), f"off-grid note {n}"
            last_hand = [-1e9, -1e9]
            for i, n in enumerate(notes):
                h = n["lane"] // 2
                dt_hand = (n["at"] - last_hand[h]) * meta["beatSec"]
                assert dt_hand <= 1e-4 or dt_hand >= 0.1195, f"same-hand rapid jack: {dt_hand*1000:.1f}ms at {n}"
                last_hand[h] = n["at"]
                if i > 0 and abs(notes[i-1]["at"] - n["at"]) < 1e-4:
                    assert (notes[i-1]["lane"] // 2) != h, f"same-hand chord: {notes[i-1]} + {n}"
        by_section = {}
        for n in notes:
            by_section.setdefault(n["section"], Counter())[n["source"]] += 1
        print("lead parts", {key: counts.most_common(1)[0][0] for key,counts in by_section.items()})
        pairs = set()
        fills = [n for n in notes if n["source"] == "fill"]
        if diff == "hard":
            assert len(fills) >= 8, f"expected pre-chorus fills in hard, got {len(fills)}"
            # Check alternating hands inside consecutive fill notes.
            for a, b in zip(fills, fills[1:]):
                if (b["at"] - a["at"]) * meta["beatSec"] < 0.45:
                    assert (a["lane"] // 2) != (b["lane"] // 2), f"fill did not alternate hands: {a} -> {b}"
            counter_taps = 0
            for h in notes:
                if h["duration"] <= 0:
                    continue
                for o in notes:
                    if h["at"] + 0.1 < o["at"] < h["at"] + h["duration"] - 0.1 and (o["lane"] // 2) != (h["lane"] // 2):
                        counter_taps += 1
            assert counter_taps > 0, "expected opposite-hand counter-taps during hard holds"
            print("fill count", len(fills), "hold counter taps", counter_taps)
        for t, n in zip(times, notes):
            if n["source"] in ("manual", "fill"):
                continue
            if n["chordCount"] == 2:
                # Strictly quantized grid notes may sit ~35-75ms from live-played drum peaks.
                assert n["source"] == "drums" and min(abs(drum-t)) < .085
                pairs.add(t)
            if n["duration"] and n["source"] == "vocals":
                v = words[np.argmin(abs(starts-t))]
                assert abs(v["t"]-t) < .085
                assert v["end"] >= t+n["duration"]*meta["beatSec"]-.001
        print(len(pairs), "drum pairs", Counter(n["type"] for n in notes))


if __name__ == "__main__":
    main()
