#!/usr/bin/env python3
"""
Audio-First TTS & Timeline generator (V2) for PhysicsVizLab programmatic explainer videos.
Features:
- Pluggable TTS backends: 'edge' (default, zero-VRAM zh-CN-XiaoxiaoNeural / YunyangNeural)
  and 'gemini' (optional cloud Gemini Flash TTS when GEMINI_API_KEY is set), plus per-shot
  'audioOverride' for teacher voice recordings.
- Shared physics pronunciation dictionary (tools/video/pronunciation.json) applied only to TTS
  input while keeping display subtitles scientifically exact.
- Per-shot rate/pitch prosody overrides and content-hash caching for instant incremental rebuilds.
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import hashlib
import json
import math
import os
import pathlib
import re
import shutil
import subprocess
import sys
import urllib.request
from typing import Any

import edge_tts

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
DEFAULT_PRONUNCIATION = pathlib.Path(__file__).resolve().parent / "pronunciation.json"


def sha256_str(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def ffprobe_duration(audio_path: pathlib.Path) -> float:
    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        str(audio_path),
    ]
    out = subprocess.check_output(cmd, text=True).strip()
    return float(out)


def apply_pronunciation(text: str, rules: list[dict[str, str]]) -> str:
    spoken = text
    for rule in rules:
        spoken = spoken.replace(rule["from"], rule["to"])
    return spoken


def split_display_clauses(text: str, max_chars: int = 23) -> list[str]:
    """Split Chinese narration into clean, readable subtitle clauses (<= max_chars)."""
    raw_parts = re.split(r"([。！？；，、：])", text.strip())
    clauses: list[str] = []
    buf = ""
    for part in raw_parts:
        if not part:
            continue
        if re.fullmatch(r"[。！？；，、：]", part):
            buf += part
            if part in "。！？；" or len(buf) >= 13:
                clauses.append(buf.strip())
                buf = ""
        else:
            if buf and len(buf) + len(part) > max_chars:
                clauses.append(buf.strip())
                buf = part
            else:
                buf += part
    if buf.strip():
        clauses.append(buf.strip())

    final: list[str] = []
    for c in clauses:
        clean = c.strip()
        if not clean:
            continue
        while len(clean) > max_chars + 4:
            final.append(clean[:max_chars])
            clean = clean[max_chars:]
        final.append(clean)
    return final


async def synthesize_edge_tts(
    spoken_text: str,
    voice: str,
    rate: str,
    pitch: str,
    out_mp3: pathlib.Path,
) -> list[dict[str, Any]]:
    communicate = edge_tts.Communicate(
        text=spoken_text,
        voice=voice,
        rate=rate,
        pitch=pitch,
        boundary="WordBoundary",
    )
    boundaries: list[dict[str, Any]] = []
    out_mp3.parent.mkdir(parents=True, exist_ok=True)
    with open(out_mp3, "wb") as f:
        async for chunk in communicate.stream():
            ctype = chunk.get("type")
            if ctype == "audio":
                f.write(chunk["data"])
            elif ctype in ("WordBoundary", "SentenceBoundary"):
                boundaries.append(
                    {
                        "offsetSec": chunk["offset"] / 10_000_000.0,
                        "durationSec": chunk["duration"] / 10_000_000.0,
                        "text": chunk.get("text", ""),
                    }
                )
    return boundaries


def synthesize_gemini_tts(
    spoken_text: str,
    model: str,
    voice_name: str,
    style_prompt: str,
    out_wav: pathlib.Path,
) -> list[dict[str, Any]]:
    """Official google-genai SDK Gemini TTS backend (fail-closed, reads GEMINI_API_KEY safely)."""
    from tts_providers import GeminiTTSProvider

    provider = GeminiTTSProvider()
    res = provider.synthesize(
        text=spoken_text,
        out_wav=out_wav,
        model=model or os.environ.get("GEMINI_TTS_MODEL", "gemini-3.8-flash-tts"),
        voice=voice_name or "Aoede",
        style_prompt=style_prompt,
    )
    print(
        f"  [Gemini OK] dur={res.audio_duration_sec}s gen={res.elapsed_sec}s "
        f"tok={res.prompt_tokens}/{res.output_tokens} ~${res.est_cost_usd:.5f}",
        flush=True,
    )
    return []


def map_clauses_to_timings(
    clauses: list[str],
    boundaries: list[dict[str, Any]],
    audio_dur: float,
    pad_start: float,
) -> list[dict[str, Any]]:
    if not clauses:
        return []

    def strip_punct(s: str) -> str:
        return re.sub(r"[\s。！？；，、：“”\"'（）()《》【】\[\]\-—·]", "", s)

    char_times: list[tuple[float, float]] = []
    for b in boundaries:
        clean_w = strip_punct(b["text"])
        if not clean_w:
            continue
        t0 = b["offsetSec"]
        dt = max(b["durationSec"], 0.02) / len(clean_w)
        for i in range(len(clean_w)):
            char_times.append((t0 + i * dt, t0 + (i + 1) * dt))

    total_clause_chars = sum(max(len(strip_punct(c)), 1) for c in clauses)
    use_boundaries = len(char_times) >= max(4, int(total_clause_chars * 0.55))

    timed: list[dict[str, Any]] = []
    cursor = 0
    for idx, clause in enumerate(clauses):
        clean_c = strip_punct(clause)
        n = max(len(clean_c), 1)
        if use_boundaries and cursor < len(char_times):
            start_t = char_times[cursor][0]
            end_idx = min(len(char_times) - 1, cursor + n - 1)
            end_t = char_times[end_idx][1]
            cursor = end_idx + 1
        else:
            prev_chars = sum(max(len(strip_punct(x)), 1) for x in clauses[:idx])
            start_t = (prev_chars / total_clause_chars) * audio_dur
            end_t = ((prev_chars + n) / total_clause_chars) * audio_dur

        display_text = clause.rstrip("，、。")
        timed.append(
            {
                "text": display_text,
                "startSec": round(pad_start + start_t, 3),
                "endSec": round(pad_start + end_t, 3),
            }
        )

    for i in range(len(timed) - 1):
        if timed[i]["endSec"] < timed[i + 1]["startSec"] - 0.05:
            timed[i]["endSec"] = round(timed[i + 1]["startSec"] - 0.02, 3)
        elif timed[i]["endSec"] > timed[i + 1]["startSec"]:
            timed[i]["endSec"] = timed[i + 1]["startSec"]
    if timed:
        timed[-1]["endSec"] = round(max(timed[-1]["endSec"], pad_start + audio_dur), 3)
    return timed


def resolve_camera_rect(
    camera: dict[str, Any],
    comp_map: dict[str, list[float]],
    canvas_w: float,
    canvas_h: float,
) -> list[float]:
    mode = camera.get("mode", "full")
    if mode == "full":
        return [0.0, 0.0, canvas_w, canvas_h]
    if mode == "rect" and camera.get("rect"):
        x1, y1, x2, y2 = [float(v) for v in camera["rect"]]
    else:
        ids = camera.get("targetIds", [])
        boxes = [comp_map[i] for i in ids if i in comp_map]
        if not boxes:
            return [0.0, 0.0, canvas_w, canvas_h]
        x1 = min(b[0] for b in boxes)
        y1 = min(b[1] for b in boxes)
        x2 = max(b[2] for b in boxes)
        y2 = max(b[3] for b in boxes)

    pad = float(camera.get("pad", 120))
    x1 = max(0.0, x1 - pad)
    y1 = max(0.0, y1 - pad)
    x2 = min(canvas_w, x2 + pad)
    y2 = min(canvas_h, y2 + pad)

    target_ar = canvas_w / canvas_h
    w = max(x2 - x1, 320.0)
    h = max(y2 - y1, 180.0)
    cx = (x1 + x2) / 2.0
    cy = (y1 + y2) / 2.0
    if w / h > target_ar:
        h = w / target_ar
    else:
        w = h * target_ar
    w = min(w, canvas_w)
    h = min(h, canvas_h)

    rx1 = max(0.0, min(canvas_w - w, cx - w / 2.0))
    ry1 = max(0.0, min(canvas_h - h, cy - h / 2.0))
    return [round(rx1, 1), round(ry1, 1), round(rx1 + w, 1), round(ry1 + h, 1)]


def fmt_srt_time(sec: float) -> str:
    ms = int(round(max(0.0, sec) * 1000))
    h, rem = divmod(ms, 3_600_000)
    m, rem = divmod(rem, 60_000)
    s, ms = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


async def build_timeline(
    storyboard_path: pathlib.Path,
    cache_dir: pathlib.Path,
    backend_override: str | None,
    force_tts: bool,
) -> pathlib.Path:
    sb = json.loads(storyboard_path.read_text(encoding="utf-8"))
    sb_dir = storyboard_path.parent

    diagram_path = (sb_dir / sb["diagramPath"]).resolve()
    diagram = json.loads(diagram_path.read_text(encoding="utf-8"))
    canvas_w = float(diagram["canvas"]["width"])
    canvas_h = float(diagram["canvas"]["height"])
    comp_map: dict[str, list[float]] = {
        c["id"]: [float(v) for v in c["bbox"]] for c in diagram.get("components", [])
    }

    pron_rules: list[dict[str, str]] = []
    if DEFAULT_PRONUNCIATION.exists():
        pron_rules = json.loads(DEFAULT_PRONUNCIATION.read_text(encoding="utf-8")).get("replacements", [])

    fps = int(sb.get("fps", 30))
    tts_cfg = sb.get("tts", {})
    backend = backend_override or tts_cfg.get("backend", "edge")
    voice = tts_cfg.get("voice", "zh-CN-XiaoxiaoNeural")
    default_rate = tts_cfg.get("rate", "+2%")
    default_pitch = tts_cfg.get("pitch", "+0Hz")
    style_prompt = tts_cfg.get("stylePrompt", "")
    default_pad_start = float(tts_cfg.get("padStartSec", 0.30))
    default_pad_end = float(tts_cfg.get("padEndSec", 0.45))

    audio_dir = cache_dir / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)

    timeline_shots: list[dict[str, Any]] = []
    srt_lines: list[str] = []
    srt_index = 1
    global_frame = 0
    global_sec = 0.0

    for shot in sb["shots"]:
        sid = shot["id"]
        narration = shot.get("narration", "").strip()
        spoken_text = apply_pronunciation(shot.get("spokenNarration", narration).strip(), pron_rules)
        audio_override = shot.get("audioOverride")
        pad_start = float(shot.get("padStartSec", default_pad_start))
        pad_end = float(shot.get("padEndSec", default_pad_end))
        rate = shot.get("rate", default_rate)
        pitch = shot.get("pitch", default_pitch)

        audio_out: pathlib.Path | None = None
        boundaries: list[dict[str, Any]] = []

        if not spoken_text and not audio_override:
            # Silent visual card (e.g. cover intro)
            audio_key = f"silent:{shot.get('silentDurationSec', 2.8)}"
            audio_dur = float(shot.get("silentDurationSec", 2.8))
            total_dur = audio_dur
            pad_start = 0.0
            pad_end = 0.0
        elif audio_override:
            src_audio = (sb_dir / audio_override).resolve()
            audio_key = sha256_str(f"override:{src_audio}:{src_audio.stat().st_mtime_ns}")
            audio_out = audio_dir / f"{sid}_{audio_key}{src_audio.suffix}"
            if not audio_out.exists():
                shutil.copy2(src_audio, audio_out)
            audio_dur = ffprobe_duration(audio_out)
            total_dur = pad_start + audio_dur + pad_end
        elif backend == "gemini":
            g_model = tts_cfg.get("model", os.environ.get("GEMINI_TTS_MODEL", "gemini-3.8-flash-tts"))
            shot_style = shot.get("stylePrompt", style_prompt)
            audio_key = sha256_str(f"gemini|{g_model}|{voice}|{shot_style}|{spoken_text}")
            audio_out = audio_dir / f"{sid}_{audio_key}.wav"
            if force_tts or not audio_out.exists():
                print(f"[Gemini TTS] Synthesizing {sid} ({len(spoken_text)} chars, {g_model}/{voice})...", flush=True)
                boundaries = synthesize_gemini_tts(spoken_text, g_model, voice, shot_style, audio_out)
            else:
                print(f"[Gemini TTS] Cache hit {sid}", flush=True)
            audio_dur = ffprobe_duration(audio_out)
            total_dur = pad_start + audio_dur + pad_end
        else:
            audio_key = sha256_str(f"edge|{voice}|{rate}|{pitch}|{spoken_text}")
            audio_out = audio_dir / f"{sid}_{audio_key}.mp3"
            meta_out = audio_dir / f"{sid}_{audio_key}.boundaries.json"
            if force_tts or not audio_out.exists() or not meta_out.exists():
                print(f"[Edge TTS] Synthesizing {sid} ({len(spoken_text)} chars, {voice}, {rate})...", flush=True)
                boundaries = await synthesize_edge_tts(spoken_text, voice, rate, pitch, audio_out)
                meta_out.write_text(json.dumps(boundaries, ensure_ascii=False, indent=2), encoding="utf-8")
            else:
                print(f"[Edge TTS] Cache hit {sid}", flush=True)
                boundaries = json.loads(meta_out.read_text(encoding="utf-8"))
            audio_dur = ffprobe_duration(audio_out)
            total_dur = pad_start + audio_dur + pad_end

        dur_frames = max(1, int(math.ceil(total_dur * fps)))
        actual_dur = dur_frames / fps

        clauses = split_display_clauses(narration) if narration else []
        subtitles = map_clauses_to_timings(clauses, boundaries, audio_dur, pad_start) if clauses else []

        for sub in subtitles:
            srt_lines.append(str(srt_index))
            srt_lines.append(
                f"{fmt_srt_time(global_sec + sub['startSec'])} --> {fmt_srt_time(global_sec + sub['endSec'])}"
            )
            srt_lines.append(sub["text"])
            srt_lines.append("")
            srt_index += 1

        cam_rect = resolve_camera_rect(shot.get("camera", {"mode": "full"}), comp_map, canvas_w, canvas_h)
        hl_rects: list[dict[str, Any]] = []
        for cid in shot.get("highlightIds", []):
            if cid in comp_map:
                hl_rects.append({"id": cid, "rect": comp_map[cid], "color": "#38BDF8"})
        for extra in shot.get("highlightRects", []):
            hl_rects.append(
                {
                    "id": extra.get("label", ""),
                    "rect": [float(v) for v in extra["rect"]],
                    "color": extra.get("color", "#FACC15"),
                    "label": extra.get("label", ""),
                }
            )

        resolved_events: list[dict[str, Any]] = []
        for ev in shot.get("stateEvents", []):
            ev_copy = dict(ev)
            if ev_copy.get("type") == "imagePatch" and ev_copy.get("src"):
                asset_abs = (sb_dir / ev_copy["src"]).resolve()
                ev_copy["assetPath"] = str(asset_abs)
                if asset_abs.exists():
                    ev_copy["assetHash"] = hashlib.sha256(asset_abs.read_bytes()).hexdigest()[:12]
            resolved_events.append(ev_copy)

        shot_payload = {
            "id": sid,
            "kind": shot.get("kind", "diagram"),
            "chapter": shot["chapter"],
            "narration": narration,
            "audioFile": str(audio_out.resolve()) if audio_out else None,
            "audioDurationSec": round(audio_dur, 3),
            "padStartSec": pad_start,
            "padEndSec": pad_end,
            "durationSec": round(actual_dur, 3),
            "startFrame": global_frame,
            "durationFrames": dur_frames,
            "cameraRect": cam_rect,
            "zoomEndMultiplier": float(shot.get("camera", {}).get("zoomEndMultiplier", 1.0)),
            "highlightStyle": shot.get("highlightStyle", "spotlight"),
            "highlightRects": hl_rects,
            "wirePaths": shot.get("wirePaths", []),
            "annotations": shot.get("annotations", []),
            "lampGlows": shot.get("lampGlows", []),
            "stateEvents": resolved_events,
            "principleOverlay": shot.get("principleOverlay"),
            "dimOpacity": float(shot.get("dimOpacity", 0.46)),
            "minimap": bool(shot.get("minimap", True)),
            "callout": shot.get("callout"),
            "cardData": shot.get("cardData"),
            "subtitles": subtitles,
        }
        shot_payload["shotHash"] = sha256_str(
            json.dumps(
                {
                    "v": "4.0-bt709",
                    "id": sid,
                    "kind": shot_payload["kind"],
                    "chapter": shot["chapter"],
                    "audioKey": audio_key,
                    "durationFrames": dur_frames,
                    "cameraRect": cam_rect,
                    "zoomEndMultiplier": shot_payload["zoomEndMultiplier"],
                    "highlightStyle": shot_payload["highlightStyle"],
                    "highlightRects": hl_rects,
                    "wirePaths": shot_payload["wirePaths"],
                    "annotations": shot_payload["annotations"],
                    "lampGlows": shot_payload["lampGlows"],
                    "stateEvents": resolved_events,
                    "principleOverlay": shot_payload["principleOverlay"],
                    "dimOpacity": shot_payload["dimOpacity"],
                    "minimap": shot_payload["minimap"],
                    "callout": shot_payload["callout"],
                    "cardData": shot_payload["cardData"],
                    "subtitles": subtitles,
                },
                sort_keys=True,
                ensure_ascii=False,
            )
        )
        timeline_shots.append(shot_payload)
        global_frame += dur_frames
        global_sec += actual_dur

    image_abs = (sb_dir / sb["imagePath"]).resolve()
    timeline = {
        "schemaVersion": "2.0",
        "slug": sb["slug"],
        "title": sb["title"],
        "subtitle": sb.get("subtitle", ""),
        "fps": fps,
        "canvas": {"width": canvas_w, "height": canvas_h},
        "imagePath": str(image_abs),
        "totalFrames": global_frame,
        "totalDurationSec": round(global_sec, 2),
        "chapters": list(dict.fromkeys(s["chapter"] for s in timeline_shots)),
        "shots": timeline_shots,
    }

    cache_dir.mkdir(parents=True, exist_ok=True)
    tl_path = cache_dir / "timeline.json"
    tl_path.write_text(json.dumps(timeline, ensure_ascii=False, indent=2), encoding="utf-8")
    srt_path = cache_dir / f"{sb['slug']}.srt"
    srt_path.write_text("\n".join(srt_lines), encoding="utf-8")

    print(
        f"[OK] Timeline V2 built: {len(timeline_shots)} shots, "
        f"{timeline['totalDurationSec']:.1f}s ({global_frame} frames @ {fps}fps) [backend={backend}, voice={voice}]"
    )
    print(f"     timeline -> {tl_path}")
    print(f"     srt      -> {srt_path}")
    return tl_path


def main() -> int:
    parser = argparse.ArgumentParser(description="Synthesize TTS and build deterministic video timeline (V2).")
    parser.add_argument("--storyboard", required=True, help="Path to storyboard.json")
    parser.add_argument("--cache-dir", help="Cache output directory (default: _external/video-cache/<slug>)")
    parser.add_argument("--backend", choices=["edge", "gemini"], help="Override TTS backend")
    parser.add_argument("--force-tts", action="store_true", help="Re-synthesize all TTS audio ignoring cache")
    args = parser.parse_args()

    sb_path = pathlib.Path(args.storyboard).resolve()
    sb = json.loads(sb_path.read_text(encoding="utf-8"))
    cache_dir = (
        pathlib.Path(args.cache_dir).resolve()
        if args.cache_dir
        else (REPO_ROOT / "_external" / "video-cache" / sb["slug"]).resolve()
    )
    asyncio.run(build_timeline(sb_path, cache_dir, args.backend, args.force_tts))
    return 0


if __name__ == "__main__":
    sys.exit(main())
