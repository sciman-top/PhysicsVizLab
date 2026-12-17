#!/usr/bin/env python3
"""
Pack player.html + timeline.json + 4K WebP image (+ optional embedded MP3 narration)
into a zero-CDN standalone offline interactive teaching walkthrough HTML.
"""

from __future__ import annotations

import argparse
import base64
import json
import pathlib
import subprocess
import sys
import tempfile

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]


def encode_audio_data_uri(audio_path: pathlib.Path, bitrate: str = "64k") -> str:
    """Transcode shot WAV/MP3 to compact mono MP3 data URI for single-file offline HTML."""
    with tempfile.TemporaryDirectory() as td:
        out_mp3 = pathlib.Path(td) / "clip.mp3"
        cmd = [
            "ffmpeg",
            "-y",
            "-v",
            "error",
            "-i",
            str(audio_path),
            "-ac",
            "1",
            "-ar",
            "24000",
            "-b:a",
            bitrate,
            str(out_mp3),
        ]
        subprocess.run(cmd, check=True)
        b64 = base64.b64encode(out_mp3.read_bytes()).decode("ascii")
        return f"data:audio/mpeg;base64,{b64}"


def main() -> int:
    parser = argparse.ArgumentParser(description="Build standalone offline interactive walkthrough HTML.")
    parser.add_argument("--timeline", required=True, help="Path to timeline.json")
    parser.add_argument("--image", help="Optional override image (e.g. 4K WebP for compact single-file HTML)")
    parser.add_argument("--out", required=True, help="Output HTML path")
    parser.add_argument("--embed-audio", action="store_true", help="Embed compact mono MP3 per shot for offline playback")
    args = parser.parse_args()

    tl_path = pathlib.Path(args.timeline).resolve()
    timeline = json.loads(tl_path.read_text(encoding="utf-8"))

    img_path = pathlib.Path(args.image).resolve() if args.image else pathlib.Path(timeline["imagePath"]).resolve()
    ext = img_path.suffix.lower()
    mime = "image/webp" if ext == ".webp" else "image/png"
    b64 = base64.b64encode(img_path.read_bytes()).decode("ascii")
    data_uri = f"data:{mime};base64,{b64}"

    embedded_shots = []
    for s in timeline["shots"]:
        audio_uri = None
        if args.embed_audio and s.get("audioFile"):
            ap = pathlib.Path(s["audioFile"])
            if ap.exists():
                audio_uri = encode_audio_data_uri(ap)
        embedded_events = []
        for ev in s.get("stateEvents", []):
            ev_copy = dict(ev)
            if ev_copy.get("type") == "imagePatch" and ev_copy.get("assetPath"):
                p_path = pathlib.Path(ev_copy["assetPath"])
                if p_path.exists():
                    p_ext = p_path.suffix.lower()
                    p_mime = "image/webp" if p_ext == ".webp" else "image/png"
                    p_b64 = base64.b64encode(p_path.read_bytes()).decode("ascii")
                    ev_copy["dataUri"] = f"data:{p_mime};base64,{p_b64}"
                ev_copy.pop("assetPath", None)
            embedded_events.append(ev_copy)

        embedded_shots.append(
            {
                "id": s["id"],
                "kind": s.get("kind", "diagram"),
                "chapter": s["chapter"],
                "narration": s["narration"],
                "durationSec": s.get("durationSec", 10),
                "durationFrames": s.get("durationFrames", 300),
                "startFrame": s.get("startFrame", 0),
                "padStartSec": s.get("padStartSec", 0.2),
                "cameraRect": s["cameraRect"],
                "zoomEndMultiplier": s.get("zoomEndMultiplier", 1.0),
                "highlightStyle": s.get("highlightStyle", "spotlight"),
                "highlightRects": s.get("highlightRects", []),
                "wirePaths": s.get("wirePaths", []),
                "annotations": s.get("annotations", []),
                "lampGlows": s.get("lampGlows", []),
                "stateEvents": embedded_events,
                "principleOverlay": s.get("principleOverlay"),
                "dimOpacity": s.get("dimOpacity", 0.46),
                "minimap": s.get("minimap", True),
                "callout": s.get("callout"),
                "cardData": s.get("cardData"),
                "subtitles": s.get("subtitles", []),
                "audioDataUri": audio_uri,
            }
        )

    clean_tl = {
        "schemaVersion": timeline["schemaVersion"],
        "slug": timeline["slug"],
        "title": timeline["title"],
        "subtitle": timeline.get("subtitle", ""),
        "fps": timeline["fps"],
        "canvas": timeline["canvas"],
        "totalFrames": timeline["totalFrames"],
        "totalDurationSec": timeline["totalDurationSec"],
        "chapters": timeline["chapters"],
        "shots": embedded_shots,
    }

    template = (REPO_ROOT / "tools" / "video" / "player.html").read_text(encoding="utf-8")
    embed = (
        "<script>\n"
        f"window.__EMBEDDED_TIMELINE__ = {json.dumps(clean_tl, ensure_ascii=False)};\n"
        f"window.__EMBEDDED_IMAGE__ = {json.dumps(data_uri)};\n"
        "</script>"
    )
    html = template.replace("<!-- __EMBEDDED_DATA__ -->", embed)

    out_path = pathlib.Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(html, encoding="utf-8")
    mb = out_path.stat().st_size / (1024 * 1024)
    print(f"[OK] Interactive walkthrough HTML built -> {out_path} ({mb:.2f} MB, audio={'embedded' if args.embed_audio else 'off'})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
