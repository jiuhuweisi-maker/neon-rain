"""Independent readback of the private preview build. Run after npm run build."""
import json
from pathlib import Path
import subprocess

out = []
for song in json.load(open('catalog-ready.json')):
    path = Path('dist/audio/songs') / song
    meta = json.loads((path / 'manifest.json').read_text())
    file = path / (song + '.mp3')
    duration = float(subprocess.check_output([
        'ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]))
    log = subprocess.run([
        'ffmpeg', '-hide_banner', '-nostats', '-i', file, '-af',
        'loudnorm=I=-14:TP=-2:print_format=json', '-f', 'null', '-'],
        capture_output=True, text=True, check=True).stderr
    measured, _ = json.JSONDecoder().raw_decode(log[log.rfind('{'):])
    level, peak = float(measured['input_i']), float(measured['input_tp'])
    assert abs(level+14) < 1 and peak < 0 and abs(duration-meta['durationSec']) < .1, song
    assert meta['previewOnly'] and 'candidateEndSec' in meta['mastering'], song
    assert abs(level-meta['mastering']['measuredLUFS']) < .1, song
    out.append([song, duration, level, peak])
print(json.dumps(out, indent=2))
