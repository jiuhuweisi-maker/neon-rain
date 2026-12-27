"""Short chart: drum-anchored grid, vocal articulation and contour, backing accents."""
import json
from pathlib import Path
import numpy as np
import soundfile as sf
import librosa
from scipy.ndimage import gaussian_filter1d, median_filter, maximum_filter1d
from scipy.signal import find_peaks, resample_poly
from bisect import bisect_right

from accents import measure_grid

RULES_PATH = Path(__file__).resolve().parents[1] / "tools/chart_rules.json"


def load_rules():
    return json.loads(RULES_PATH.read_text(encoding="utf-8-sig"))

SR = 22050
HOP = 220
FPS = SR / HOP


def load(folder, name):
    samples, rate = sf.read(folder / (name + ".wav"), dtype="float32")
    if samples.ndim == 2:
        samples = samples.mean(axis=1)
    return resample_poly(samples, SR, rate)


def relative(x, percentile=96):
    return np.clip(x / max(1e-7, np.percentile(x, percentile)), 0, 2)


def attacks(y):
    # Centered flux catches consonants even when the preceding vowel is still loud.
    spectrum = np.abs(librosa.stft(y, n_fft=1024, hop_length=HOP))[5:320]
    rms = relative(np.linalg.norm(spectrum, axis=0), 92)
    flux = np.maximum(0, np.diff(np.sqrt(spectrum), axis=1)).sum(axis=0)
    flux = relative(gaussian_filter1d(np.r_[flux, 0], 1))
    rise = np.pad(np.maximum(0, rms[4:] - rms[:-4]), 2)
    return .68*flux + .32*relative(rise), rms


def drum_edges(y):
    """Find the attack before a kick resonates. Do not promote isolated hats."""
    hop = 88  # ~4 ms, separate from the slower vowel envelope
    spec = np.abs(librosa.stft(y, n_fft=512, hop_length=hop))
    def flux(lo, hi):
        band = np.sqrt(spec[lo:hi])
        diff = np.maximum(0, band[:, 2:] - band[:, :-2]).sum(axis=0)
        return relative(gaussian_filter1d(diff, 1.1), 98)
    low, body, top = flux(1, 6), flux(6, 52), flux(52, 195)
    power = .49*low + .29*body + .22*top
    peaks = find_peaks(power, height=.2, prominence=.1, distance=18)[0]
    return (peaks+1)*hop/SR, power[peaks], low[peaks], np.sqrt(body[peaks]*top[peaks])


def syllables(y):
    onset, rms = attacks(y)
    hz = librosa.yin(y, sr=SR, fmin=82, fmax=850, frame_length=1536, hop_length=HOP)
    pitch = median_filter(librosa.hz_to_midi(hz), size=7)
    audible = maximum_filter1d(rms, size=6) > .15
    peaks = find_peaks(onset, height=.31, distance=11, prominence=.17)[0]
    peaks = [p for p in peaks if max(rms[p:p+10])>.25]
    events = []
    for index, p in enumerate(peaks):
        stop = min(len(rms), p+115, peaks[index+1] if index+1<len(peaks) else len(rms))
        gaps = np.flatnonzero(~audible[p+5:stop])
        end = p+5+int(gaps[0]) if gaps.size else stop
        # Require a continuous voiced body; a breathing gap marks the final syllable.
        body = pitch[p+4:end][rms[p+4:end]>.18]
        if len(body)<3:
            continue
        tail = end+10<len(rms) and np.mean(rms[end:end+10])<.16
        # A backing harmony may continue through a lead-vocal breath.
        if stop-p>=31 and np.mean(rms[stop-7:stop])<.38*max(rms[p:stop]):
            tail = True
        head_pitch = float(np.median(body[:10]))
        bend = float(np.median(body[-9:]) - head_pitch)
        sustained = len(body)>=26 and len(body)>.72*(end-p) and np.percentile(abs(np.diff(body)),85)<1.6
        # Prefer a consonant followed by a stable vowel over breath or bleed.
        confidence = min(1., len(body)/8)*min(1., float(np.median(rms[p+3:end]))/.45)
        pickup = p<10 or p==peaks[0] or np.mean(rms[max(0,p-10):p-2])<.16
        events.append(dict(t=p/FPS, voice=float(onset[p]), pitch=head_pitch,
                           pickup=pickup, confidence=confidence,
                           bend=bend, tail=tail, end=end/FPS if sustained else 0))
    return events


def candidates(folder, grid, beat, origin, auto_phase):
    drums = load(folder, "drums")
    voice = syllables(load(folder, "vocals"))
    backing, _ = attacks(load(folder, "other"))
    grid = [dict(g) for g in grid if g["t"] < 95]
    measure_grid(drums, SR, grid, beat, origin, auto_phase)
    edges, power, kick, snare = drum_edges(drums)
    times = np.array([origin + g["pos"]*beat for g in grid])
    rows = []
    for t, g in zip(times, grid):
        k = round(t*FPS)
        near = np.flatnonzero(abs(edges-t) < min(.036, .12*beat))
        d, family, dt = 0., "", float(t)
        if len(near):
            i = near[np.argmax(power[near])]
            d = float(.75*power[i] + .25*min(1.4, max(kick[i], snare[i])))
            family = "kick" if kick[i] >= snare[i] else "snare"
            if auto_phase:
                dt += .84*float(edges[i]-t)
        rows.append(dict(t=dt, gridAt=g["at"], sec=g["sec"], drum=d, family=family,
                         other=float(max(backing[k-2:k+3])), voice=0., end=0., tail=False,
                         pickup=False, confidence=0.))
    for v in voice:
        j = int(np.argmin(abs(times-v["t"])))
        if abs(times[j]-v["t"]) > .055 or rows[j]["voice"] >= v["voice"]:
            continue
        row = rows[j]
        row["vocal_t"] = v["t"] if auto_phase else row["t"]
        row.update({k: value for k, value in v.items() if k != "t"})

    # Decide which part leads over four beats, smoothing across bar boundaries.
    # A phrase can continue through a weak snare without changing lanes for it.
    for i, r in enumerate(rows):
        # A syllable can fall across the boundary between two grid cells.
        # Only associate clearly articulated vowels with a nearby drum.
        r["shared_t"] = min((x["vocal_t"] for x in rows[max(0,i-1):i+2]
                            if auto_phase and x["voice"]>.85 and x["confidence"]>.75),
                           key=lambda t: abs(t-r["t"]), default=r["t"])
        window = rows[max(0,i-7):i+9]
        drums = sum(min(1., x["drum"]) for x in window if x["drum"]>.45)
        sung = sum(min(1., x["voice"])*x["confidence"] for x in window if x["voice"]>.48)
        r["melodic"] = sung > max(1.1, drums*1.08)
        # A run of accented offbeats between consecutive drum hits is a
        # call-and-response even if the surrounding bar is drum-led.
        r["answer"] = (r["gridAt"]%1 == .5 and 2 <= i < len(rows)-2
                       and min(rows[i-2]["drum"], rows[i+2]["drum"])>.45
                       and r["confidence"]>.75)
    return rows


def select_rhythm(rows, limit, hard, beat, origin, cfg=None):
    cfg = cfg or load_rules()["difficulties"]["hard" if hard else "simple"]
    choices = []
    for r in rows:
        d, a, q = r["drum"], r["other"], r["gridAt"]
        quarter, eighth = q%1 == 0, q%.5 == 0
        if not hard and not quarter:
            continue
        hot = r["sec"].startswith("chorus")
        melodic = r["melodic"]
        v = r["voice"]*(.55+.45*r["confidence"])
        phrase = r["pickup"] or r["tail"] or bool(r["end"])
        anchor = d >= (.42 if quarter else .62 if eighth else .92)
        # Drums own strong beats. Only a clear sung gesture may take the lead
        # there, and it still lands on the drum if both attacks coincide.
        vocal = v >= (.38 if melodic else .58) - .12*phrase
        vocal &= melodic or phrase or r["answer"] or v>.86
        vocal &= not anchor or (phrase and v>.55 and d<1.12) or (melodic and v>d*1.15)
        if not eighth and (not vocal or v<.68) and not anchor:
            continue
        if vocal:
            source = "vocals"
            t = r["vocal_t"]
            if d>.30 and abs(t-r["t"])<.045:
                t = r["t"] + (.3 if anchor else .5)*(t-r["t"])
            elif eighth:
                # Tighten the gaps in sung runs, retaining the actual phrasing.
                t += .22*(r["t"]-t)
        elif anchor or (d>.29 and quarter):
            source, t = "drums", r["t"]
            delta = r["shared_t"] - t
            if abs(delta)<.055:
                t += max(-.016, min(.016, .35*delta))
        elif eighth and a>(1.03 if hard else 1.2) and not melodic and d<.29:
            source, t = "other", r["t"]
        else:
            continue
        if not 5 <= t <= origin+limit*beat:
            continue
        weight = .28*quarter + .10*eighth
        if source=="drums":
            weight += .6 + d + .25*hot
        elif source=="vocals":
            weight += .44 + v + .33*phrase + .19*melodic
        else:
            weight += .35*a
        if anchor:
            weight += .7 + .45*min(1.,d)
        choices.append((t,weight,dict(r, t=t, source=source)))

    # Maximum-weight non-overlapping sequence. A locally loud syllable must
    # not erase both surrounding beats. Backtrack without moving their times.
    choices.sort(key=lambda x:x[0])
    times = [x[0] for x in choices]
    gap = cfg["minGapSec"]
    scores, links = [0.], []
    for i, (t, weight, _) in enumerate(choices):
        prev = bisect_right(times, t-gap, 0, i)
        take = scores[prev]+weight > scores[i]
        links.append(prev if take else None)
        scores.append(scores[prev]+weight if take else scores[i])
    selected = []
    i = len(choices)
    while i:
        prev = links[i-1]
        if prev is not None:
            selected.append(choices[i-1][2])
        i = i-1 if prev is None else prev
    return selected[::-1]


def snap_beat(at, divisors=(1, 2, 3, 4)):
    """Snap a beat position to the nearest allowed subdivision grid (4/8/12/16th)."""
    best = None
    best_err = float("inf")
    for d in divisors:
        val = round(at * d) / d
        err = abs(val - at)
        if err < best_err - 1e-9:
            best_err = err
            best = val
    return round(best, 6)


def floor_beat(dur, divisors=(1, 2, 4)):
    """Floor a hold duration onto the largest allowed beat grid <= dur."""
    best = 0.0
    for d in divisors:
        val = (int(dur * d + 1e-9)) / d
        if val > best:
            best = val
    return round(best, 6)


def is_on_grid(at, divisors=(1, 2, 3, 4), tol=1e-3):
    return any(abs(at * d - round(at * d)) <= tol * d for d in divisors)


def build_drum_fills(rows, fill_cfg, trill_cfg, keys, beat, origin, limit):
    """Build professional 4K pre-chorus fills: 8th scatter lead-in + strict 16th alternating trill."""
    if not fill_cfg.get("enabled"):
        return [], []
    prefixes = tuple(fill_cfg.get("targetSectionPrefixes", ("chorus", "drop")))
    anchors = []
    prev_sec = ""
    for r in rows:
        sec = r["sec"]
        if sec.startswith(prefixes) and not prev_sec.startswith(prefixes):
            anchors.append((float(round(r["gridAt"])), sec))
        prev_sec = sec

    lead = float(fill_cfg.get("leadBeats", 4))
    eighth_beats = float(fill_cfg.get("eighthBeats", 2))
    trill_beats = float(fill_cfg.get("trillBeats", 2))
    if eighth_beats + trill_beats > lead + 1e-6:
        eighth_beats = max(0.0, lead - trill_beats)
    step8 = float(fill_cfg.get("stepBeats", 0.5))
    step16 = float(fill_cfg.get("trillStepBeats", 0.25))
    scatter_pat = fill_cfg.get("handPattern", [0, 2, 1, 3])
    trill_pairs = fill_cfg.get("trillPairs", trill_cfg.get("pairs", [[1, 2], [0, 3]]))
    end_flick = bool(fill_cfg.get("endWithFlick", True))
    fill_notes, zones = [], []
    for fi, (anchor, sec) in enumerate(anchors):
        start_b = max(0.0, anchor - lead)
        if origin + start_b * beat < 5.15 or anchor > limit - 0.5:
            continue
        zones.append((start_b, anchor))
        mid_b = start_b + eighth_beats
        events = []
        # Part 1: 8th scatter (ends on right hand K=3 so hand-off to left hand F/D is smooth).
        b = start_b
        s_idx = 0
        while b < mid_b - 1e-4:
            events.append((round(b, 6), int(scatter_pat[s_idx % len(scatter_pat)])))
            b += step8
            s_idx += 1
        # Part 2: strict 16th alternating trill (F-J-F-J / D-K-D-K), spacing = 60 / BPM / 4.
        pair = trill_pairs[fi % len(trill_pairs)]
        first_lane, second_lane = int(pair[0]), int(pair[1])
        if events and (events[-1][1] // 2) == (first_lane // 2):
            first_lane, second_lane = second_lane, first_lane
        b = mid_b
        t_idx = 0
        while b < anchor - 1e-4:
            lane = first_lane if t_idx % 2 == 0 else second_lane
            events.append((round(b, 6), lane))
            b += step16
            t_idx += 1
        for idx, (at, lane) in enumerate(events):
            is_last = idx == len(events) - 1
            kind = "flick" if (end_flick and is_last) else "tap"
            fill_notes.append(dict(
                at=at, gridAt=at, lane=lane, key=keys[lane],
                type=kind, duration=0.0, nodes=None, tutorial=False,
                section=sec, source="fill",
            ))
    return fill_notes, zones


def build_chorus_bursts(rows, trill_cfg, keys, beat, limit, existing_zones):
    """Add compact 4-step 16th alternating trill bursts inside mid-chorus peaks."""
    burst_steps = int(trill_cfg.get("chorusBurstSteps", 4))
    if burst_steps < 2:
        return [], []
    step16 = float(trill_cfg.get("stepBeats", 0.25))
    pairs = trill_cfg.get("pairs", [[1, 2], [0, 3]])
    spans = []
    cur_sec, cur_start, cur_end = "", None, None
    for r in rows:
        sec = r["sec"]
        if sec.startswith(("chorus", "drop")):
            if cur_sec == sec:
                cur_end = float(r["gridAt"])
            else:
                if cur_sec:
                    spans.append((cur_sec, cur_start, cur_end))
                cur_sec, cur_start, cur_end = sec, float(r["gridAt"]), float(r["gridAt"])
        elif cur_sec:
            spans.append((cur_sec, cur_start, cur_end))
            cur_sec = ""
    if cur_sec:
        spans.append((cur_sec, cur_start, cur_end))

    burst_notes, zones = [], []
    for bi, (sec, s_at, e_at) in enumerate(spans):
        if e_at - s_at < 24.0:
            continue
        start_b = round((s_at + (e_at - s_at) * 0.48) * 2) / 2
        end_b = round(start_b + burst_steps * step16, 6)
        if end_b >= limit - 12.0:
            continue
        if any(start_b - 2.0 < z1 and end_b + 2.0 > z0 for z0, z1 in existing_zones + zones):
            continue
        pair = pairs[(bi + 1) % len(pairs)]
        zones.append((start_b, end_b))
        for k in range(burst_steps):
            at = round(start_b + k * step16, 6)
            lane = int(pair[k % 2])
            kind = "flick" if k == burst_steps - 1 else "tap"
            burst_notes.append(dict(
                at=at, gridAt=at, lane=lane, key=keys[lane],
                type=kind, duration=0.0, nodes=None, tutorial=False,
                section=sec, source="fill",
            ))
    return burst_notes, zones


def build_outro_stream(stream_start, finish_start, fill_cfg, outro_cfg, trill_cfg, keys, beat, limit):
    """Build outro climax stream: 8th scatter lead-in followed by strict 16th alternating trill."""
    scatter_pat = outro_cfg.get("streamHandPattern", [0, 2, 1, 3])
    use_trill = bool(outro_cfg.get("streamUseTrillTail", True))
    step16 = float(fill_cfg.get("trillStepBeats", 0.25))
    s_start = round(stream_start * 2) / 2
    s_end = min(limit - 0.5, round(finish_start * 2) / 2)
    if s_end - s_start < 4.0:
        return [], None
    trill_len = 2.0 if (use_trill and s_end - s_start >= 4.0) else 0.0
    mid_b = s_end - trill_len
    events = []
    b = s_start
    idx = 0
    while b < mid_b - 1e-4:
        events.append((round(b, 6), int(scatter_pat[idx % len(scatter_pat)])))
        b += 0.5
        idx += 1
    if trill_len > 0:
        pair = [1, 2]
        if events and (events[-1][1] // 2) == (pair[0] // 2):
            pair = [2, 1]
        b = mid_b
        k = 0
        while b < s_end - 1e-4:
            events.append((round(b, 6), pair[k % 2]))
            b += step16
            k += 1
    out = []
    for i, (at, lane) in enumerate(events):
        kind = "flick" if i == len(events) - 1 else "tap"
        out.append(dict(
            at=at, gridAt=at, lane=lane, key=keys[lane],
            type=kind, duration=0.0, nodes=None, tutorial=False,
            section="chorus2", source="fill",
        ))
    return out, (s_start, s_end)


def add_hold_counter_taps(notes, keys, beat, origin, limit, release_beats=0.65, min_same_hand_beats=0.40, min_gap_sec=0.125):
    """Ensure hard holds (>=1.0 beats) feature strictly quantized opposite-hand counter-taps."""
    holds = [n for n in notes if n["type"] == "hold" and n["duration"] >= 1.0]
    additions = []
    for h in holds:
        h_start, h_end = h["at"], h["at"] + h["duration"]
        h_hand = h["lane"] // 2
        inside = [
            n for n in notes + additions
            if n["at"] > h_start + 0.1 and n["at"] < h_end - 0.1 and (n["lane"] // 2) != h_hand
        ]
        target_count = 2 if h["duration"] >= 2.0 else 1
        if len(inside) >= target_count:
            continue
        if target_count == 2:
            candidates = [
                snap_beat(h_start + (h_end - h_start) * 0.35, (1, 2)),
                snap_beat(h_start + (h_end - h_start) * 0.68, (1, 2)),
            ]
        else:
            candidates = [snap_beat((h_start + h_end) * 0.5, (1, 2))]
        for idx, cand in enumerate(candidates):
            if len(inside) >= target_count:
                break
            if not (h_start + 0.45 <= cand <= h_end - 0.45) or cand >= limit:
                continue
            if (cand - h_start) * beat < min_gap_sec or (h_end - cand) * beat < min_gap_sec:
                continue
            opp_lanes = [2, 3] if h_hand == 0 else [1, 0]
            opp_lane = opp_lanes[idx % 2]
            conflict = False
            for n in notes + additions:
                if abs((n["at"] - cand) * beat) < min_gap_sec:
                    conflict = True
                    break
                if n["lane"] == opp_lane and abs(n["at"] - cand) < release_beats:
                    conflict = True
                    break
                if (n["lane"] // 2) == (opp_lane // 2) and 1e-4 < abs(n["at"] - cand) < min_same_hand_beats:
                    conflict = True
                    break
                if n["duration"] > 0 and n["at"] - 1e-4 <= cand <= n["at"] + n["duration"] + 1e-4:
                    if (n["lane"] // 2) != h_hand:
                        conflict = True
                        break
            if conflict:
                continue
            new_note = dict(
                at=cand, gridAt=cand, lane=opp_lane, key=keys[opp_lane],
                type="tap", duration=0.0, nodes=None, tutorial=False,
                section=h["section"], source="drums",
            )
            additions.append(new_note)
            inside.append(new_note)
    if additions:
        notes.extend(additions)
        notes.sort(key=lambda n: (n["at"], n["lane"]))


def enforce_4k_ergonomics(notes, keys, beat, hc):
    """Deterministic final pass enforcing 4K comfort invariants on hard charts:
    - no consecutive >= maxConsecutiveSameLane notes on the same lane
    - no same-hand non-chord notes closer than minSameHandStepMs
    - no same-hand simultaneous notes (chords or taps inside same-hand hold)
    """
    max_streak = int(hc.get("maxConsecutiveSameLane", 2))
    min_same_hand_beats = float(hc.get("minSameHandStepMs", 120)) / 1000.0 / beat
    min_release_beats = float(hc.get("minSameLaneReleaseGapMs", 110)) / 1000.0 / beat

    notes.sort(key=lambda n: (n["at"], n["lane"]))

    def active_hands_at(at_val, exclude):
        hands = set()
        for x in notes:
            if x is exclude or x["duration"] <= 0:
                continue
            if x["at"] - 1e-4 <= at_val < x["at"] + x["duration"] + min_release_beats - 1e-4:
                hands.add(x["lane"] // 2)
                if x.get("nodes"):
                    hands.add(x["nodes"][-1]["lane"] // 2)
        return hands

    def is_lane_safe(note_obj, lane):
        hand = lane // 2
        at_val = note_obj["at"]
        if hand in active_hands_at(at_val, note_obj):
            return False
        for x in notes:
            if x is note_obj:
                continue
            if abs(x["at"] - at_val) < 1e-4:
                if (x["lane"] // 2) == hand:
                    return False
                continue
            dt = abs(x["at"] - at_val)
            if x["lane"] == lane and dt < min_release_beats - 1e-4:
                return False
            if x["duration"] > 0 and x["lane"] == lane and x["at"] <= at_val <= x["at"] + x["duration"] + min_release_beats - 1e-4:
                return False
            if (x["lane"] // 2) == hand and dt < min_same_hand_beats - 1e-4:
                return False
        return True

    # 1. Eliminate same-hand rapid jacks on non-chord single notes (keep fills untouched).
    to_drop = set()
    for i, n in enumerate(notes):
        if i in to_drop or n["source"] == "fill" or n["duration"] > 0:
            continue
        is_chord = (i > 0 and abs(notes[i-1]["at"] - n["at"]) < 1e-4) or (i + 1 < len(notes) and abs(notes[i+1]["at"] - n["at"]) < 1e-4)
        if is_chord:
            continue
        bad_hand = False
        for j in range(max(0, i - 4), min(len(notes), i + 5)):
            if j == i or j in to_drop:
                continue
            m = notes[j]
            dt = abs(m["at"] - n["at"])
            if 1e-4 < dt < min_same_hand_beats - 1e-4 and (m["lane"] // 2) == (n["lane"] // 2):
                bad_hand = True
                break
        if bad_hand:
            alt = [l for l in range(4) if (l // 2) != (n["lane"] // 2) and is_lane_safe(n, l)]
            if alt:
                n["lane"] = alt[0]
                n["key"] = keys[alt[0]]
            else:
                to_drop.add(i)
    if to_drop:
        notes[:] = [n for idx, n in enumerate(notes) if idx not in to_drop]

    # 2. Break any >= 3 consecutive same-lane streaks.
    streak_lanes = []
    for i, n in enumerate(notes):
        is_chord = (i > 0 and abs(notes[i-1]["at"] - n["at"]) < 1e-4) or (i + 1 < len(notes) and abs(notes[i+1]["at"] - n["at"]) < 1e-4)
        if is_chord:
            streak_lanes = [n["lane"]]
            continue
        if streak_lanes and streak_lanes[-1] == n["lane"]:
            streak_lanes.append(n["lane"])
        else:
            streak_lanes = [n["lane"]]
        if len(streak_lanes) > max_streak and n["source"] != "fill" and n["duration"] == 0:
            preferred = [l for l in range(4) if l != n["lane"] and (l // 2) != (n["lane"] // 2)] + [n["lane"] ^ 1]
            for l in preferred:
                if is_lane_safe(n, l):
                    n["lane"] = l
                    n["key"] = keys[l]
                    streak_lanes = [l]
                    break


def arrange_short(rows, limit, hard, keys, beat, origin, auto_phase):
    rules = load_rules()
    hc = rules["hardConstraints"]
    quant_cfg = rules.get("quantization", {})
    patterns = rules.get("patterns4k", {})
    trill_cfg = patterns.get("trill16", {})
    scatter_cfg = patterns.get("scatter", {})
    chords_cfg = patterns.get("chords", {})
    stairs_cfg = patterns.get("stairs", {})

    simple_divs = tuple(quant_cfg.get("simpleDivisorsPerBeat", [1]))
    hard_divs = tuple(quant_cfg.get("hardDivisorsPerBeat", [1, 2, 3, 4]))
    divisors = hard_divs if hard else simple_divs

    cfg = rules["difficulties"]["hard" if hard else "simple"]
    hold_cfg = cfg.get("hold", {})
    flick_cfg = cfg.get("flick", {})
    fill_cfg = cfg.get("drumFill", {})
    pacing = cfg.get("sectionPacing", {}) if hard else {}
    verse_cfg = pacing.get("verse", {})
    chorus_cfg = pacing.get("chorus", {})
    outro_cfg = pacing.get("outroClimax", {})
    breather_beats = float(pacing.get("preFillBreatherBeats", 0.0)) if hard else 0.0

    release_beats = float(cfg.get("laneReleaseBeats", 0.65 if hard else 0.60))
    min_same_hand_beats = float(hc.get("minSameHandStepMs", 120)) / 1000.0 / beat
    min_hold_sec = float(hc.get("minHoldMs", 150)) / 1000.0
    min_hold_beats = float(hold_cfg.get("minBeats", 0.75 if hard else 0.85))
    max_hold_beats = float(hold_cfg.get("maxBeats", 3.0))
    hold_cooldown = float(hold_cfg.get("cooldownBeats", 2.0 if hard else 6.0))
    allow_opp_tap = bool(hold_cfg.get("allowOppositeHandTap", hard))
    allow_non_vocal_hold = bool(hold_cfg.get("allowNonVocal", hard))
    non_vocal_min = float(hold_cfg.get("nonVocalDrumOrOtherMin", 0.90))
    max_streak = int(hc.get("maxConsecutiveSameLane", 2))

    scatter_seqs = scatter_cfg.get("sequences", [[0, 2, 1, 3, 0, 3, 1, 2]])
    chord_pairs = chords_cfg.get("preferredSymmetric", [[0, 3], [1, 2]]) + chords_cfg.get("preferredDiagonal", [[0, 2], [1, 3]])
    scatter_cursor = 0
    chord_cursor = 0

    fill_notes, fill_zones = build_drum_fills(rows, fill_cfg, trill_cfg, keys, beat, origin, limit)
    pad_beats = 0.25 if hard else 0.132 / beat

    outro_enabled = hard and bool(outro_cfg.get("enabled", False)) and limit >= float(outro_cfg.get("tailBeats", 28.0)) + 16.0
    outro_start = limit - float(outro_cfg.get("tailBeats", 28.0)) if outro_enabled else limit + 100.0
    stream_start = outro_start + float(outro_cfg.get("flickPhaseBeats", 12.0)) if outro_enabled else limit + 100.0
    finish_start = stream_start + float(outro_cfg.get("streamPhaseBeats", 8.0)) if outro_enabled else limit + 100.0
    if outro_enabled:
        stream_notes, stream_zone = build_outro_stream(stream_start, finish_start, fill_cfg, outro_cfg, trill_cfg, keys, beat, limit)
        if stream_zone:
            fill_notes.extend(stream_notes)
            fill_zones.append(stream_zone)
            stream_start, finish_start = stream_zone

    if hard:
        burst_notes, burst_zones = build_chorus_bursts(rows, trill_cfg, keys, beat, limit, fill_zones)
        fill_notes.extend(burst_notes)
        fill_zones.extend(burst_zones)

    breather_zones = []
    if breather_beats > 0 and fill_zones:
        for z0, _ in fill_zones:
            if z0 >= outro_start - 1.0 or z0 < 24.0:
                continue
            b0 = max(0.0, z0 - breather_beats)
            if z0 - b0 >= 1.0:
                breather_zones.append((b0, z0 - pad_beats))

    if fill_zones or breather_zones:
        filtered_rows = []
        for r in rows:
            g_at = float(r["gridAt"])
            if any(z0 - pad_beats <= g_at < z1 + pad_beats for z0, z1 in fill_zones):
                continue
            if breather_zones and any(b0 <= g_at < b1 for b0, b1 in breather_zones):
                if g_at % 1 != 0 and not r["end"]:
                    continue
            filtered_rows.append(r)
    else:
        filtered_rows = rows

    selected = select_rhythm(filtered_rows, limit, hard, beat, origin, cfg)
    notes = []
    free = [-10.] * 4
    hand_free = [-10., -10.]
    hand_counts = [0, 0]
    prev_pitch, prev_lane, prev_t = None, 1, -10
    last_chord = last_flick = last_hold = hold_end = -10
    active_hold_hand = -1
    last_lane = 2
    lane_streak = 0
    last_emitted_at = -10.0
    pitches = {}

    fill_idx = 0
    fill_notes.sort(key=lambda n: n["at"])

    def flush_fills_up_to(limit_at):
        nonlocal fill_idx, last_flick, last_lane, lane_streak, last_emitted_at
        while fill_idx < len(fill_notes) and fill_notes[fill_idx]["at"] <= limit_at:
            fn = fill_notes[fill_idx]
            fill_idx += 1
            if fn["at"] < max(free) and not allow_opp_tap:
                continue
            notes.append(fn)
            hand_counts[fn["lane"] // 2] += 1
            lane_streak = lane_streak + 1 if fn["lane"] == last_lane else 1
            last_lane = fn["lane"]
            last_emitted_at = fn["at"]
            if fn["type"] == "flick":
                last_flick = fn["at"]
            free[fn["lane"]] = fn["at"] + release_beats
            hand_free[fn["lane"] // 2] = max(hand_free[fn["lane"] // 2], fn["at"] + min_same_hand_beats)

    for r in selected:
        t, d, v, q = r["t"], r["drum"], r["voice"], r["gridAt"]
        source = r["source"]
        if source != "vocals":
            v = 0.
        raw_at = (t - origin) / beat
        at = snap_beat(raw_at, divisors)
        if at * beat + origin < 5.0 or at >= limit - 0.5:
            continue
        if abs(at - last_emitted_at) < 1e-4:
            continue
        flush_fills_up_to(at)
        if abs(at - last_emitted_at) < 1e-4:
            continue
        if any(z0 - pad_beats <= at < z1 + pad_beats for z0, z1 in fill_zones):
            continue

        in_hold = hard and allow_opp_tap and at < hold_end
        if not in_hold:
            active_hold_hand = -1

        available = [
            l for l in range(4)
            if free[l] <= at + 1e-6
            and (not hard or hand_free[l // 2] <= at + 1e-6)
            and (not in_hold or (l // 2) != active_hold_hand)
        ]
        if not available or (not hard and max(free) > at + 1e-6):
            continue

        sec = r["sec"]
        is_verse = hard and sec.startswith(("verse", "bridge"))
        is_chorus = hard and sec.startswith(("chorus", "drop"))
        is_chorus2 = is_chorus and sec.endswith("2")
        in_outro = outro_enabled and at >= outro_start
        in_finish = outro_enabled and at >= finish_start
        in_outro_flick = outro_enabled and outro_start <= at < stream_start
        in_breather = bool(breather_zones) and any(b0 <= at < b1 for b0, b1 in breather_zones)
        hot = sec.startswith("chorus")

        if v:
            pitch = r["pitch"]
            if prev_pitch is None or t - prev_t > 1.1:
                target = 1 if pitch < 62 else 2
            else:
                delta = pitch - prev_pitch
                step_thr = float(stairs_cfg.get("minPitchDeltaSemitones", 0.55))
                target = prev_lane + (1 if delta > step_thr else -1 if delta < -step_thr else 0)
            lane = min(
                available,
                key=lambda l: (
                    lane_streak >= max_streak and l == last_lane,
                    abs(l - target),
                    l // 2 == last_lane // 2,
                    hand_counts[l // 2],
                    free[l],
                ),
            )
            prev_pitch, prev_lane, prev_t = pitch, lane, t
            pitches[at] = pitch
        else:
            seq = scatter_seqs[0]
            wanted = int(seq[scatter_cursor % len(seq)])
            scatter_cursor += 1
            preferred = (0, 3) if r["family"] == "kick" else (1, 2)
            lane = min(
                available,
                key=lambda l: (
                    lane_streak >= max_streak and l == last_lane,
                    l // 2 == last_lane // 2,
                    0 if (hand_counts[l // 2] + 2 <= hand_counts[1 - l // 2]) else 1,
                    l != wanted,
                    l not in preferred,
                    free[l],
                ),
            )

        other = [l for l in available if l // 2 != lane // 2]
        if in_finish:
            chord_thr = float(outro_cfg.get("finishChordDrumThreshold", 0.50))
            chord_cd = float(outro_cfg.get("finishChordCooldownBeats", 0.45))
        elif is_chorus2:
            chord_thr = float(chorus_cfg.get("chorus2ChordDrumThreshold", 0.58))
            chord_cd = float(chorus_cfg.get("chordCooldownBeats", 0.85))
        elif is_chorus:
            chord_thr = float(chorus_cfg.get("chordDrumThreshold", cfg.get("chordDrumThresholdChorus", 0.68)))
            chord_cd = float(chorus_cfg.get("chordCooldownBeats", cfg.get("chordCooldownBeats", 0.95)))
        elif is_verse:
            chord_thr = float(verse_cfg.get("chordDrumThreshold", 0.92))
            chord_cd = float(cfg.get("chordCooldownBeats", 0.95))
        else:
            chord_thr = float(cfg.get("chordDrumThresholdNormal", 0.86))
            chord_cd = float(cfg.get("chordCooldownBeats", 0.95))
        near_fill = any(z0 - pad_beats <= at < z1 + pad_beats for z0, z1 in fill_zones)
        snapped_sec = origin + at * beat
        pair = (
            hard and cfg.get("allowChords", True) and not in_hold and not near_fill and not in_breather
            and source == "drums" and bool(other) and d > chord_thr and q % .5 == 0
            and abs(snapped_sec - t) <= 0.032
            and at - last_chord > chord_cd
        )

        sec_allow_hold = not (in_outro and not outro_cfg.get("allowHold", False))
        sec_hold_cd = hold_cooldown
        sec_allow_nv_hold = allow_non_vocal_hold
        sec_nv_min = non_vocal_min
        sec_nv_cd = hold_cooldown
        sec_nv_len = 1.5 if hot and at + 2.0 < limit - 1 else 1.0
        if is_chorus:
            sec_hold_cd = float(chorus_cfg.get("holdCooldownBeats", 4.5))
            sec_allow_nv_hold = bool(chorus_cfg.get("allowNonVocalHold", False))
        elif is_verse:
            sec_hold_cd = float(verse_cfg.get("holdCooldownBeats", 1.4))
            sec_nv_min = float(verse_cfg.get("nonVocalHoldMin", 0.72))
            sec_nv_cd = float(verse_cfg.get("nonVocalHoldCooldownBeats", 1.8))
            sec_nv_len = float(verse_cfg.get("nonVocalHoldBeats", 1.5))

        sec_flick_cd = float(flick_cfg.get("cooldownBeats", 1.65))
        sec_flick_red = float(flick_cfg.get("chorusAccentReduction", 0.10)) if hot else 0.0
        if in_outro_flick:
            sec_flick_cd = float(outro_cfg.get("flickCooldownBeats", 1.1))
            sec_flick_red = float(outro_cfg.get("flickAccentReduction", 0.22))
        elif is_chorus:
            sec_flick_cd = float(chorus_cfg.get("flickCooldownBeats", 1.35))
            sec_flick_red = float(chorus_cfg.get("flickAccentReduction", 0.16))
        elif is_verse:
            sec_flick_cd = float(verse_cfg.get("flickCooldownBeats", 4.5))
            sec_flick_red = -float(verse_cfg.get("flickAccentBoost", 0.14))

        kind, length, nodes = "tap", 0., None
        vocal_t = r.get("vocal_t", t)
        vocal_aligned = abs(snapped_sec - vocal_t) <= 0.048
        raw_dur = min(max_hold_beats, (r["end"] - snapped_sec) / beat, limit - at) if (r["end"] and vocal_aligned) else 0.0
        dur = floor_beat(raw_dur, (1, 2, 4)) if raw_dur > 0 else 0.0

        next_fill_start = min((z0 for z0, _ in fill_zones if z0 > at), default=limit)
        max_hold_end = min(next_fill_start - pad_beats, outro_start - pad_beats if (outro_enabled and not outro_cfg.get("allowHold", False)) else limit)
        can_non_vocal_hold = (
            hard and sec_allow_hold and sec_allow_nv_hold and not in_hold and not pair and not near_fill and not in_breather
            and source in ("drums", "other") and (d >= sec_nv_min or r["other"] >= sec_nv_min)
            and q % 1 == 0 and at - last_hold > sec_nv_cd and at > hold_end + .45
            and len(notes) >= 4
        )
        if sec_allow_hold and v and vocal_aligned and dur >= min_hold_beats and dur * beat >= min_hold_sec and not in_hold and at - last_hold > sec_hold_cd and at > hold_end + .45 and len(notes) >= 4 and at + dur < max_hold_end:
            last_hold, pair, length = at, False, dur
            kind = "hold"
            hold_end = at + length
            active_hold_hand = lane // 2
            if hard and 1.4 < abs(r["bend"]) < 8 and length >= 1.0 and (lane ^ 1) in available:
                lane = (lane // 2) * 2 + int(r["bend"] < 0)
                dest = lane ^ 1
                kind = "slide"
                nodes = [dict(at=at, lane=lane), dict(at=round(at + length, 6), lane=dest)]
                prev_lane = dest
        elif can_non_vocal_hold and at + sec_nv_len < max_hold_end:
            last_hold, pair, length = at, False, floor_beat(sec_nv_len, (1, 2))
            kind = "hold"
            hold_end = at + length
            active_hold_hand = lane // 2
        elif hard and flick_cfg.get("enabled", True) and not pair and at - last_flick > sec_flick_cd:
            if not in_hold or bool(flick_cfg.get("allowDuringHold", True)):
                v_hit = bool(v) and (
                    (bool(flick_cfg.get("vocalTailEnabled", True)) and r["tail"])
                    or v >= float(flick_cfg.get("accentVoiceThreshold", 0.96)) - sec_flick_red
                )
                d_hit = d >= float(flick_cfg.get("accentDrumThreshold", 0.78)) - sec_flick_red and r["other"] >= float(flick_cfg.get("accentOtherThreshold", 0.64)) - sec_flick_red
                o_hit = bool(flick_cfg.get("unrestrictedPlacement", True)) and q % .5 == 0 and (
                    (d >= 0.88 - sec_flick_red and q % 1 == 0.5)
                    or (in_outro_flick and d >= 0.55)
                )
                if v_hit or d_hit or o_hit:
                    kind, last_flick = "flick", at

        if pair:
            chosen_pair = None
            for off in range(len(chord_pairs)):
                cand_pair = chord_pairs[(chord_cursor + off) % len(chord_pairs)]
                a_l, b_l = int(cand_pair[0]), int(cand_pair[1])
                if a_l in available and b_l in available and (a_l // 2) != (b_l // 2):
                    chosen_pair = [a_l, b_l]
                    chord_cursor = (chord_cursor + off + 1) % len(chord_pairs)
                    break
            lanes = chosen_pair if chosen_pair else [lane, min(other, key=lambda l: free[l])]
            last_chord = at
            source = "drums"
        else:
            lanes = [lane]

        for l in lanes:
            notes.append(dict(
                at=at, gridAt=at, lane=l, key=keys[l], type=kind, duration=length,
                nodes=nodes, tutorial=not hard and len(notes) < 4, section=r["sec"],
                source=source,
            ))
            hand_counts[l // 2] += 1
            free[l] = at + length + release_beats
            hand_free[l // 2] = max(hand_free[l // 2], at + length + min_same_hand_beats)
            if length and (not hard or not allow_opp_tap):
                for k in range(4):
                    if k // 2 == l // 2 or (nodes and k == dest):
                        free[k] = free[l]
            elif length and nodes:
                free[dest] = free[l]
                hand_free[dest // 2] = max(hand_free[dest // 2], free[l])
            elif length and hard and allow_opp_tap:
                for k in range(4):
                    if k // 2 == l // 2:
                        free[k] = free[l]
        lane_streak = 1 if pair else (lane_streak + 1 if lanes[0] == last_lane else 1)
        last_lane = lanes[0]
        last_emitted_at = at

    flush_fills_up_to(limit + 1)
    notes.sort(key=lambda n: (n["at"], n["lane"]))
    if hard and allow_opp_tap:
        add_hold_counter_taps(notes, keys, beat, origin, limit, release_beats=release_beats, min_same_hand_beats=min_same_hand_beats)
    voice_path(notes, pitches, keys, beat, release_beats, min_same_hand_beats, max_streak)
    if hard:
        enforce_4k_ergonomics(notes, keys, beat, hc)
    notes.sort(key=lambda n: (n["at"], n["lane"]))
    return notes


def voice_path(notes, pitches, keys, beat, release_beats=0.65, min_same_hand_beats=0.40, max_streak=2):
    """Choose smooth 4K stairs/turnaround fingering across each vocal phrase."""
    sung = [n for n in notes if n["source"] == "vocals"]
    locked = [n for n in notes if n["source"] != "vocals" or n["duration"]]
    phrases = []
    for n in sung:
        if not phrases or (n["at"] - phrases[-1][-1]["at"]) * beat > 1.1:
            phrases.append([])
        phrases[-1].append(n)
    for phrase in phrases:
        paths = {None: (0, [])}
        previous = None
        for n in phrase:
            t = n["at"]
            allowed = {n["lane"]} if n["duration"] else set(range(4))
            if not n["duration"]:
                for fixed in locked:
                    if fixed["at"] - release_beats < t < fixed["at"] + fixed["duration"] + release_beats:
                        k = fixed["lane"]
                        allowed.discard(k)
                        if fixed["duration"]:
                            allowed.discard(k ^ 1)
                    elif abs(fixed["at"] - t) > 1e-4 and abs(fixed["at"] - t) < min_same_hand_beats:
                        allowed.discard((fixed["lane"] // 2) * 2)
                        allowed.discard((fixed["lane"] // 2) * 2 + 1)
            next_paths = {}
            for lane in sorted(allowed):
                best = []
                for last, (cost, trail) in paths.items():
                    step_cost = .12 * abs(lane - n["lane"])
                    if last is not None:
                        dt = t - previous["at"]
                        if lane == last and dt < release_beats:
                            continue
                        if (lane // 2) == (last // 2) and dt < min_same_hand_beats:
                            continue
                        if len(trail) >= max_streak and all(x == lane for x in trail[-max_streak:]):
                            continue
                        delta = pitches.get(t, 0.0) - pitches.get(previous["at"], 0.0)
                        step = lane - last
                        if abs(delta) > .55 and dt >= 0.45:
                            step_cost += -0.25 if step * delta > 0 and abs(step) == 1 else (0 if step * delta > 0 else 2 if step == 0 else 5)
                        step_cost += .45 * abs(abs(step) - 1)
                    best.append((cost + step_cost, trail + [lane]))
                if best:
                    next_paths[lane] = min(best)
            if not next_paths:
                break
            previous, paths = n, next_paths
        else:
            for n, lane in zip(phrase, min(paths.values())[1]):
                n["lane"], n["key"] = lane, keys[lane]
