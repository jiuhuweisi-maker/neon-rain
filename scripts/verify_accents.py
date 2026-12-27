"""Compare onset proximity to the previous chart using independent spectral flux."""
import json
import subprocess
from pathlib import Path
import numpy as np
from scipy.signal import find_peaks

out = Path('artifacts/shinjuku-10')
current = Path('public/audio/charts')
sr, hop = 22050, 110
raw = subprocess.check_output(['ffmpeg','-v','error','-i','public/audio/aizo.mp3',
                               '-ar',str(sr),'-ac','1','-f','f32le','-'])
samples = np.frombuffer(raw, dtype='<f4')
frames = np.lib.stride_tricks.sliding_window_view(samples, 1024)[::hop]
window = np.hanning(1024)
spectra = np.concatenate([np.abs(np.fft.rfft(f*window))[:,2:220].astype('f')
                          for f in np.array_split(frames, 64)])
flux = np.maximum(0,np.diff(np.log1p(spectra),axis=0)).sum(axis=1)
peaks = find_peaks(flux, distance=12, height=np.percentile(flux,75))[0]
# Middle of the pair of analysis frames.
seconds = ((peaks+.5)*hop+512)/sr
for pack in (out/'before',current):
    m = json.loads((pack/'manifest.json').read_text(encoding="utf8"))
    for diff in ['easy','hard']:
        notes = json.loads((pack/(diff+'.json')).read_text(encoding="utf8"))['full']
        times = np.unique([m['firstBeatSec']+n['at']*m['beatSec'] for n in notes])
        errors = np.array([min(abs(seconds-t)) for t in times])*1000
        print(pack.name,diff,len(times),'median_ms',round(float(np.median(errors)),2),
              'within_30ms_pct',round(float(100*np.mean(errors<=30)),1))
