"""End-to-end isolated verification for manual SHORT chart overrides.

Runs inside a temporary directory so public/audio/charts/ and
tools/aizo.overrides.json are never modified.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT / "tools"
CHARTS = ROOT / "public/audio/charts"
OVERRIDES = TOOLS / "aizo.overrides.json"


def run_cmd(args):
    return subprocess.run(args, cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def main():
    orig_overrides_bytes = OVERRIDES.read_bytes()

    # 1. View mode prints valid JSON without modifying tools/aizo.overrides.json.
    view = run_cmd([sys.executable, "-B", "tools/chart_segment.py", "hard", "--bars", "10", "12"])
    assert view.returncode == 0, view.stderr
    viewed = json.loads(view.stdout)
    assert viewed["difficulty"] == "hard" and viewed["bars"] == [10, 12] and isinstance(viewed["notes"], list)
    assert OVERRIDES.read_bytes() == orig_overrides_bytes, "view mode modified aizo.overrides.json"

    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        out_dir = tmp_path / "charts"
        valid_ov = tmp_path / "valid.overrides.json"

        meta = read_json(CHARTS / "manifest.json")
        hard_src = read_json(CHARTS / "hard.json")["short"]
        easy_src = read_json(CHARTS / "easy.json")["short"]
        beat = meta["beatSec"]
        origin = meta["firstBeatSec"]

        # Choose safe intervals away from boundary notes (<113ms) inside existing charts.
        bar_lo, bar_hi = 11, 13  # 40..48 beats (~12.45s..14.88s)
        lo_b, hi_b = (bar_lo - 1) * 4, (bar_hi - 1) * 4
        # Place manual notes well inside [lo_b + 0.6, hi_b - 0.6] so boundary auto notes keep >=113ms spacing.
        hard_seg = {
            "difficulty": "hard",
            "bars": [bar_lo, bar_hi],
            "notes": [
                {"at": 1.0, "lane": "D", "type": "tap"},
                {"at": 1.0, "lane": "K", "type": "tap"},
                {"at": 2.0, "lane": "F", "type": "hold", "duration": 1.0},
                {"at": 3.5, "lane": "J", "type": "flick"},
                {
                    "at": 4.5,
                    "lane": "D",
                    "type": "slide",
                    "duration": 1.5,
                    "nodes": [
                        {"at": 4.5, "lane": "D"},
                        {"at": 5.25, "lane": "F"},
                        {"at": 6.0, "lane": "J"},
                    ],
                },
            ],
        }
        easy_seg = {
            "difficulty": "easy",
            "seconds": [24.0, 27.0],
            "notes": [
                {"at": 24.6, "lane": "D", "type": "tap"},
                {"at": 25.3, "lane": "F", "type": "hold", "duration": 0.6},
                {"at": 26.3, "lane": "J", "type": "tap"},
            ],
        }
        valid_ov.write_text(json.dumps({"segments": [hard_seg, easy_seg]}, indent=2), encoding="utf-8")

        # 2. Run make_chart.py into temp dir twice and verify determinism + preservation.
        for run_idx in range(2):
            res = run_cmd([
                sys.executable, "-B", "tools/make_chart.py",
                "--out", str(out_dir), "--overrides", str(valid_ov),
            ])
            assert res.returncode == 0, f"make_chart failed on run {run_idx + 1}: {res.stderr}"
            if run_idx == 0:
                first_hard_bytes = (out_dir / "hard.json").read_bytes()
                first_easy_bytes = (out_dir / "easy.json").read_bytes()
                first_manifest_bytes = (out_dir / "manifest.json").read_bytes()
            else:
                assert (out_dir / "hard.json").read_bytes() == first_hard_bytes, "hard.json not deterministic"
                assert (out_dir / "easy.json").read_bytes() == first_easy_bytes, "easy.json not deterministic"
                assert (out_dir / "manifest.json").read_bytes() == first_manifest_bytes, "manifest.json not deterministic"

        out_manifest = read_json(out_dir / "manifest.json")
        out_hard = read_json(out_dir / "hard.json")
        out_easy = read_json(out_dir / "easy.json")
        assert out_manifest["maxSimultaneousNotes"] <= 2

        manual_hard = [n for n in out_hard["short"] if n.get("source") == "manual"]
        assert len(manual_hard) == 5, f"expected 5 manual hard notes, got {len(manual_hard)}"
        assert [n["type"] for n in manual_hard] == ["tap", "tap", "hold", "flick", "slide"]
        assert manual_hard[0]["chordCount"] == 2 and manual_hard[1]["chordCount"] == 2
        assert manual_hard[0]["chordId"] == manual_hard[1]["chordId"] > 0
        assert out_hard["full"] == read_json(CHARTS / "hard.json")["full"], "hard full array changed"

        manual_easy = [n for n in out_easy["short"] if n.get("source") == "manual"]
        assert len(manual_easy) == 3, f"expected 3 manual easy notes, got {len(manual_easy)}"
        assert [n["type"] for n in manual_easy] == ["tap", "hold", "tap"]
        assert out_easy["full"] == read_json(CHARTS / "easy.json")["full"], "easy full array changed"

        # 3. Invalid overrides must fail non-zero and preserve existing charts unchanged.
        invalid_cases = {
            "triple_chord": {
                "segments": [{
                    "difficulty": "hard",
                    "bars": [bar_lo, bar_hi],
                    "notes": [
                        {"at": 1.0, "lane": "D", "type": "tap"},
                        {"at": 1.0, "lane": "F", "type": "tap"},
                        {"at": 1.0, "lane": "J", "type": "tap"},
                    ],
                }]
            },
            "same_lane_overlap": {
                "segments": [{
                    "difficulty": "hard",
                    "bars": [bar_lo, bar_hi],
                    "notes": [
                        {"at": 1.0, "lane": "D", "type": "hold", "duration": 1.5},
                        {"at": 1.5, "lane": "D", "type": "tap"},
                    ],
                }]
            },
            "overlapping_segments": {
                "segments": [
                    {"difficulty": "easy", "seconds": [24.0, 27.0], "notes": [{"at": 25.0, "lane": "D", "type": "tap"}]},
                    {"difficulty": "easy", "seconds": [26.0, 29.0], "notes": [{"at": 27.5, "lane": "F", "type": "tap"}]},
                ]
            },
            "same_hand_16th_jack": {
                "segments": [{
                    "difficulty": "hard",
                    "bars": [bar_lo, bar_hi],
                    "notes": [
                        {"at": 1.0, "lane": "D", "type": "tap"},
                        {"at": 1.25, "lane": "F", "type": "tap"},
                    ],
                }]
            },
            "triple_same_lane": {
                "segments": [{
                    "difficulty": "hard",
                    "bars": [bar_lo, bar_hi],
                    "notes": [
                        {"at": 1.0, "lane": "D", "type": "tap"},
                        {"at": 2.0, "lane": "D", "type": "tap"},
                        {"at": 3.0, "lane": "D", "type": "tap"},
                    ],
                }]
            },
        }
        for name, payload in invalid_cases.items():
            bad_ov = tmp_path / f"{name}.json"
            bad_ov.write_text(json.dumps(payload), encoding="utf-8")
            bad = run_cmd([
                sys.executable, "-B", "tools/make_chart.py",
                "--out", str(out_dir), "--overrides", str(bad_ov),
            ])
            assert bad.returncode != 0, f"{name} unexpectedly succeeded"
            assert (out_dir / "hard.json").read_bytes() == first_hard_bytes, f"{name} corrupted hard.json"
            assert (out_dir / "easy.json").read_bytes() == first_easy_bytes, f"{name} corrupted easy.json"
            assert (out_dir / "manifest.json").read_bytes() == first_manifest_bytes, f"{name} corrupted manifest.json"

        # Sanity note: verify we did not touch source files.
        assert hard_src == read_json(CHARTS / "hard.json")["short"]
        assert easy_src == read_json(CHARTS / "easy.json")["short"]
        assert OVERRIDES.read_bytes() == orig_overrides_bytes
        assert (24.0 - origin) / beat > 0 and lo_b < hi_b

    print("OVERRIDES_OK")


if __name__ == "__main__":
    main()
