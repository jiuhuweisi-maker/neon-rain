import json
import math
from pathlib import Path

import numpy as np
import soundfile as sf
import librosa
from scipy.signal import butter, sosfiltfilt

ROOT = Path(__file__).resolve().parents[1]
WAV_PATH = ROOT / "artifacts" / "tmp" / "aizo_mono.wav"
OUT_CHARTS = ROOT / "public" / "audio" / "aizo-charts.json"
OUT_REPORT = ROOT / "artifacts" / "aizo-chart-report.json"

KEYS = ["D", "F", "J", "K"]
SHORT_END_SEC = 95.0
HOP = 512


def bandpass(y: np.ndarray, sr: int, low: float, high: float) -> np.ndarray:
    sos = butter(4, [low, high], btype="bandpass", fs=sr, output="sos")
    return sosfiltfilt(sos, y).astype(np.float32)


def estimate_true_bpm_and_offset(y: np.ndarray, sr: int, onset_full: np.ndarray, onset_low: np.ndarray, onset_mid: np.ndarray):
    """核查全频段 tempogram 主峰与 beat_track，避免半拍(99 BPM)误判，锁定真实主节奏(~198 BPM)。"""
    fps = sr / HOP
    tempogram = librosa.feature.tempogram(onset_envelope=onset_full, sr=sr, hop_length=HOP)
    tempo_freqs = librosa.tempo_frequencies(tempogram.shape[0], sr=sr, hop_length=HOP)
    ac_mean = tempogram.mean(axis=1)

    harmonics = {}
    for label, lo, hi in (("half", 85, 115), ("mid", 115, 160), ("main", 160, 225)):
        m = (tempo_freqs >= lo) & (tempo_freqs <= hi)
        if np.any(m):
            idx = np.where(m)[0][np.argmax(ac_mean[m])]
            harmonics[label] = {"bpm": round(float(tempo_freqs[idx]), 2), "strength": round(float(ac_mean[idx]), 4)}

    t_low, _ = librosa.beat.beat_track(onset_envelope=onset_full, sr=sr, hop_length=HOP, start_bpm=100, units="time")
    t_high, beats_high = librosa.beat.beat_track(onset_envelope=onset_full, sr=sr, hop_length=HOP, start_bpm=196, units="time")
    raw_low = float(np.atleast_1d(t_low)[0])
    raw_high = float(np.atleast_1d(t_high)[0])

    # 若主峰在 160..225 且强度 >= 半拍峰，锁定真实主拍（AIZO: 198.77 > 99.38）
    center_bpm = harmonics.get("main", {}).get("bpm", raw_high)
    if center_bpm < 150 and raw_high >= 160:
        center_bpm = raw_high

    on_low_n = onset_low / (np.percentile(onset_low, 95) + 1e-6)
    on_mid_n = onset_mid / (np.percentile(onset_mid, 95) + 1e-6)
    w_onset = np.clip(0.58 * on_low_n + 0.42 * on_mid_n, 0.0, 2.0)
    dur = len(y) / sr

    def score_grid(bpm_val: float, phase_sec: float) -> float:
        period = 60.0 / bpm_val
        n_beats = int((dur - phase_sec) / period)
        if n_beats <= 8:
            return 0.0
        beat_t = phase_sec + np.arange(n_beats) * period
        b_idx = np.clip(np.round(beat_t * fps).astype(int), 0, len(w_onset) - 1)
        return float(w_onset[b_idx].mean())

    best_score, best_bpm, best_phase = -1.0, round(center_bpm, 2), 0.0
    for bpm_val in np.linspace(center_bpm - 1.5, center_bpm + 1.5, 31):
        period = 60.0 / float(bpm_val)
        for ph in np.linspace(0.0, period, 60, endpoint=False):
            sc = score_grid(float(bpm_val), float(ph))
            if sc > best_score:
                best_score, best_bpm, best_phase = sc, round(float(bpm_val), 2), float(ph)

    # 精细 0.02 BPM 与 1ms 相位搜索
    fine = (best_score, best_bpm, best_phase)
    for bpm_val in np.linspace(best_bpm - 0.15, best_bpm + 0.15, 16):
        period = 60.0 / float(bpm_val)
        for ph in np.linspace(best_phase - 0.015, best_phase + 0.015, 31):
            ph_mod = float(ph % period)
            sc = score_grid(float(bpm_val), ph_mod)
            if sc > fine[0]:
                fine = (sc, round(float(bpm_val), 2), round(ph_mod, 4))

    _, final_bpm, final_phase = fine
    return final_bpm, final_phase, {
        "harmonics": harmonics,
        "beatTrackStart100": round(raw_low, 2),
        "beatTrackStart196": round(raw_high, 2),
        "librosaFirstBeatHigh": round(float(beats_high[0]) if len(beats_high) else final_phase, 4),
    }


def section_at(t: float, rms_fn, rms_p40: float, rms_p75: float) -> str:
    if t < 5.0:
        return "intro"
    if t < 24.0:
        return "brass"
    if t < 44.0:
        return "chorus1"
    if t < 63.0:
        return "verse"
    if t < 75.0:
        return "prechorus"
    if t < 95.0:
        return "chorus2"
    e = rms_fn(t)
    if t >= 208.0:
        return "outro"
    if e >= rms_p75:
        return "full_high"
    if e >= rms_p40:
        return "full_mid"
    return "full_low"


def build_section_summary(duration: float, rms_curve: np.ndarray, onset_comb: np.ndarray, fps: float):
    defs = [
        ("intro", "低语前奏（企鹅歪头/hey?）", 0.0, 5.0),
        ("brass", "铜管爆发", 5.0, 24.0),
        ("chorus1", "副歌 1 高潮", 24.0, 44.0),
        ("verse", "主歌过渡", 44.0, 63.0),
        ("prechorus", "预副歌蓄力", 63.0, 75.0),
        ("chorus2", "副歌 2 高潮（短版结束）", 75.0, 95.0),
        ("full_ext", "完整版后半段", 95.0, duration),
    ]
    out = []
    for key, label, s, e in defs:
        i0, i1 = int(max(0, round(s * fps))), int(min(len(rms_curve), round(e * fps)))
        if i1 <= i0:
            continue
        out.append({
            "id": key,
            "label": label,
            "startSec": round(s, 2),
            "endSec": round(e, 2),
            "avgRms": round(float(rms_curve[i0:i1].mean()), 4),
            "peakRms": round(float(rms_curve[i0:i1].max()), 4),
            "avgOnset": round(float(onset_comb[i0:i1].mean()), 4),
        })
    return out


def sanitize_chart(notes: list, bpm: float, first_beat_sec: float):
    """硬性后处理清洗器：
    1) 严格最多双押（任意 ±30ms 窗内新音符 + 当刻活跃 Hold/Slide 总并发数 <= 2）
    2) 零同轨重叠（同轨前后间隔 >= 0.25 拍；Hold/Slide 尾部缓冲 >= 0.5 拍；Slide 途径轨零冲突）
    3) 零负时长/零非法节点
    """
    beat_sec = 60.0 / bpm
    tol_beats = 0.030 / beat_sec
    cleaned = {
        "droppedInvalidDuration": 0,
        "droppedSameLaneOverlap": 0,
        "droppedSlideConflict": 0,
        "droppedOverTwoChord": 0,
    }

    # 先清理非法时长与节点
    valid = []
    for n in notes:
        t_sec = first_beat_sec + n["at"] * beat_sec
        if t_sec < 5.0:
            continue
        if n["type"] in ("hold", "slide"):
            if n.get("duration", 0) < 0.75:
                cleaned["droppedInvalidDuration"] += 1
                continue
            if n["type"] == "slide":
                nodes = n.get("nodes") or []
                if len(nodes) < 2:
                    cleaned["droppedInvalidDuration"] += 1
                    continue
                ok = all(nodes[i]["at"] < nodes[i + 1]["at"] for i in range(len(nodes) - 1))
                if not ok:
                    cleaned["droppedInvalidDuration"] += 1
                    continue
        else:
            n["duration"] = 0.0
            n["nodes"] = None
        valid.append(n)

    # 按时间与优先级排序（slide/hold > flick > tap）
    prio = {"slide": 3, "hold": 3, "flick": 2, "tap": 1}
    valid.sort(key=lambda x: (round(x["at"], 4), -prio.get(x["type"], 0), x["lane"]))

    accepted = []
    lane_busy_until = [-999.0] * 4
    active_holds = []  # list of (start_at, end_at, set_of_lanes)

    # 按 ±30ms 并发窗口分组处理
    i = 0
    while i < len(valid):
        base_at = valid[i]["at"]
        group = []
        while i < len(valid) and (valid[i]["at"] - base_at) <= tol_beats:
            group.append(valid[i])
            i += 1

        # 统计该时刻仍在持续中的活跃长条/滑条
        active_holds = [h for h in active_holds if h[1] > base_at + 0.001]
        active_count = len(active_holds)
        max_new = max(0, 2 - active_count)

        kept_group = []
        used_lanes = set()
        for n in group:
            # 1) 检查是否超过双押上限
            if len(kept_group) >= max_new:
                cleaned["droppedOverTwoChord"] += 1
                continue
            # 2) 检查同轨重叠 & 滑条途经轨冲突
            check_lanes = {nd["lane"] for nd in n["nodes"]} if n.get("nodes") else {n["lane"]}
            if any(l in used_lanes for l in check_lanes):
                cleaned["droppedSameLaneOverlap"] += 1
                continue
            if any(lane_busy_until[l] > n["at"] for l in check_lanes):
                cleaned["droppedSameLaneOverlap"] += 1
                continue
            # 3) 检查是否撞进其他正在进行的滑条路径轨
            if any(check_lanes & h[2] for h in active_holds):
                cleaned["droppedSlideConflict"] += 1
                continue

            kept_group.append(n)
            used_lanes |= check_lanes

        # 标记准确 chordId / chordCount（严格只有 1 或 2）
        for n in kept_group:
            n["chordCount"] = len(kept_group)
            n["chordId"] = 0
        if len(kept_group) == 2:
            cid = hash((round(base_at, 3), kept_group[0]["lane"], kept_group[1]["lane"])) & 0xFFFFF
            for n in kept_group:
                n["chordId"] = cid

        for n in kept_group:
            accepted.append(n)
            end_at = n["at"] + n.get("duration", 0.0)
            if n["type"] in ("hold", "slide"):
                lset = {nd["lane"] for nd in n["nodes"]} if n.get("nodes") else {n["lane"]}
                active_holds.append((n["at"], end_at, lset))
                for l in lset:
                    lane_busy_until[l] = max(lane_busy_until[l], end_at + 0.50)
            else:
                lane_busy_until[n["lane"]] = max(lane_busy_until[n["lane"]], n["at"] + 0.25)

    accepted.sort(key=lambda n: (n["at"], n["lane"]))
    return accepted, cleaned


def compute_stats(notes: list, bpm: float, first_beat_sec: float, duration_sec: float):
    beat_sec = 60.0 / bpm
    total_notes = len(notes)
    tap_count = sum(1 for n in notes if n["type"] == "tap")
    hold_count = sum(1 for n in notes if n["type"] == "hold")
    slide_count = sum(1 for n in notes if n["type"] == "slide")
    flick_count = sum(1 for n in notes if n["type"] == "flick")
    chords_groups = {}
    for n in notes:
        if n.get("chordCount", 1) >= 2:
            chords_groups[n["chordId"]] = chords_groups.get(n["chordId"], 0) + 1
    chord_events = len(chords_groups)
    playable_dur = max(1.0, duration_sec - 5.0)

    note_times = sorted(first_beat_sec + n["at"] * beat_sec for n in notes)
    peak_nps = 0.0
    j = 0
    for i, t in enumerate(note_times):
        while j < len(note_times) and note_times[j] < t - 2.0:
            j += 1
        peak_nps = max(peak_nps, (i - j + 1) / 2.0)

    sec_defs = [
        ("intro", 0.0, 5.0),
        ("brass", 5.0, 24.0),
        ("chorus1", 24.0, 44.0),
        ("verse", 44.0, 63.0),
        ("prechorus", 63.0, 75.0),
        ("chorus2", 75.0, 95.0),
    ]
    if duration_sec > SHORT_END_SEC + 1.0:
        sec_defs.append(("full_ext", 95.0, duration_sec))

    sections = {}
    for name, s, e in sec_defs:
        cnt = sum(1 for t in note_times if s <= t < e)
        sections[name] = {
            "range": f"{int(s//60):02d}:{int(s%60):02d}-{int(e//60):02d}:{int(e%60):02d}",
            "count": cnt,
            "nps": round(cnt / max(0.1, e - s), 2),
        }

    return {
        "durationSec": round(duration_sec, 2),
        "totalNotes": total_notes,
        "tapCount": tap_count,
        "holdCount": hold_count,
        "slideCount": slide_count,
        "flickCount": flick_count,
        "chordEvents": chord_events,
        "avgNps": round(total_notes / playable_dur, 2),
        "peakNps2s": round(peak_nps, 2),
        "sections": sections,
    }


def generate(audio_path, bpm_override=None, offset_sec=None, *, stems=None):
    if not audio_path.exists():
        raise FileNotFoundError(f"Missing {audio_path}")

    print(f"Loading {audio_path} ...")
    y, sr = sf.read(str(audio_path), dtype="float32")
    if y.ndim > 1:
        y = y.mean(axis=1)
    duration = len(y) / sr
    fps = sr / HOP

    y_low = bandpass(y, sr, 35, 220)
    y_mid = bandpass(y, sr, 260, 5500)

    onset_full = librosa.onset.onset_strength(y=y, sr=sr, hop_length=HOP)
    onset_low = librosa.onset.onset_strength(y=y_low, sr=sr, hop_length=HOP)
    onset_mid = librosa.onset.onset_strength(y=y_mid, sr=sr, hop_length=HOP)
    rms = librosa.feature.rms(y=y, hop_length=HOP)[0]

    def norm(a):
        p95 = float(np.percentile(a, 95)) if len(a) else 1.0
        return np.clip(a / (p95 + 1e-6), 0.0, 2.0)

    on_low_n = norm(onset_low)
    on_mid_n = norm(onset_mid)
    on_comb = 0.52 * on_low_n + 0.48 * on_mid_n
    rms_norm = norm(rms)
    rms_p40 = float(np.percentile(rms_norm, 40))
    rms_p75 = float(np.percentile(rms_norm, 75))

    def rms_at(t: float) -> float:
        return float(rms_norm[int(np.clip(round(t * fps), 0, len(rms_norm) - 1))])

    bpm, first_beat_sec, bpm_diag = estimate_true_bpm_and_offset(y, sr, onset_full, onset_low, onset_mid)
    if bpm_override is not None:
        bpm = bpm_override
    if offset_sec is not None:
        first_beat_sec = offset_sec
    beat_sec = 60.0 / bpm
    print(f"Duration: {duration:.2f}s | TRUE BPM: {bpm:.2f} | firstBeatSec: {first_beat_sec:.4f}s | diag={bpm_diag}")

    start_beat = math.ceil((5.15 - first_beat_sec) / beat_sec)
    end_beat_full = math.floor(((duration - 2.2 - first_beat_sec) / beat_sec) * 4) / 4
    end_beat_short = math.floor(((SHORT_END_SEC - 1.2 - first_beat_sec) / beat_sec) * 4) / 4

    grid = []
    b = float(start_beat)
    while b <= end_beat_full + 1e-6:
        t = first_beat_sec + b * beat_sec
        sec = section_at(t, rms_at, rms_p40, rms_p75)
        frac = round(b % 1.0, 2)
        grid.append({
            "at": round(b, 2),
            "t": t,
            "sec": sec,
            "isQ": frac == 0.0,
            "is8": frac in (0.0, 0.5),
            "is16": True,
        })
        b += 0.25

    from accents import measure_grid, arrange
    measure_grid(y, sr, grid, beat_sec, first_beat_sec, offset_sec is None)
    def make(limit, hard):
        return arrange(grid, limit, hard, KEYS, beat_sec, first_beat_sec)

    raw_sf = make(end_beat_full, False)
    raw_hf = make(end_beat_full, True)
    if stems is None:
        raw_ss = make(end_beat_short, False)
        raw_hs = make(end_beat_short, True)
    else:
        from stem_chart import candidates, arrange_short
        rows = candidates(stems, grid, beat_sec, first_beat_sec, offset_sec is None)
        def short(hard):
            return arrange_short(rows, end_beat_short, hard, KEYS, beat_sec, first_beat_sec, offset_sec is None)
        raw_ss, raw_hs = short(False), short(True)
        bpm_diag["shortSource"] = "htdemucs: drums / vocals / other+bass"

    ss, c_ss = sanitize_chart(raw_ss, bpm, first_beat_sec)
    sf_c, c_sf = sanitize_chart(raw_sf, bpm, first_beat_sec)
    hs, c_hs = sanitize_chart(raw_hs, bpm, first_beat_sec)
    hf, c_hf = sanitize_chart(raw_hf, bpm, first_beat_sec)

    energy_1hz = [round(rms_at(t), 3) for t in range(int(math.ceil(duration)))]
    section_summary = build_section_summary(duration, rms_norm, on_comb, fps)

    payload = {
        "meta": {
            "title": "AIZO",
            "audioUrl": "/audio/aizo.mp3",
            "durationSec": round(duration, 2),
            "shortEndSec": SHORT_END_SEC,
            "bpm": bpm,
            "beatSec": round(beat_sec, 6),
            "firstBeatSec": first_beat_sec,
            "totalBeatsFull": round((duration - first_beat_sec) / beat_sec, 2),
            "totalBeatsShort": round((SHORT_END_SEC - first_beat_sec) / beat_sec, 2),
            "analysis": bpm_diag,
        },
        "sections": section_summary,
        "energy1Hz": energy_1hz,
        "charts": {
            "simple": {"short": ss, "full": sf_c},
            "hard": {"short": hs, "full": hf},
        },
    }

    report = {
        "meta": payload["meta"],
        "sections": section_summary,
        "cleanedCounts": {
            "simple": {"short": c_ss, "full": c_sf},
            "hard": {"short": c_hs, "full": c_hf},
        },
        "stats": {
            "simple": {
                "short": compute_stats(ss, bpm, first_beat_sec, SHORT_END_SEC),
                "full": compute_stats(sf_c, bpm, first_beat_sec, duration),
            },
            "hard": {
                "short": compute_stats(hs, bpm, first_beat_sec, SHORT_END_SEC),
                "full": compute_stats(hf, bpm, first_beat_sec, duration),
            },
        },
    }

    return payload, report


def main():
    payload, report = generate(WAV_PATH)
    OUT_CHARTS.parent.mkdir(parents=True, exist_ok=True)
    OUT_REPORT.parent.mkdir(parents=True, exist_ok=True)
    OUT_CHARTS.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    OUT_REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    print("\n=== AIZO 修正后双难度谱面体检报告 (shinjuku-07) ===")
    for diff in ("simple", "hard"):
        for length in ("short", "full"):
            st = report["stats"][diff][length]
            cl = report["cleanedCounts"][diff][length]
            print(
                f"[{diff:6s} / {length:5s}] 总音符={st['totalNotes']:4d} | Tap={st['tapCount']:4d} | "
                f"Hold={st['holdCount']:2d} | Slide={st['slideCount']:2d} | Flick={st['flickCount']:3d} | "
                f"双押={st['chordEvents']:3d} | 均NPS={st['avgNps']:.2f} | 峰值2sNPS={st['peakNps2s']:.2f} | 清洗={cl}"
            )
            for sname, sinfo in st["sections"].items():
                print(f"    {sname:10s} ({sinfo['range']}): {sinfo['count']:4d} 音符 ({sinfo['nps']:.2f} NPS)")

    print(f"\nSaved: {OUT_CHARTS} ({OUT_CHARTS.stat().st_size} bytes)")
    print(f"Saved: {OUT_REPORT}")


if __name__ == "__main__":
    main()
