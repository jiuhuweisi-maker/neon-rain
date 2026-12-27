"""Short chart: drum-anchored grid, vocal articulation and contour, backing accents."""
import numpy as np
import soundfile as sf
import librosa
from scipy.ndimage import gaussian_filter1d, median_filter, maximum_filter1d
from scipy.signal import find_peaks, resample_poly
from bisect import bisect_right

from accents import measure_grid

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


def select_rhythm(rows, limit, hard, beat, origin):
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
    gap = .128 if hard else .252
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


def arrange_short(rows, limit, hard, keys, beat, origin, auto_phase):
    selected = select_rhythm(rows, limit, hard, beat, origin)
    notes = []
    free = [-10.]*4
    prev_pitch, prev_lane, prev_t = None, 1, -10
    last_chord = last_flick = last_hold = hold_end = -10
    last_lane = 2
    pitches = {}
    for r in selected:
        t, d, v, q = r["t"], r["drum"], r["voice"], r["gridAt"]
        source = r["source"]
        if source != "vocals":
            v = 0.
        at = round((t-origin)/beat, 5)
        available = [l for l in range(4) if free[l] <= at]
        if not available or (not hard and max(free)>at):
            continue
        hot = r["sec"].startswith("chorus")
        # Consecutive voiced attacks climb right and descend left. Repeated notes
        # alternate within a hand instead of forcing an immediate same-key jack.
        if v:
            pitch = r["pitch"]
            if prev_pitch is None or t-prev_t>1.1:
                target = 1 if pitch<62 else 2
            else:
                delta = pitch-prev_pitch
                target = prev_lane + (1 if delta>.65 else -1 if delta<-.65 else 0)
            lane = min(available, key=lambda l:(abs(l-target), free[l]))
            prev_pitch, prev_lane, prev_t = pitch, lane, t
            pitches[at] = pitch
        else:
            # Alternate hands, with low drums outside and snares inside.
            preferred = (0,3) if r["family"]=="kick" else (1,2)
            lane = min(available, key=lambda l:(l//2==last_lane//2, l not in preferred, free[l]))
        last_lane = lane
        other = [l for l in available if l//2 != lane//2]
        pair = hard and source=="drums" and other and d>(.82 if hot else .98) and q%.5==0 and at-last_chord>1.35
        kind, length, nodes = "tap", 0., None
        dur = min(3., (r["end"]-t)/beat, limit-at)
        if not auto_phase:
            dur = min(limit-at, round(dur*4)/4)
        if v and dur>=.85 and at-last_hold>(3 if hard else 6) and at>hold_end+.5 and len(notes)>=4:
            last_hold, pair, length = at, False, round(dur,5)
            kind = "hold"
            hold_end = at+length
            # Moving vowels use the two fingers of one hand, leaving the other free.
            if hard and 1.4 < abs(r["bend"]) < 8 and length>=1.04 and (lane^1) in available:
                lane = (lane//2)*2 + int(r["bend"]<0)
                dest = lane^1
                kind = "slide"
                nodes = [dict(at=at,lane=lane),dict(at=round(at+length,5),lane=dest)]
                prev_lane = dest
        elif hard and v and r["tail"] and at-last_flick>1.65:
            kind, pair, last_flick = "flick", False, at
        elif pair:
            last_chord = at
            source = "drums"
        elif hard and at-last_flick>2.4 and (v>1.23 or (d>.8 and r["other"]>.7)):
            kind, last_flick = "flick", at
        lanes = [lane, min(other,key=lambda l:free[l])] if pair else [lane]
        for l in lanes:
            notes.append(dict(at=at, gridAt=q, lane=l, key=keys[l], type=kind, duration=length,
                              nodes=nodes, tutorial=not hard and len(notes)<4, section=r["sec"],
                              source=source))
            free[l] = at + length + (.56 if hard else .60)
            if length:
                # Reserve the entire sliding path and keep the opposite hand for taps.
                for k in range(4):
                    if k//2==l//2 or (nodes and k==dest):
                        free[k] = free[l]
    voice_path(notes, pitches, keys, beat)
    return notes


def voice_path(notes, pitches, keys, beat):
    """Choose the start of a staircase with lookahead over the whole vocal phrase."""
    sung = [n for n in notes if n["source"]=="vocals"]
    locked = [n for n in notes if n["source"]!="vocals" or n["duration"]]
    phrases = []
    for n in sung:
        if not phrases or (n["at"]-phrases[-1][-1]["at"])*beat>1.1:
            phrases.append([])
        phrases[-1].append(n)
    for phrase in phrases:
        # State = last lane. Nonadjacent notes are separated by at least 236 ms.
        paths = {None: (0, [])}
        previous = None
        for n in phrase:
            t = n["at"]
            allowed = {n["lane"]} if n["duration"] else set(range(4))
            if not n["duration"]:
                for fixed in locked:
                    if fixed["at"]-.56 < t < fixed["at"]+fixed["duration"]+.56:
                        k = fixed["lane"]
                        allowed.discard(k)
                        if fixed["duration"]:
                            allowed.discard(k^1)
            next_paths = {}
            for lane in sorted(allowed):
                best = []
                for last, (cost, trail) in paths.items():
                    step_cost = .12*abs(lane-n["lane"])
                    if last is not None:
                        delta = pitches[t]-pitches[previous["at"]]
                        step = lane-last
                        if not step and t-previous["at"]<.56:
                            continue
                        if abs(delta)>.65:
                            step_cost += 0 if step*delta>0 else 2 if step==0 else 5
                        step_cost += .55*abs(abs(step)-1)
                    best.append((cost+step_cost,trail+[lane]))
                if best:
                    next_paths[lane] = min(best)
            if not next_paths:
                break  # Keep the original playable fingering.
            previous, paths = n, next_paths
        else:
            for n, lane in zip(phrase, min(paths.values())[1]):
                n["lane"], n["key"] = lane, keys[lane]
