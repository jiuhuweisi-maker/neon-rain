"""Short-window onset measurements on the supplied mix (no stem separation)."""
import numpy as np
from scipy.ndimage import uniform_filter1d, gaussian_filter1d
from scipy.signal import butter, sosfiltfilt, find_peaks


def envelopes(y, sr):
    hop = round(.004 * sr)
    fps = sr / hop
    signals = []
    # Derivatives of centered energy isolate attacks from sustained loudness.
    for low, high, width in [(38, 145, 6), (150, 340, 4), (3000, 9100, 3), (350, 2900, 4)]:
        band = sosfiltfilt(butter(3, (low, high), fs=sr, btype="band", output="sos"), y)
        blocks = band[:len(y)//hop*hop].reshape(-1, hop)
        amp = np.sqrt(uniform_filter1d(np.mean(blocks**2, axis=1), width).clip(0))
        rise = np.maximum(0, amp[width:] - amp[:-width])
        rise = np.pad(rise, (width//2, width-width//2))
        env = gaussian_filter1d(rise, 1.25)
        signals.append(np.minimum(2, env / (np.percentile(env, 98) + 1e-8)))
    kick, body, bright, lead = signals
    snare = np.sqrt(body * bright)
    drum = np.maximum(kick, snare)
    accent = .65*drum + .25*lead + .10*bright
    return fps, drum, lead, accent, amp / (np.percentile(amp, 85) + 1e-8)

def measure_grid(y, sr, grid, beat, origin, auto_phase):
    fps, drum, lead, strength, sustain = envelopes(y, sr)
    peaks = find_peaks(strength, distance=.048*fps, prominence=.075)[0]
    times = peaks / fps
    # Circular mean modulo an eighth note. Unwrap across overlapping windows
    # so slow local drift never changes tempo or swaps two consecutive beats.
    centers = np.arange(0, len(y)/sr+2, 1.)
    period = beat/2
    phasors = np.exp(2j*np.pi*(times-origin)/period)
    phases = []
    for t in centers:
        weights = np.maximum(0, 1-np.abs(times-t)/3.5)*strength[peaks]
        z = weights @ phasors
        phases.append(np.angle(z) if abs(z) > .14*weights.sum() else (phases[-1] if phases else 0))
    shift = gaussian_filter1d(np.unwrap(phases), .8)*period/(2*np.pi)
    shift -= period*round(shift[5]/period)
    if not auto_phase:
        shift.fill(0)
    for g in grid:
        target = g['t'] + np.interp(g['t'], centers, shift)
        j = np.argmin(abs(times-target)) if len(times) else None
        found = j is not None and abs(times[j]-target) <= min(.034, beat*.115)
        k = peaks[j] if found else 0
        # Soft quantization preserves the groove without following every noisy edge.
        delta = np.clip(.75*(times[j]-target), -.018, .018) if found and auto_phase else 0
        g.update(pos=round((target+delta-origin)/beat, 5),
                 drum=drum[k] if found else 0, lead=lead[k] if found else 0,
                 strength=strength[k] if found else 0,
                 sustain=np.mean(sustain[k+10:k+round(beat*fps)]) if found else 0)


def arrange(grid, limit, hard, keys, beat, origin):
    notes = []
    free = [-10.]*4
    last = last_pair = last_long = last_flick = -10.
    hand = 0
    for i, g in enumerate(grid):
        at, q = g['pos'], g['at']
        if at > limit or origin+at*beat < 5 or (at-last)*beat < (.113 if hard else .245):
            continue
        hot = g['sec'] in ('chorus1','chorus2','full_high','brass')
        power, drum, lead = g['strength'], g['drum'], g['lead']
        if not hard:
            if at < max(free)-.4 or not g['isQ'] or drum < .23 or power < .22:
                continue
        else:
            threshold = (.17 if g['isQ'] else .24 if g['is8'] else .63)
            if power < threshold + (0 if hot else .07) and not (g['is8'] and lead > .84):
                continue
            if not g['is8'] and max(x['strength'] for x in grid[i+1:i+2] or [g]) > power*.8:
                continue
        def lane_for(h):
            return min((h*2, h*2+1), key=lambda l: free[l])
        if free[lane_for(hand)] > at:
            hand ^= 1
        lane = lane_for(hand)
        if free[lane] > at:
            continue
        other = lane_for(1-hand)
        kind, length, nodes = 'tap', 0., None
        pair = hard and power >= (.58 if hot else .82) and drum>.52 and at-last_pair>1.3
        pair = pair and at-last_long>2.4 and free[other]<=at and g['is8']
        if pair:
            last_pair = at
        elif (g['isQ'] and g['sustain']>.6 and lead>.36 and at-last_long>(6 if hard else 13)
              and i+8<len(grid) and grid[i+8]['pos']<limit and (hard or len(notes)>=4)):
            steps = 8 if grid[i+4]['drum']<.4 else 4
            length = round(grid[i+steps]['pos']-at, 5)
            kind = 'slide' if hard and steps==8 and lead>.78 and free[lane^1]<=at else 'hold'
            if kind=='slide':
                nodes = [dict(at=at,lane=lane), dict(at=grid[i+steps]['pos'],lane=lane^1)]
            last_long = at
        elif hard and lead>.68 and power>.39 and at-last_flick>2.4:
            kind = 'flick'
            last_flick = at
        for l in ([lane, other] if pair else [lane]):
            notes.append(dict(at=at, gridAt=q, lane=l, key=keys[l], type=kind, duration=length,
                              nodes=nodes, tutorial=not hard and len(notes)<4, section=g['sec']))
            free[l] = at + length + .59
            if length:
                free[l^1] = max(free[l^1], free[l])
        if not pair:
            hand ^= 1
        last = at
    return notes
