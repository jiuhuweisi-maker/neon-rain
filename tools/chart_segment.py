"""View or pin AIZO SHORT sections. See tools/CHART.md for units and examples."""
import argparse
import json
import math
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
CHARTS = TOOLS.parent / "public/audio/charts"
CONFIG = TOOLS / "aizo.overrides.json"
RULES_PATH = TOOLS / "chart_rules.json"
KEYS = "DFJK"


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def load_constraints():
    hc = read(RULES_PATH)["hardConstraints"]
    return (
        hc["maxSimultaneousNotes"],
        hc["introSilenceSec"],
        hc["outroMarginSec"],
        hc["minNonChordGapMs"] / 1000.0,
        hc["minSameLaneReleaseGapMs"] / 1000.0,
        hc["minHoldMs"] / 1000.0,
        hc.get("minSameHandStepMs", 120) / 1000.0,
        hc.get("maxConsecutiveSameLane", 2),
    )


def number(v):
    if type(v) not in (int, float) or not math.isfinite(v):
        raise ValueError(f"Expected finite number, got {v!r}")
    return v


def region(seg, meta):
    if seg.get("difficulty") not in ("easy", "hard"):
        raise ValueError("difficulty must be easy or hard")
    if ("seconds" in seg) == ("bars" in seg):
        raise ValueError("Choose seconds or bars")
    if set(seg) - {"difficulty", "seconds", "bars", "notes"} or not isinstance(seg.get("notes"), list):
        raise ValueError("Invalid section keys or missing notes array")
    beat, origin = meta["beatSec"], meta["firstBeatSec"]
    if "bars" in seg:
        start, end = seg["bars"]
        if type(start) is not int or type(end) is not int or start<1:
            raise ValueError("Bar numbers start at 1")
        lo, hi = (start-1)*4, (end-1)*4
        zero, scale = lo, 1.
    else:
        start, end = map(number, seg["seconds"])
        lo, hi = (start-origin)/beat, (end-origin)/beat
        zero, scale = -origin/beat, 1/beat
    if start<0 or hi<=lo or origin+lo*beat>=meta["shortEndSec"] or (
            "seconds" in seg and end>meta["shortEndSec"]):
        raise ValueError(f"Invalid SHORT interval {start}..{end}")
    return round(lo, 8), round(hi, 8), zero, scale


def lane_index(key):
    if not isinstance(key, str) or len(key)!=1 or key not in KEYS:
        raise ValueError(f"Expected D/F/J/K, got {key!r}")
    return KEYS.index(key)


def manual_note(item, bounds, meta, is_bars=False):
    _, intro_sec, outro_margin_sec, _, _, min_hold_sec, _, _ = load_constraints()
    lo, hi, zero, scale = bounds
    if set(item)-{"at","lane","type","duration","nodes"}:
        raise ValueError(f"Unknown field in {item}")
    kind, key = item["type"], item["lane"]
    lane = lane_index(key)
    at = round(zero + number(item["at"])*scale, 8)
    if is_bars and not any(abs(at * d - round(at * d)) <= 1e-3 * d for d in (1, 2, 3, 4)):
        raise ValueError(f"Off-grid bar note at beat {at}: use 4th/8th/12th/16th subdivision")
    length = round(number(item.get("duration",0))*scale, 8)
    when = meta["firstBeatSec"] + at*meta["beatSec"]
    if not lo<=at<hi or when<intro_sec or when+length*meta["beatSec"]>meta["shortEndSec"]-outro_margin_sec:
        raise ValueError(f"Note outside interval or playable SHORT at {when:.4f}s")
    if kind not in ("tap","hold","flick","slide") or length<0 or (
            (kind in ("hold","slide")) != (length>0)):
        raise ValueError(f"Invalid type/duration at {when:.4f}s")
    if length and length*meta["beatSec"]<min_hold_sec:
        raise ValueError(f"Hold shorter than {int(round(min_hold_sec*1000))}ms at {when:.4f}s")
    nodes = None
    if kind=="slide":
        nodes = [dict(at=round(zero+number(n["at"])*scale,8),lane=lane_index(n["lane"])) for n in item["nodes"]]
        if len(nodes)<2 or nodes[0]!=dict(at=at,lane=lane) or abs(nodes[-1]["at"]-at-length)>1e-6 or any(
                b["at"]<=a["at"] for a,b in zip(nodes,nodes[1:])):
            raise ValueError(f"Invalid slide at {when:.4f}s")
    elif "nodes" in item:
        raise ValueError("Only slide supports nodes")
    section = next(s["id"] for s in meta["sections"] if s["startSec"]<=when<s["endSec"])
    return dict(at=at, lane=lane, key=key, type=kind, duration=length, nodes=nodes,
                section=section, gridAt=round(at*4)/4, source="manual", tutorial=False)


def check_and_group(notes, meta):
    # Include holds that started outside the edited section. Never drop a user's note.
    max_simul, _, _, min_gap_sec, min_release_sec, _, min_same_hand_sec, max_streak = load_constraints()
    beat = meta["beatSec"]
    busy = []
    previous = None
    release = [-math.inf]*4
    hand_last = [-math.inf, -math.inf]
    streak_lane = -1
    streak_count = 0
    for i,n in enumerate(notes):
        start = n["at"]
        when = meta["firstBeatSec"]+start*beat
        if previous is not None and 0 < (start-previous)*beat < min_gap_sec-1e-8:
            raise ValueError(f"{when:.5f}s: space notes by {int(round(min_gap_sec*1000))}ms or use an exact chord")
        previous = start
        lanes = {n["lane"]} | {nd["lane"] for nd in n.get("nodes") or []}
        if any((start-release[l])*beat < min_release_sec for l in lanes):
            raise ValueError(f"{when:.5f}s: same-lane collision or insufficient release gap on {n['key']}")
        is_chord = (i > 0 and abs(notes[i-1]["at"] - start) < 1e-6) or (i + 1 < len(notes) and abs(notes[i+1]["at"] - start) < 1e-6)
        hand = n["lane"] // 2
        if n.get("source") == "manual" or not is_chord:
            dt_hand = (start - hand_last[hand]) * beat
            if 1e-6 < dt_hand < min_same_hand_sec - 1e-6:
                raise ValueError(f"{when:.5f}s: same-hand rapid jack ({dt_hand*1000:.1f}ms < {int(round(min_same_hand_sec*1000))}ms) on {n['key']}")
        if n.get("source") == "manual":
            if is_chord:
                streak_lane, streak_count = n["lane"], 1
            elif n["lane"] == streak_lane:
                streak_count += 1
                if streak_count > max_streak:
                    raise ValueError(f"{when:.5f}s: more than {max_streak} consecutive same-lane notes on {n['key']}")
            else:
                streak_lane, streak_count = n["lane"], 1
        hand_last[hand] = start
        for lane in lanes:
            release[lane] = start + n["duration"]
        busy = [end for end in busy if end>start-1e-7]
        if len(busy)>=max_simul:
            raise ValueError(f"{when:.5f}s: more than {max_simul} simultaneous notes")
        busy.append(start+n["duration"])
        if n.get("source")=="manual":
            other = (i>0 and notes[i-1]["at"]==start) or (i+1<len(notes) and notes[i+1]["at"]==start)
            n["chordCount"] = 2 if other else 1
            n["chordId"] = 2000000+i-int(i>0 and notes[i-1]["at"]==start) if other else 0


def apply_segments(notes, meta, config, difficulty):
    if set(config)!={"segments"} or not isinstance(config["segments"],list):
        raise ValueError("Expected a segments array")
    intervals = []
    additions = []
    for i,seg in enumerate(config["segments"]):
        bounds = region(seg,meta)
        if seg["difficulty"]!=difficulty:
            continue
        lo,hi = bounds[:2]
        if any(lo<b and hi>a for a,b in intervals):
            raise ValueError(f"{difficulty} segment {i+1} overlaps another segment")
        intervals.append((lo,hi))
        additions.extend(manual_note(n,bounds,meta,is_bars=("bars" in seg)) for n in seg["notes"])
    if not intervals:
        return notes
    result = [n for n in notes if not any(a<=n["at"]<b for a,b in intervals)] + additions
    result.sort(key=lambda n:(n["at"],n["lane"]))
    if not result:
        raise ValueError("Empty chart")
    check_and_group(result,meta)
    return result


def extract(notes, meta, seg):
    lo,hi,zero,scale = region(seg,meta)
    def stamp(x):
        return round((x-zero)/scale,10)
    for n in notes:
        if lo <= n["at"] < hi:
            item = dict(at=stamp(n["at"]), lane=n["key"], type=n["type"])
            if n["duration"]:
                item["duration"] = round(n["duration"]/scale,10)
            if n["nodes"]:
                item["nodes"] = [dict(at=stamp(nd["at"]),lane=KEYS[nd["lane"]]) for nd in n["nodes"]]
            seg["notes"].append(item)
    return seg


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("difficulty", choices=["easy","hard"])
    interval = parser.add_mutually_exclusive_group(required=True)
    interval.add_argument("--seconds", type=float, nargs=2, metavar=("FROM","UNTIL"))
    interval.add_argument("--bars", type=int, nargs=2, metavar=("FIRST","UNTIL"))
    parser.add_argument("--edit", action="store_true", help="append to aizo.overrides.json")
    args = parser.parse_args()
    meta = read(CHARTS/"manifest.json")
    notes = read(CHARTS/(args.difficulty+".json"))["short"]
    choice = {"bars":args.bars} if args.bars else {"seconds":args.seconds}
    try:
        seg = extract(notes,meta,dict(difficulty=args.difficulty, **choice, notes=[]))
        if not args.edit:
            print(json.dumps(seg, indent=2))
            return
        config = read(CONFIG)
        config["segments"].append(seg)
        apply_segments(notes,meta,config,args.difficulty)
        tmp = CONFIG.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(config, indent=2)+"\n",encoding="utf8")
        tmp.replace(CONFIG)
        print(f"{len(seg['notes'])} notes -> {CONFIG}")
    except (ValueError,KeyError,TypeError) as exc:
        parser.error(str(exc))


if __name__=="__main__":
    main()
