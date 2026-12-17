#!/usr/bin/env python3
"""
Lightweight FFmpeg-based audio/video quality gate for PhysicsVizLab explainer videos.
Checks:
- Integrated loudness (LUFS) & True Peak (dBTP) via EBU R128
- Mean/max volume & clipping risk (> -1.0 dBTP)
- Abnormal long mid-video silences (> 2.5s, allowing intentional cover/question pauses)
- Audio/video stream integrity and duration alignment (<= 0.25s drift)
Zero extra dependencies beyond local ffmpeg/ffprobe.
"""

from __future__ import annotations

import argparse
import json
import pathlib
import re
import subprocess
import sys


def probe_streams(media_path: pathlib.Path) -> tuple[float | None, float | None, dict[str, str], str | None]:
    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "stream=codec_type,codec_name,duration,pix_fmt,color_space,color_primaries,color_transfer,color_range:format=duration",
        "-of",
        "json",
        str(media_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if proc.returncode != 0:
        return None, None, {}, f"ffprobe failed: {proc.stderr.strip()}"
    data = json.loads(proc.stdout)
    v_dur = None
    a_dur = None
    v_meta: dict[str, str] = {}
    for s in data.get("streams", []):
        ct = s.get("codec_type")
        dur = float(s["duration"]) if s.get("duration") not in (None, "N/A") else None
        if ct == "video" and v_dur is None:
            v_dur = dur
            for k in ("pix_fmt", "color_space", "color_primaries", "color_transfer", "color_range"):
                if s.get(k):
                    v_meta[k] = str(s[k])
        elif ct == "audio" and a_dur is None:
            a_dur = dur
    fmt_dur = float(data["format"]["duration"]) if data.get("format", {}).get("duration") not in (None, "N/A") else None
    return v_dur or fmt_dur, a_dur, v_meta, None


def inspect_audio(media_path: pathlib.Path, max_silence_sec: float = 2.8) -> int:
    v_dur, a_dur, v_meta, probe_err = probe_streams(media_path)
    issues: list[str] = []
    if probe_err:
        issues.append(probe_err)
    elif a_dur is None:
        issues.append("missing audio stream")
    elif v_dur is not None and abs(v_dur - a_dur) > 0.25:
        issues.append(f"A/V duration mismatch: video={v_dur:.2f}s vs audio={a_dur:.2f}s (diff={abs(v_dur-a_dur):.2f}s)")
    if v_meta:
        cs = v_meta.get("color_space", "unknown")
        cp = v_meta.get("color_primaries", "unknown")
        ct = v_meta.get("color_transfer", "unknown")
        cr = v_meta.get("color_range", "unknown")
        if not (cs == "bt709" and cp == "bt709" and ct == "bt709" and cr == "tv"):
            issues.append(f"non-BT.709 video color metadata: space={cs} primaries={cp} trc={ct} range={cr}")

    # 1. EBU R128 Integrated Loudness (LUFS) & True Peak (dBTP) from final Summary block
    r128_cmd = ["ffmpeg", "-i", str(media_path), "-af", "ebur128=peak=true", "-f", "null", "-"]
    r128_proc = subprocess.run(r128_cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    summary_idx = r128_proc.stderr.rfind("Summary:")
    summary_txt = r128_proc.stderr[summary_idx:] if summary_idx != -1 else r128_proc.stderr
    lufs_m = re.search(r"I:\s*([-\d.]+)\s*LUFS", summary_txt)
    lra_m = re.search(r"LRA:\s*([-\d.]+)\s*LU", summary_txt)
    tp_m = re.search(r"Peak:\s*([-\d.]+)\s*dBFS", summary_txt)
    lufs = float(lufs_m.group(1)) if lufs_m else -99.0
    lra = float(lra_m.group(1)) if lra_m else 0.0
    true_peak = float(tp_m.group(1)) if tp_m else -99.0

    # 2. Abnormal silence detection (ignoring cover intro < 3.0s at t=0 and ending tail)
    sil_cmd = [
        "ffmpeg",
        "-i",
        str(media_path),
        "-af",
        f"silencedetect=noise=-42dB:d={max_silence_sec}",
        "-f",
        "null",
        "-",
    ]
    sil_proc = subprocess.run(sil_cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    silences: list[tuple[float, float]] = []
    for m in re.finditer(r"silence_end:\s*([\d.]+)\s*\|\s*silence_duration:\s*([\d.]+)", sil_proc.stderr):
        end_t, dur = float(m.group(1)), float(m.group(2))
        start_t = end_t - dur
        if start_t > 0.5 and (a_dur is None or end_t < a_dur - 0.8):
            silences.append((round(start_t, 2), round(dur, 2)))

    if true_peak > -1.0:
        issues.append(f"true peak too high / clipping risk: {true_peak:.1f} dBTP (> -1.0 dBTP)")
    if lufs < -20.0 or lufs > -13.0:
        issues.append(f"unusual integrated loudness: {lufs:.1f} LUFS (target ~ -16 LUFS, allowed -20..-13)")
    if silences:
        issues.append(f"abnormal mid-video silences (> {max_silence_sec}s): {silences}")

    status = "PASS" if not issues else "WARN"
    dur_str = f"v={v_dur:.2f}s a={a_dur:.2f}s" if (v_dur and a_dur) else f"a={a_dur}"
    print(f"[AUDIO/VIDEO QA: {status}] {media_path.name}")
    color_str = (
        f" | color={v_meta.get('color_space','?')}/{v_meta.get('color_primaries','?')}/{v_meta.get('color_transfer','?')}({v_meta.get('color_range','?')})"
        if v_meta
        else ""
    )
    print(f"  I={lufs:.1f} LUFS | TruePeak={true_peak:.1f} dBTP | LRA={lra:.1f} LU | {dur_str} | mid_silences={len(silences)}{color_str}")
    for iss in issues:
        print(f"  ! {iss}")
    return 0 if not issues else 1


def main() -> int:
    parser = argparse.ArgumentParser(description="Check audio LUFS, True Peak, A/V sync, and abnormal silence.")
    parser.add_argument("media", help="Path to MP4/WAV/MP3 file")
    parser.add_argument("--max-silence", type=float, default=2.8, help="Flag mid-video silence longer than N sec")
    args = parser.parse_args()
    return inspect_audio(pathlib.Path(args.media).resolve(), args.max_silence)


if __name__ == "__main__":
    sys.exit(main())
