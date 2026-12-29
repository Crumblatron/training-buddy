#!/usr/bin/env python3
"""
Extract crisp, upright workout notebook pages from a phone video.

Usage:
  1) Extract 1-FPS frames + contact sheet to pick the clearest frame per spread:
     python .agents/skills/import-workout-notebook/scripts/extract_pages.py preview "<video.mp4>" --out "<scratch_dir>" [--fps 1]

  2) Export chosen frames upright for high-res transcription:
     python .agents/skills/import-workout-notebook/scripts/extract_pages.py pick "<scratch_dir>" --frames 2,9,15,23 --rotate ccw

  3) Validate workouts.json against exercises.json after updating:
     python .agents/skills/import-workout-notebook/scripts/extract_pages.py validate
"""

import argparse
import json
import math
import os
import shutil
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[4]
LOCAL_PYLIBS = REPO_ROOT / ".tools" / "pylibs"

ROTATE_FILTERS = {
    "none": None,
    "ccw": "transpose=2",
    "cw": "transpose=1",
    "180": "transpose=1,transpose=1",
}


def find_ffmpeg() -> str:
    """Find ffmpeg on PATH, in repo .tools/pylibs (imageio-ffmpeg), or system Python."""
    exe = shutil.which("ffmpeg")
    if exe:
        return exe

    if LOCAL_PYLIBS.exists():
        sys.path.insert(0, str(LOCAL_PYLIBS))
        # Direct binary search fallback inside .tools/pylibs
        for candidate in LOCAL_PYLIBS.rglob("ffmpeg*.exe"):
            return str(candidate)

    try:
        import imageio_ffmpeg  # type: ignore
        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        pass

    raise SystemExit(
        "ERROR: ffmpeg not found. Install imageio-ffmpeg into repo .tools/pylibs:\n"
        f'  python -m pip install --target "{LOCAL_PYLIBS}" imageio-ffmpeg'
    )


def cmd_preview(args: argparse.Namespace) -> None:
    ffmpeg = find_ffmpeg()
    video = Path(args.video)
    if not video.exists():
        raise SystemExit(f"ERROR: Video not found: {video}")

    out_dir = Path(args.out)
    frames_dir = out_dir / "frames"
    if frames_dir.exists():
        shutil.rmtree(frames_dir)
    frames_dir.mkdir(parents=True, exist_ok=True)

    # 1. Extract frames at requested FPS
    extract_cmd = [
        ffmpeg, "-y", "-i", str(video),
        "-vf", f"fps={args.fps}",
        "-q:v", "2",
        str(frames_dir / "frame_%03d.jpg"),
    ]
    res = subprocess.run(extract_cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise SystemExit(f"ffmpeg frame extraction failed:\n{res.stderr[-800:]}")

    frames = sorted(frames_dir.glob("frame_*.jpg"))
    if not frames:
        raise SystemExit("ERROR: No frames extracted.")

    # 2. Build contact sheet grid
    cols = min(7, len(frames))
    rows = math.ceil(len(frames) / cols)
    sheet_path = out_dir / "contact_sheet.jpg"
    tile_cmd = [
        ffmpeg, "-y",
        "-i", str(frames_dir / "frame_%03d.jpg"),
        "-vf", f"scale=240:-1,tile={cols}x{rows}",
        "-q:v", "4",
        str(sheet_path),
    ]
    res2 = subprocess.run(tile_cmd, capture_output=True, text=True)
    if res2.returncode != 0:
        raise SystemExit(f"ffmpeg contact sheet failed:\n{res2.stderr[-800:]}")

    print(f"Extracted {len(frames)} frames to: {frames_dir}")
    print(f"Contact sheet ({cols} cols x {rows} rows, left-to-right 1..{len(frames)}): {sheet_path}")


def cmd_pick(args: argparse.Namespace) -> None:
    ffmpeg = find_ffmpeg()
    out_dir = Path(args.out)
    frames_dir = out_dir / "frames"
    pages_dir = out_dir / "pages"
    if pages_dir.exists():
        shutil.rmtree(pages_dir)
    pages_dir.mkdir(parents=True, exist_ok=True)

    picks = [int(x.strip()) for x in args.frames.split(",") if x.strip()]
    vf = ROTATE_FILTERS[args.rotate]

    saved = []
    for idx, frame_num in enumerate(picks, 1):
        src = frames_dir / f"frame_{frame_num:03d}.jpg"
        if not src.exists():
            raise SystemExit(f"ERROR: Frame not found: {src}")
        dst = pages_dir / f"page_{idx:02d}_f{frame_num:03d}.jpg"
        if vf:
            cmd = [ffmpeg, "-y", "-i", str(src), "-vf", vf, "-q:v", "2", str(dst)]
            subprocess.run(cmd, check=True, capture_output=True)
        else:
            shutil.copy2(src, dst)
        saved.append(dst)

    print(f"Exported {len(saved)} upright page(s) to: {pages_dir}")
    for p in saved:
        print(f"  {p}")


def cmd_validate(_args: argparse.Namespace) -> None:
    ex_path = REPO_ROOT / "data" / "exercises.json"
    wo_path = REPO_ROOT / "data" / "workouts.json"

    ex_data = json.loads(ex_path.read_text(encoding="utf-8"))
    wo_data = json.loads(wo_path.read_text(encoding="utf-8"))

    muscles = set(ex_data.get("muscleGroups", []))
    by_id = {}
    by_alias = {}
    for ex in ex_data.get("exercises", []):
        by_id[ex["id"]] = ex
        by_alias[ex["name"].strip().lower()] = ex["id"]
        for alias in ex.get("aliases", []):
            by_alias[alias.strip().lower()] = ex["id"]
        for m in ex.get("primaryMuscles", []) + ex.get("secondaryMuscles", []):
            if m not in muscles:
                raise SystemExit(f"ERROR: Exercise '{ex['id']}' references unknown muscle '{m}'")

    seen_ids = set()
    total_sets = 0
    unmapped = []
    for w in wo_data.get("workouts", []):
        wid = w.get("id") or w.get("date")
        if wid in seen_ids:
            print(f"WARN: Duplicate workout id '{wid}'")
        seen_ids.add(wid)
        for entry in w.get("exercises", []):
            eid = entry.get("exerciseId")
            name = (entry.get("name") or "").strip().lower()
            if eid not in by_id and name not in by_alias:
                unmapped.append((w.get("date"), entry.get("name") or eid))
            total_sets += len(entry.get("sets", []))

    print(f"Exercises catalog: {len(by_id)} exercises across {len(muscles)} muscle groups")
    print(f"Workouts log: {len(wo_data.get('workouts', []))} workouts, {total_sets} sets")
    if unmapped:
        print("WARN: Unmapped exercises (add to data/exercises.json):")
        for date, name in unmapped:
            print(f"  {date}: {name}")
    else:
        print("All workout exercises map cleanly to data/exercises.json!")


def main() -> None:
    parser = argparse.ArgumentParser(description="Extract workout notebook pages from video.")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_prev = sub.add_parser("preview", help="Extract 1-FPS frames and a contact sheet.")
    p_prev.add_argument("video", help="Path to input video file (.mp4, .mov, .webm)")
    p_prev.add_argument("--out", required=True, help="Output directory (use scratch dir)")
    p_prev.add_argument("--fps", type=float, default=1.0, help="Frames per second (default: 1.0)")
    p_prev.set_defaults(func=cmd_preview)

    p_pick = sub.add_parser("pick", help="Export selected frames rotated upright.")
    p_pick.add_argument("out", help="Output directory used in 'preview'")
    p_pick.add_argument("--frames", required=True, help="Comma-separated 1-based frame numbers, e.g. 2,9,15")
    p_pick.add_argument(
        "--rotate",
        choices=list(ROTATE_FILTERS.keys()),
        default="ccw",
        help="Rotation to make notebook upright (default: ccw)",
    )
    p_pick.set_defaults(func=cmd_pick)

    p_val = sub.add_parser("validate", help="Validate data/workouts.json against data/exercises.json.")
    p_val.set_defaults(func=cmd_validate)

    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
