"""Read-only AIZO hard review. Outputs aggregates only. Requires numpy, scipy, soundfile."""
import argparse
import json
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal
from scipy.ndimage import gaussian_filter1d
from scipy.optimize import linear_sum_assignment

ROOT = Path(__file__).resolve().parents[1]
AUDIO = ROOT / 'public/audio'


def read(file):
    return json.loads(Path(file).read_bytes())


def peaks(file, seconds):
    rate = sf.info(file).samplerate
    samples, _ = sf.read(file, frames=round(rate*seconds), always_2d=True, dtype='float32')
    mono = signal.resample_poly(samples.mean(axis=1), 16000, rate)
    _, t, spec = signal.stft(mono, 16000, nperseg=512, noverlap=480)
    flux = np.maximum(0, np.diff(np.log1p(300 * abs(spec)), axis=1)).mean(0)
    flux = gaussian_filter1d(flux, 2)
    level = np.percentile(flux, 95)
    if level <= 0:
        raise ValueError('No usable audio onsets')
    ids, _ = signal.find_peaks(flux / level, distance=25, prominence=.3)
    if not len(ids):
        raise ValueError('No usable peaks')
    return t[ids+1]*1000


def match(targets, notes, inputs, window, require_key):
    # Maximise one-to-one coverage first, minimise total absolute time error second.
    times = np.array([e['timeMs'] - e['offsetMs'] for e in inputs])
    dist = abs(targets[:, None] - times)
    reject = dist > window
    if require_key:
        pressed = np.array([e['key'] for e in inputs], dtype=str)
        keys = np.array(['Key'+n['key'] for n in notes])
        flick = np.array([n['type']=='flick' for n in notes])
        reject |= (keys[:, None] != pressed) & ~(flick[:, None] & (pressed == 'Space'))
    i, j = linear_sum_assignment(np.where(reject, (len(notes)+1)*window, dist))
    matched = np.zeros(len(notes), dtype=bool)
    matched[i] = ~reject[i, j]
    return matched


def review(take_path=None):
    cfg = read(ROOT/'tools/chart_rules.json')['timingReview']
    meta = read(AUDIO/'charts/manifest.json')
    notes = read(AUDIO/'charts/hard.json')['short']
    beats = np.array([n['at'] for n in notes])
    phase = meta['charts']['hard'].get('shortPhaseMs', meta.get('phaseMs', [[0, 0]]))
    targets = 1000*(meta['firstBeatSec']+beats*meta['beatSec']) + np.interp(beats, *zip(*phase))
    moments = np.unique(targets)
    audio = peaks(AUDIO/'aizo.mp3', meta['shortEndSec'])
    diff = audio[None, :] - moments[:, None]
    errors = diff[np.arange(len(moments)), abs(diff).argmin(axis=1)]
    shift = 1000*meta['beatSec']*cfg['controlShiftBeats']
    def coverage(delta):
        return np.min(abs(diff-delta), axis=1) <= cfg['audioWindowMs']
    on = coverage(0)
    controls = [coverage(-shift), coverage(shift)]
    if take_path:
        take = read(take_path)
        rows = take['results']
        if (take['song'], take['difficulty']) != ('aizo', 'hard') or len(rows) != len(notes) or any(
            abs(n['targetMs']-t) > .1 or n['key'] != ref['key'] or n['type'] != ref['type']
            for n, t, ref in zip(rows, targets, notes)
        ):
            raise ValueError('Take does not match current chart')
        presses = [e for e in take['inputs'] if e['action']=='down' and e.get('key') in
                   ('KeyD','KeyF','KeyJ','KeyK','Space')]
        if not presses:
            raise ValueError('No keyboard presses in take')
        rhythm, routed = [match(targets, notes, presses, cfg['playWindowMs'], same) for same in (False, True)]
    spans = [('all', 0, meta['shortEndSec'])]
    for section in meta['sections']:
        lo, hi = section['startSec'], min(section['endSec'], meta['shortEndSec'])
        if lo < hi:
            spans.append((section['id'], lo, hi))
    for name, lo, hi in spans:
        mask = (moments>=lo*1000) & (moments<hi*1000)
        if not mask.any():
            continue
        offset = float(np.median(errors[mask]))
        score = 100*on[mask].mean()
        advantage = score - 100*max(c[mask].mean() for c in controls)
        flags = []
        if mask.sum()<cfg['minMoments'] or advantage<cfg['minControlAdvantagePct']:
            flags.append('check-anchors')
        if abs(offset)>=cfg['reviewResidualMs']:
            flags.append('check-phase')
        report = dict(section=name, moments=int(mask.sum()), medianMs=round(offset,1),
                      withinPct=round(score,1), controlGapPP=round(advantage,1))
        if take_path:
            ix = (targets>=lo*1000) & (targets<hi*1000)
            loss = 100*(rhythm[ix].mean()-routed[ix].mean())
            report.update(heads=int(ix.sum()), rhythm=int(rhythm[ix].sum()),
                          routed=int(routed[ix].sum()), laneLossPP=round(loss,1))
            if ix.sum()>=cfg['minMoments'] and loss>=cfg['reviewLaneLossPct']:
                flags.append('check-pattern')
        print(json.dumps(dict(**report, review=flags)))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--take', type=Path)
    review(parser.parse_args().take)
