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
import difflib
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


def _balance_clause_highlights(clauses: list[str]) -> list[str]:
    """Ensure every subtitle clause has balanced ==highlight== delimiters even when split mid-highlight."""
    balanced: list[str] = []
    in_hl = False
    for clause in clauses:
        text = clause
        if in_hl:
            text = "==" + text
        marker_count = text.count("==")
        if marker_count % 2 == 1:
            text = text + "=="
            in_hl = True
        else:
            in_hl = False
        text = text.replace("====", "")
        if text:
            balanced.append(text)
    return balanced


def split_display_clauses(text: str, max_chars: int = 23) -> list[str]:
    """Split Chinese narration into clean, readable subtitle clauses (<= max_chars visible chars).

    Keeps ==highlight== phrases intact when possible and treats '——' as a natural break.
    """
    raw_parts = re.split(r"(——|[。！？；，、：])", text.strip())
    vis_len = lambda s: len(s.replace("==", ""))
    clauses: list[str] = []
    buf = ""
    for part in raw_parts:
        if not part:
            continue
        in_hl = (buf.count("==") % 2) == 1
        if part == "——":
            if buf.strip() and not in_hl:
                clauses.append(buf.strip())
                buf = ""
            else:
                buf += part
        elif re.fullmatch(r"[。！？；，、：]", part):
            buf += part
            if part in "。！？；":
                clauses.append(buf.strip())
                buf = ""
            elif not in_hl and vis_len(buf) >= 13:
                clauses.append(buf.strip())
                buf = ""
        else:
            limit = max_chars + 4 if in_hl else max_chars
            if buf and not in_hl and vis_len(buf) + vis_len(part) > limit:
                clauses.append(buf.strip())
                buf = part
            elif buf and in_hl and vis_len(buf) + vis_len(part) > max_chars + 6:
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
        while vis_len(clean) > max_chars + 4:
            # Prefer cutting at the last punctuation outside ==...==, or just before an ==highlight== block
            best_cut = -1
            in_hl_scan = False
            seen_vis = 0
            for idx_c in range(len(clean)):
                if clean[idx_c : idx_c + 2] == "==":
                    if not in_hl_scan and 8 <= seen_vis <= max_chars + 2:
                        best_cut = idx_c
                    in_hl_scan = not in_hl_scan
                    continue
                if idx_c > 0 and clean[idx_c - 1 : idx_c + 1] == "==":
                    continue
                seen_vis += 1
                if not in_hl_scan and clean[idx_c] in "，、：；" and 8 <= seen_vis <= max_chars + 2:
                    best_cut = idx_c + 1
            if best_cut > 0:
                final.append(clean[:best_cut].strip())
                clean = clean[best_cut:].strip()
                continue
            # Fallback: cut at max_chars visible characters without slicing inside a '==' token
            cut = 0
            seen_vis = 0
            while cut < len(clean) and seen_vis < max_chars:
                if clean[cut : cut + 2] == "==":
                    cut += 2
                else:
                    cut += 1
                    seen_vis += 1
            final.append(clean[:cut])
            clean = clean[cut:]
        final.append(clean)
    return _balance_clause_highlights(final)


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


def strip_highlight_markup(s: str) -> str:
    """Remove ==highlight== display markers while keeping the underlying text intact."""
    return re.sub(r"==([^=]+)==", r"\1", s)


def strip_punct(s: str) -> str:
    return re.sub(r"[\s。！？；，、：“”\"'（）()《》【】\[\]\-—·…=]", "", strip_highlight_markup(s))


_WHISPER_MODELS: dict[str, Any] = {}


def decode_audio_16k_mono(audio_path: pathlib.Path) -> Any:
    """Decode any audio format to 16kHz mono float32 numpy array via ffmpeg (avoids PyAV API drift)."""
    import numpy as np  # type: ignore

    cmd = [
        "ffmpeg",
        "-v",
        "error",
        "-i",
        str(audio_path),
        "-f",
        "f32le",
        "-acodec",
        "pcm_f32le",
        "-ac",
        "1",
        "-ar",
        "16000",
        "pipe:1",
    ]
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
    return np.frombuffer(proc.stdout, dtype=np.float32)


def _to_fuzzy_pinyin_keys(text: str) -> list[str]:
    """Map each character to a normalized fuzzy pinyin key so Simplified/Traditional/homophones align cleanly."""
    try:
        from pypinyin import Style, lazy_pinyin  # type: ignore
    except ImportError:
        return list(text.lower())

    keys: list[str] = []
    for ch in text:
        py_list = lazy_pinyin(ch, style=Style.NORMAL, errors="default")
        py = (py_list[0] if py_list else ch).lower()
        # Normalize common Mandarin Whisper confusions (zh/z, ch/c, sh/s, l/n, ing/in, eng/en, ang/an)
        if py.startswith(("zh", "ch", "sh")):
            py = py[0] + py[2:]
        if py.startswith("l") and len(py) > 1:
            py = "n" + py[1:]
        if py.endswith(("ing", "eng", "ang")):
            py = py[:-1]
        keys.append(py)
    return keys


def detect_tts_audio_anomalies(
    raw_asr_text: str,
    ref_clean: str,
    first_aligned_offset: float,
    leading_extra_chars: int,
    audio_dur: float,
    style_prompt: str = "",
    tail_gap_sec: float = 0.0,
) -> list[str]:
    """Fail-closed guard against TTS prompt leakage, unexpected English, or leading/trailing hallucinations."""
    issues: list[str] = []
    asr_lower = (raw_asr_text or "").lower()
    ref_lower = (ref_clean or "").lower()

    if style_prompt:
        ref_words = set(re.findall(r"[a-z]{3,}", ref_lower))
        style_words = {
            w for w in re.findall(r"[a-z]{4,}", style_prompt.lower())
            if w not in ref_words
        }
        leaked = sorted(w for w in style_words if re.search(rf"\b{re.escape(w)}\b", asr_lower))
        if len(leaked) >= 2:
            issues.append(f"prompt_leak({','.join(leaked[:5])})")

    ref_latin = set(re.findall(r"[a-z]{3,}", ref_lower))
    asr_latin = [w for w in re.findall(r"[a-z]{3,}", asr_lower) if w not in ref_latin]
    if len(asr_latin) >= 3:
        issues.append(f"unexpected_english({','.join(asr_latin[:5])})")

    if first_aligned_offset > 1.8:
        issues.append(f"leading_offset({first_aligned_offset:.2f}s>1.8s)")
    elif leading_extra_chars >= 5 and first_aligned_offset > 1.1:
        issues.append(f"leading_hallucination({leading_extra_chars}ch,{first_aligned_offset:.2f}s)")

    if tail_gap_sec > 2.5:
        issues.append(f"trailing_hallucination(tail_gap={tail_gap_sec:.2f}s>2.5s)")

    if len(ref_clean) >= 20 and audio_dur > 0.1:
        cps = len(ref_clean) / audio_dur
        if cps < 2.8:
            issues.append(f"abnormal_slow_rate({cps:.2f}ch/s<2.8)")

    return issues


def align_audio_with_faster_whisper(
    audio_path: pathlib.Path,
    reference_text: str,
    audio_dur: float,
    model_size: str = "base",
    out_meta: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Optional lightweight CPU INT8 forced-alignment via faster-whisper + SequenceMatcher.

    Returns standard boundaries ([{offsetSec, durationSec, text}]) aligned to reference_text,
    or [] if faster-whisper is not installed or alignment fails (graceful fallback).
    """
    if not model_size or model_size == "none":
        return []
    ref_clean = strip_punct(reference_text)
    if not ref_clean:
        return []
    try:
        os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
        from faster_whisper import WhisperModel  # type: ignore
    except ImportError:
        return []

    try:
        model = _WHISPER_MODELS.get(model_size)
        if model is None:
            print(f"  [Align] Loading faster-whisper '{model_size}' (CPU int8)...", flush=True)
            model = WhisperModel(model_size, device="cpu", compute_type="int8")
            _WHISPER_MODELS[model_size] = model

        audio_np = decode_audio_16k_mono(audio_path)

        def _extract_asr_chars(prompt: str | None) -> tuple[list[tuple[str, float, float]], str]:
            segs, _ = model.transcribe(
                audio_np,
                language="zh",
                word_timestamps=True,
                initial_prompt=prompt,
                vad_filter=True,
            )
            chars: list[tuple[str, float, float]] = []
            raw_parts: list[str] = []
            for seg in segs:
                if seg.text:
                    raw_parts.append(seg.text)
                words = getattr(seg, "words", None) or []
                for w in words:
                    clean_w = strip_punct(w.word or "")
                    if not clean_w:
                        continue
                    t0 = max(0.0, float(w.start))
                    t1 = max(t0 + 0.02, float(w.end))
                    step = (t1 - t0) / len(clean_w)
                    for i, ch in enumerate(clean_w):
                        chars.append((ch, t0 + i * step, t0 + (i + 1) * step))
            return chars, " ".join(raw_parts).strip()

        min_chars = max(3, int(len(ref_clean) * 0.45))
        asr_chars, raw_asr_text = _extract_asr_chars(reference_text[:200])
        if len(asr_chars) < min_chars:
            # Whisper base occasionally truncates long Chinese segments when over-prompted; retry without prompt.
            retry_chars, retry_raw = _extract_asr_chars(None)
            if len(retry_chars) > len(asr_chars):
                asr_chars, raw_asr_text = retry_chars, retry_raw

        if len(asr_chars) < min_chars:
            return []

        asr_str = "".join(c[0] for c in asr_chars)
        ref_keys = _to_fuzzy_pinyin_keys(ref_clean)
        asr_keys = _to_fuzzy_pinyin_keys(asr_str)
        matcher = difflib.SequenceMatcher(None, ref_keys, asr_keys, autojunk=False)
        n = len(ref_clean)
        aligned_starts: list[float | None] = [None] * n
        aligned_ends: list[float | None] = [None] * n
        first_equal_offset: float | None = None
        first_equal_j: int = 0
        last_equal_end: float | None = None
        for tag, i1, i2, j1, j2 in matcher.get_opcodes():
            if tag == "equal":
                if first_equal_offset is None and (i2 - i1) >= 2 and i1 <= 8:
                    first_equal_offset = asr_chars[j1][1]
                    first_equal_j = j1
                last_equal_end = asr_chars[j2 - 1][2]
                for k in range(i2 - i1):
                    aligned_starts[i1 + k] = asr_chars[j1 + k][1]
                    aligned_ends[i1 + k] = asr_chars[j1 + k][2]
            elif tag == "replace" and (j2 - j1) > 0:
                span_t0 = asr_chars[j1][1]
                span_t1 = asr_chars[j2 - 1][2]
                step = max(0.02, span_t1 - span_t0) / max(1, i2 - i1)
                for k in range(i2 - i1):
                    aligned_starts[i1 + k] = span_t0 + k * step
                    aligned_ends[i1 + k] = span_t0 + (k + 1) * step

        if out_meta is not None:
            out_meta["rawAsrText"] = raw_asr_text
            out_meta["firstAlignedOffsetSec"] = (
                round(float(first_equal_offset), 3)
                if first_equal_offset is not None
                else round(float(asr_chars[0][1]), 3)
            )
            out_meta["leadingExtraChars"] = first_equal_j
            out_meta["tailGapSec"] = round(
                max(0.0, audio_dur - float(last_equal_end if last_equal_end is not None else audio_dur)),
                3,
            )

        i = 0
        while i < n:
            if aligned_starts[i] is not None:
                i += 1
                continue
            gap_start = i
            while i < n and aligned_starts[i] is None:
                i += 1
            gap_end = i
            left_t = aligned_ends[gap_start - 1] if gap_start > 0 else 0.0
            right_t = aligned_starts[gap_end] if gap_end < n else audio_dur
            left_t = float(left_t if left_t is not None else 0.0)
            right_t = max(left_t + 0.02 * (gap_end - gap_start), float(right_t if right_t is not None else audio_dur))
            step = (right_t - left_t) / (gap_end - gap_start)
            for k in range(gap_end - gap_start):
                aligned_starts[gap_start + k] = left_t + k * step
                aligned_ends[gap_start + k] = left_t + (k + 1) * step

        # Enforce strict monotonicity across all character timestamps to prevent Whisper jitter inversions
        prev_start = 0.0
        result_boundaries: list[dict[str, Any]] = []
        for idx in range(n):
            s_t = max(prev_start, min(audio_dur, float(aligned_starts[idx] or 0.0)))
            e_t = max(s_t + 0.015, min(audio_dur, float(aligned_ends[idx] or s_t + 0.02)))
            prev_start = s_t
            result_boundaries.append(
                {
                    "offsetSec": round(s_t, 4),
                    "durationSec": round(max(0.015, e_t - s_t), 4),
                    "text": ref_clean[idx],
                }
            )
        return result_boundaries
    except Exception as exc:
        print(f"  [Align WARN] faster-whisper alignment skipped ({exc}); falling back to heuristic timing.", flush=True)
        return []


def clause_speech_weight(clause: str) -> float:
    """Estimate relative Mandarin speaking weight including punctuation pauses."""
    chars = max(len(strip_punct(clause)), 1)
    pause = 0.0
    for ch in clause:
        if ch in "。！？":
            pause += 2.2
        elif ch in "；：":
            pause += 1.5
        elif ch in "，、—…":
            pause += 1.0
    return chars + pause


def map_clauses_to_timings(
    clauses: list[str],
    boundaries: list[dict[str, Any]],
    audio_dur: float,
    pad_start: float,
) -> list[dict[str, Any]]:
    if not clauses:
        return []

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

    weights = [clause_speech_weight(c) for c in clauses]
    total_weight = sum(weights) or 1.0
    cum_weight = 0.0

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
            start_t = (cum_weight / total_weight) * audio_dur
            end_t = ((cum_weight + weights[idx]) / total_weight) * audio_dur
        cum_weight += weights[idx]

        display_text = clause.rstrip("，、。")
        timed.append(
            {
                "text": display_text,
                "startSec": round(pad_start + start_t, 3),
                "endSec": round(pad_start + end_t, 3),
            }
        )

    # Enforce monotonic, non-overlapping subtitle intervals with readable minimum duration (>= 0.45s)
    min_sub_dur = 0.45
    max_end = round(pad_start + audio_dur, 3)
    for i in range(len(timed)):
        if i > 0 and timed[i]["startSec"] < timed[i - 1]["startSec"] + 0.15:
            timed[i]["startSec"] = round(min(max_end - 0.15, timed[i - 1]["startSec"] + min_sub_dur), 3)
        if timed[i]["endSec"] < timed[i]["startSec"] + min_sub_dur:
            timed[i]["endSec"] = round(min(max_end, timed[i]["startSec"] + min_sub_dur), 3)

    for i in range(len(timed) - 1):
        if timed[i]["endSec"] < timed[i + 1]["startSec"] - 0.05:
            timed[i]["endSec"] = round(timed[i + 1]["startSec"] - 0.02, 3)
        elif timed[i]["endSec"] > timed[i + 1]["startSec"]:
            if timed[i + 1]["startSec"] >= timed[i]["startSec"] + 0.25:
                timed[i]["endSec"] = timed[i + 1]["startSec"]
            else:
                mid = round((timed[i]["startSec"] + timed[i + 1]["endSec"]) * 0.5, 3)
                timed[i]["endSec"] = max(round(timed[i]["startSec"] + 0.20, 3), mid)
                timed[i + 1]["startSec"] = timed[i]["endSec"]
    if timed:
        timed[-1]["endSec"] = round(max(timed[-1]["endSec"], pad_start + audio_dur), 3)
        for idx_s, sub in enumerate(timed):
            if sub["endSec"] <= sub["startSec"]:
                raise RuntimeError(
                    f"Subtitle timing invariant violated at clause[{idx_s}]: "
                    f"{sub['startSec']}..{sub['endSec']} ({sub['text']!r})"
                )
    return timed


VALID_EASINGS = {"easeInOut", "linear", "easeOut", "easeIn", "hold", "smooth"}
VALID_SUBTITLE_MODES = {"dom", "ass", "none"}
KNOWN_SHOT_TYPOS = {
    "lessonStates": "lessonState",
    "audio_override": "audioOverride",
    "spoken_narration": "spokenNarration",
    "silentDuration": "silentDurationSec",
}
KNOWN_LS_TYPOS = {
    "onceEvent": "onceEvents",
    "event": "events",
    "track": "tracks",
    "cameraTracks": "cameraTrack",
    "url_query": "urlQuery",
}
KNOWN_CUE_TYPOS = {
    "at_cue": "atCue",
    "offsetSec": "cueOffsetSec",
    "cueOffset": "cueOffsetSec",
    "occurrence": "cueOccurrence",
}


def find_all_occurrences(haystack: str, needle: str) -> list[int]:
    positions: list[int] = []
    start = 0
    while True:
        idx = haystack.find(needle, start)
        if idx == -1:
            break
        positions.append(idx)
        start = idx + 1
    return positions


def validate_storyboard(
    sb: dict[str, Any],
    sb_dir: pathlib.Path,
) -> tuple[list[str], list[str], list[str]]:
    """Static pre-flight validator run before any TTS synthesis (or via --dry-run)."""
    errors: list[str] = []
    warnings: list[str] = []
    summary: list[str] = []

    for req in ("slug", "title", "shots"):
        if not sb.get(req):
            errors.append(f"Missing required top-level field '{req}'")
    shots = sb.get("shots")
    if not isinstance(shots, list) or len(shots) == 0:
        errors.append("'shots' must be a non-empty array")
        return errors, warnings, summary

    sub_mode = sb.get("subtitleMode", "dom")
    if sub_mode not in VALID_SUBTITLE_MODES:
        errors.append(f"Invalid subtitleMode {sub_mode!r}; expected one of {sorted(VALID_SUBTITLE_MODES)}")

    is_lesson = bool(sb.get("lessonHtml"))
    if is_lesson:
        lesson_path = (sb_dir / sb["lessonHtml"]).resolve()
        if not lesson_path.exists():
            errors.append(f"lessonHtml not found: {lesson_path}")
        if not sb.get("sceneId"):
            warnings.append("Missing top-level 'sceneId'; strongly recommended for cross-scene storyboards")
    else:
        for req_path_key in ("diagramPath", "imagePath"):
            if sb.get(req_path_key):
                resolved_p = (sb_dir / sb[req_path_key]).resolve()
                if not resolved_p.exists():
                    errors.append(f"{req_path_key} not found: {resolved_p}")

    seen_ids: set[str] = set()
    est_total_sec = 0.0
    total_cues = 0

    def check_cue_item(sid: str, label: str, item: dict[str, Any], narration_clean: str, allow_easing: bool) -> None:
        nonlocal total_cues
        for bad, good in KNOWN_CUE_TYPOS.items():
            if bad in item:
                errors.append(f"Shot '{sid}' ({label}): typo key '{bad}', did you mean '{good}'?")
        if allow_easing and "easing" in item and item["easing"] not in VALID_EASINGS:
            errors.append(f"Shot '{sid}' ({label}): invalid easing {item['easing']!r}; valid={sorted(VALID_EASINGS)}")
        if "cueOccurrence" in item:
            occ = item["cueOccurrence"]
            if not isinstance(occ, int) or isinstance(occ, bool) or occ < 1:
                errors.append(f"Shot '{sid}' ({label}): cueOccurrence must be an integer >= 1")
        if item.get("atCue"):
            total_cues += 1
            needle = strip_punct(str(item["atCue"]))
            if not needle:
                errors.append(f"Shot '{sid}' ({label}): empty atCue")
                return
            matches = find_all_occurrences(narration_clean, needle)
            if not matches:
                errors.append(f"Shot '{sid}' ({label}): atCue {item['atCue']!r} not found in narration")
            else:
                occ = item.get("cueOccurrence")
                if occ is not None and isinstance(occ, int) and occ > len(matches):
                    errors.append(
                        f"Shot '{sid}' ({label}): cueOccurrence={occ} exceeds match count ({len(matches)}) for {item['atCue']!r}"
                    )
                elif occ is None and len(matches) > 1:
                    warnings.append(
                        f"Shot '{sid}' ({label}): atCue {item['atCue']!r} matches {len(matches)} places in narration; "
                        "set 'cueOccurrence' or use a longer phrase to disambiguate"
                    )

    for shot in shots:
        sid = str(shot.get("id", "")).strip()
        if not sid:
            errors.append("Encountered shot with empty 'id'")
            continue
        if sid in seen_ids:
            errors.append(f"Duplicate shot id: '{sid}'")
        seen_ids.add(sid)

        for bad, good in KNOWN_SHOT_TYPOS.items():
            if bad in shot:
                errors.append(f"Shot '{sid}': typo key '{bad}', did you mean '{good}'?")

        narration = str(shot.get("narration", "")).strip()
        clean_nar = strip_punct(narration)
        est_sec = round(len(clean_nar) / 4.5 + float(shot.get("padStartSec", 0.14)) + float(shot.get("padEndSec", 0.24)), 1) if clean_nar else float(shot.get("silentDurationSec", 2.8))
        est_total_sec += est_sec
        if est_sec > 36.0:
            warnings.append(
                f"Shot '{sid}' (~{est_sec:.1f}s, {len(clean_nar)} chars) exceeds 36s; consider splitting into 15-25s beats for steadier TTS & finer cache"
            )
        if is_lesson and narration and "==" not in narration:
            warnings.append(
                f"Shot '{sid}': narration has no ==highlight== keywords; add ==...== around 1-2 core physics terms"
            )

        for overlay_key in ("spotlights", "annotations"):
            for idx, ov in enumerate(shot.get(overlay_key) or []):
                if not isinstance(ov, dict):
                    continue
                for cue_k, occ_k in (("startCue", "startOccurrence"), ("endCue", "endOccurrence")):
                    if ov.get(cue_k):
                        total_cues += 1
                        needle = strip_punct(str(ov[cue_k]))
                        if not needle:
                            errors.append(f"Shot '{sid}' ({overlay_key}[{idx}].{cue_k}): empty cue")
                            continue
                        matches = find_all_occurrences(clean_nar, needle)
                        if not matches:
                            errors.append(f"Shot '{sid}' ({overlay_key}[{idx}].{cue_k}): {ov[cue_k]!r} not found in narration")
                        else:
                            occ = ov.get(occ_k)
                            if occ is not None and isinstance(occ, int) and occ > len(matches):
                                errors.append(
                                    f"Shot '{sid}' ({overlay_key}[{idx}].{cue_k}): {occ_k}={occ} exceeds match count ({len(matches)})"
                                )
                            elif occ is None and len(matches) > 1:
                                warnings.append(
                                    f"Shot '{sid}' ({overlay_key}[{idx}].{cue_k}): {ov[cue_k]!r} matches {len(matches)} places; set '{occ_k}' or use a longer phrase"
                                )

        ls = shot.get("lessonState")
        shot_cues_before = total_cues
        if isinstance(ls, dict):
            for bad, good in KNOWN_LS_TYPOS.items():
                if bad in ls:
                    errors.append(f"Shot '{sid}' (lessonState): typo key '{bad}', did you mean '{good}'?")
            for list_key in ("events", "onceEvents"):
                for idx, ev in enumerate(ls.get(list_key) or []):
                    if isinstance(ev, dict):
                        check_cue_item(sid, f"{list_key}[{idx}]", ev, clean_nar, allow_easing=False)
            if isinstance(ls.get("tracks"), dict):
                for tname, kfs in ls["tracks"].items():
                    if isinstance(kfs, list):
                        for idx, kf in enumerate(kfs):
                            if isinstance(kf, dict):
                                check_cue_item(sid, f"tracks.{tname}[{idx}]", kf, clean_nar, allow_easing=True)
            if isinstance(ls.get("cameraTrack"), list):
                for idx, kf in enumerate(ls["cameraTrack"]):
                    if isinstance(kf, dict):
                        check_cue_item(sid, f"cameraTrack[{idx}]", kf, clean_nar, allow_easing=True)

        summary.append(
            f"  - {sid:32s} | {len(clean_nar):3d} chars | ~{est_sec:4.1f}s | cues={total_cues - shot_cues_before}"
        )

    summary.insert(0, f"[PREFLIGHT] {sb.get('slug', '?')} ({len(shots)} shots, ~{est_total_sec:.1f}s est, {total_cues} atCue anchors)")
    return errors, warnings, summary


def resolve_cue_ratio(
    sid: str,
    cue_text: str,
    cue_edge: str,
    cue_offset_sec: float,
    subtitles: list[dict[str, Any]],
    actual_dur: float,
    cue_occurrence: int | None = None,
    boundaries: list[dict[str, Any]] | None = None,
    pad_start: float = 0.0,
) -> float:
    """Resolve a semantic phrase cue (atCue) to a normalized [0, 1] shot ratio.

    Prefers character-level acoustic boundaries (e.g. faster-whisper / Edge WordBoundary)
    for ±40ms precision, falling back to subtitle-clause interpolation when unavailable.
    """
    needle = strip_punct(cue_text)
    if not needle:
        raise ValueError(f"Shot '{sid}': empty atCue value")

    char_spans: list[tuple[str, float, float]] = []
    if boundaries:
        for b in boundaries:
            clean_b = strip_punct(str(b.get("text", "")))
            if not clean_b:
                continue
            t0 = pad_start + float(b.get("offsetSec", 0.0))
            t1 = max(t0 + 0.02, t0 + float(b.get("durationSec", 0.02)))
            step = (t1 - t0) / len(clean_b)
            for i, ch in enumerate(clean_b):
                char_spans.append((ch, t0 + i * step, t0 + (i + 1) * step))

    haystack = "".join(c[0] for c in char_spans)
    matches = find_all_occurrences(haystack, needle) if haystack else []

    if not matches:
        char_spans = []
        for sub in subtitles:
            clean = strip_punct(sub["text"])
            if not clean:
                continue
            t0 = float(sub["startSec"])
            t1 = max(t0 + 0.02, float(sub["endSec"]))
            step = (t1 - t0) / len(clean)
            for i, ch in enumerate(clean):
                char_spans.append((ch, t0 + i * step, t0 + (i + 1) * step))
        haystack = "".join(c[0] for c in char_spans)
        matches = find_all_occurrences(haystack, needle)

    if not matches:
        raise ValueError(f"Shot '{sid}': atCue {cue_text!r} not found in narration subtitles")
    occ_idx = (cue_occurrence or 1) - 1
    if occ_idx < 0 or occ_idx >= len(matches):
        raise ValueError(
            f"Shot '{sid}': cueOccurrence={cue_occurrence} out of range (found {len(matches)} match(es) for {cue_text!r})"
        )
    pos = matches[occ_idx]

    sec = char_spans[pos + len(needle) - 1][2] if cue_edge == "end" else char_spans[pos][1]
    sec += float(cue_offset_sec or 0.0)
    ratio = sec / max(actual_dur, 1e-6)
    return round(max(0.0, min(1.0, ratio)), 4)


def resolve_lesson_state_cues(
    sid: str,
    lesson_state: dict[str, Any] | None,
    subtitles: list[dict[str, Any]],
    actual_dur: float,
    boundaries: list[dict[str, Any]] | None = None,
    pad_start: float = 0.0,
) -> dict[str, Any] | None:
    """Resolve optional atCue anchors in events, onceEvents, tracks, and cameraTrack."""
    if not lesson_state or not isinstance(lesson_state, dict):
        return lesson_state

    resolved = json.loads(json.dumps(lesson_state, ensure_ascii=False))
    resolved_count = 0

    for list_key in ("events", "onceEvents"):
        for ev in resolved.get(list_key) or []:
            if "atCue" in ev and ev["atCue"]:
                ev["atRatio"] = resolve_cue_ratio(
                    sid,
                    str(ev["atCue"]),
                    str(ev.get("cueEdge", "start")),
                    float(ev.get("cueOffsetSec", 0.0)),
                    subtitles,
                    actual_dur,
                    ev.get("cueOccurrence"),
                    boundaries,
                    pad_start,
                )
                resolved_count += 1

    if isinstance(resolved.get("tracks"), dict):
        for track_name, kfs in resolved["tracks"].items():
            if not isinstance(kfs, list):
                continue
            has_cue = False
            for kf in kfs:
                if "atCue" in kf and kf["atCue"]:
                    kf["at"] = resolve_cue_ratio(
                        sid,
                        str(kf["atCue"]),
                        str(kf.get("cueEdge", "start")),
                        float(kf.get("cueOffsetSec", 0.0)),
                        subtitles,
                        actual_dur,
                        kf.get("cueOccurrence"),
                        boundaries,
                        pad_start,
                    )
                    has_cue = True
                    resolved_count += 1
            if has_cue:
                kfs.sort(key=lambda item: float(item.get("at", 0.0)))

    if isinstance(resolved.get("cameraTrack"), list):
        has_cam_cue = False
        for kf in resolved["cameraTrack"]:
            if "atCue" in kf and kf["atCue"]:
                kf["at"] = resolve_cue_ratio(
                    sid,
                    str(kf["atCue"]),
                    str(kf.get("cueEdge", "start")),
                    float(kf.get("cueOffsetSec", 0.0)),
                    subtitles,
                    actual_dur,
                    kf.get("cueOccurrence"),
                    boundaries,
                    pad_start,
                )
                has_cam_cue = True
                resolved_count += 1
        if has_cam_cue:
            resolved["cameraTrack"].sort(key=lambda item: float(item.get("at", 0.0)))

    if resolved_count > 0:
        print(f"  [Cue] Resolved {resolved_count} atCue anchor(s) for {sid}", flush=True)
    return resolved


def resolve_director_overlays_cues(
    sid: str,
    items: list[dict[str, Any]] | None,
    subtitles: list[dict[str, Any]],
    actual_dur: float,
    boundaries: list[dict[str, Any]] | None = None,
    pad_start: float = 0.0,
) -> list[dict[str, Any]]:
    """Resolve optional startCue/endCue anchors on spotlights & annotations."""
    if not items or not isinstance(items, list):
        return []
    resolved = json.loads(json.dumps(items, ensure_ascii=False))
    for item in resolved:
        if not isinstance(item, dict):
            continue
        if item.get("startCue"):
            item["startRatio"] = resolve_cue_ratio(
                sid,
                str(item["startCue"]),
                str(item.get("startEdge", "start")),
                float(item.get("startOffsetSec", -0.08)),
                subtitles,
                actual_dur,
                item.get("startOccurrence"),
                boundaries,
                pad_start,
            )
        if item.get("endCue"):
            item["endRatio"] = resolve_cue_ratio(
                sid,
                str(item["endCue"]),
                str(item.get("endEdge", "end")),
                float(item.get("endOffsetSec", 0.12)),
                subtitles,
                actual_dur,
                item.get("endOccurrence"),
                boundaries,
                pad_start,
            )
    return resolved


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


def fmt_ass_time(sec: float) -> str:
    cs = int(round(max(0.0, sec) * 100))
    h, rem = divmod(cs, 360_000)
    m, rem = divmod(rem, 6_000)
    s, cs = divmod(rem, 100)
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def format_ass_text(text: str) -> str:
    escaped = text.replace("\\", r"\\").replace("{", r"\{").replace("}", r"\}")
    return re.sub(r"==([^=]+)==", r"{\\c&H0047E0FD&\\b1}\1{\\r}", escaped)


def write_ass_subtitles(
    ass_path: pathlib.Path,
    title: str,
    canvas_w: float,
    canvas_h: float,
    dialogues: list[tuple[float, float, str]],
) -> None:
    """Write PhysicsVizLab styled ASS subtitle file (for decoupled 3-second FFmpeg burn-in or soft subs)."""
    header = [
        "[Script Info]",
        f"Title: {title}",
        "ScriptType: v4.00+",
        f"PlayResX: {int(round(canvas_w))}",
        f"PlayResY: {int(round(canvas_h))}",
        "ScaledBorderAndShadow: yes",
        "WrapStyle: 2",
        "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        "Style: Default,Microsoft YaHei,42,&H00FFFFFF,&H0047E0FD,&H38180D09,&H38180D09,1,0,0,0,100,100,1,0,3,14,0,2,110,110,32,1",
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    for start_s, end_s, txt in dialogues:
        header.append(
            f"Dialogue: 0,{fmt_ass_time(start_s)},{fmt_ass_time(end_s)},Default,,0,0,0,,{format_ass_text(txt)}"
        )
    ass_path.write_text("\n".join(header) + "\n", encoding="utf-8-sig")


async def build_timeline(
    storyboard_path: pathlib.Path,
    cache_dir: pathlib.Path,
    backend_override: str | None,
    force_tts: bool,
    ignore_html_hash: bool = False,
    align_model: str = "base",
) -> pathlib.Path:
    sb = json.loads(storyboard_path.read_text(encoding="utf-8"))
    sb_dir = storyboard_path.parent

    errors, warnings, _ = validate_storyboard(sb, sb_dir)
    for w in warnings:
        print(f"[WARN] {w}", flush=True)
    if errors:
        for e in errors:
            print(f"[ERR]  {e}", file=sys.stderr, flush=True)
        raise SystemExit(1)

    is_lesson = bool(sb.get("lessonHtml"))
    lesson_html_abs: pathlib.Path | None = None
    lesson_html_hash = ""
    canvas_w = float(sb.get("canvas", {}).get("width", 1920))
    canvas_h = float(sb.get("canvas", {}).get("height", 1080))
    comp_map: dict[str, list[float]] = {}
    if is_lesson:
        lesson_html_abs = (sb_dir / sb["lessonHtml"]).resolve()
        if not ignore_html_hash and lesson_html_abs.exists():
            lesson_html_hash = hashlib.sha256(lesson_html_abs.read_bytes()).hexdigest()[:16]
    else:
        diagram_path = (sb_dir / sb["diagramPath"]).resolve()
        diagram = json.loads(diagram_path.read_text(encoding="utf-8"))
        canvas_w = float(diagram["canvas"]["width"])
        canvas_h = float(diagram["canvas"]["height"])
        comp_map = {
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
    ass_dialogues: list[tuple[float, float, str]] = []
    srt_index = 1
    global_frame = 0
    global_sec = 0.0

    for shot in sb["shots"]:
        sid = shot["id"]
        narration = shot.get("narration", "").strip()
        plain_narration = strip_highlight_markup(narration)
        spoken_source = strip_highlight_markup(shot.get("spokenNarration", narration).strip())
        spoken_text = apply_pronunciation(spoken_source, pron_rules)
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
            audio_key = sha256_str(f"gemini_sm_v2|{g_model}|{voice}|{shot_style}|{spoken_text}")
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

        alignment_source = "edge-boundary" if boundaries else "heuristic"
        if audio_out and not boundaries and plain_narration and align_model != "none":
            align_cache = audio_dir / f"{sid}_{audio_key}.aligned.{align_model}.v2.json"
            if not force_tts and align_cache.exists():
                boundaries = json.loads(align_cache.read_text(encoding="utf-8"))
                if boundaries:
                    alignment_source = f"faster-whisper:{align_model}"
            else:
                max_attempts = 2 if backend == "gemini" else 1
                shot_style_for_guard = shot.get("stylePrompt", style_prompt) if backend == "gemini" else ""
                for attempt in range(1, max_attempts + 1):
                    align_meta: dict[str, Any] = {}
                    boundaries = align_audio_with_faster_whisper(
                        audio_out, plain_narration, audio_dur, align_model, out_meta=align_meta
                    )
                    anomalies = (
                        detect_tts_audio_anomalies(
                            align_meta.get("rawAsrText", ""),
                            strip_punct(plain_narration),
                            float(align_meta.get("firstAlignedOffsetSec", 0.0)),
                            int(align_meta.get("leadingExtraChars", 0)),
                            audio_dur,
                            shot_style_for_guard,
                            float(align_meta.get("tailGapSec", 0.0)),
                        )
                        if align_meta
                        else []
                    )
                    if not anomalies:
                        break
                    if attempt < max_attempts and backend == "gemini":
                        print(
                            f"  [TTS GUARD WARN] {sid} attempt {attempt} failed integrity check "
                            f"({'; '.join(anomalies)}); re-synthesizing once...",
                            flush=True,
                        )
                        g_model = tts_cfg.get("model", os.environ.get("GEMINI_TTS_MODEL", "gemini-3.8-flash-tts"))
                        synthesize_gemini_tts(spoken_text, g_model, voice, shot_style_for_guard, audio_out)
                        audio_dur = ffprobe_duration(audio_out)
                        total_dur = pad_start + audio_dur + pad_end
                    else:
                        raise RuntimeError(
                            f"[TTS GUARD FAIL] {sid} failed audio integrity check: {'; '.join(anomalies)} "
                            f"(ASR: {align_meta.get('rawAsrText', '')[:100]!r})"
                        )
                if boundaries:
                    align_cache.write_text(json.dumps(boundaries, ensure_ascii=False), encoding="utf-8")
                    alignment_source = f"faster-whisper:{align_model}"
                    print(f"  [Align OK] {sid}: {len(boundaries)} char anchors via faster-whisper ({align_model})", flush=True)
        if audio_out and plain_narration and alignment_source == "heuristic" and align_model != "none":
            print(f"  [Align WARN] {sid}: acoustic alignment unavailable; using heuristic timing (may drift 0.3-1.0s).", flush=True)

        dur_frames = max(1, int(math.ceil(total_dur * fps)))
        actual_dur = dur_frames / fps

        clauses = split_display_clauses(narration) if narration else []
        subtitles = map_clauses_to_timings(clauses, boundaries, audio_dur, pad_start) if clauses else []

        for sub in subtitles:
            srt_lines.append(str(srt_index))
            srt_lines.append(
                f"{fmt_srt_time(global_sec + sub['startSec'])} --> {fmt_srt_time(global_sec + sub['endSec'])}"
            )
            srt_lines.append(strip_highlight_markup(sub["text"]))
            srt_lines.append("")
            ass_dialogues.append((global_sec + sub["startSec"], global_sec + sub["endSec"], sub["text"]))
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

        resolved_lesson_state = (
            resolve_lesson_state_cues(sid, shot.get("lessonState"), subtitles, actual_dur, boundaries, pad_start)
            if is_lesson
            else shot.get("lessonState")
        )
        resolved_spotlights = (
            resolve_director_overlays_cues(sid, shot.get("spotlights"), subtitles, actual_dur, boundaries, pad_start)
            if is_lesson
            else []
        )
        resolved_annotations = (
            resolve_director_overlays_cues(sid, shot.get("annotations"), subtitles, actual_dur, boundaries, pad_start)
            if is_lesson
            else shot.get("annotations", [])
        )

        shot_payload = {
            "id": sid,
            "kind": shot.get("kind", "lesson" if is_lesson else "diagram"),
            "chapter": shot["chapter"],
            "narration": narration,
            "audioFile": str(audio_out.resolve()) if audio_out else None,
            "audioDurationSec": round(audio_dur, 3),
            "alignmentSource": alignment_source,
            "padStartSec": pad_start,
            "padEndSec": pad_end,
            "durationSec": round(actual_dur, 3),
            "startFrame": global_frame,
            "durationFrames": dur_frames,
            "cameraRect": cam_rect,
            "zoomEndMultiplier": float(shot.get("camera", {}).get("zoomEndMultiplier", 1.0)),
            "highlightStyle": shot.get("highlightStyle", "spotlight"),
            "highlightRects": hl_rects,
            "spotlights": resolved_spotlights,
            "wirePaths": shot.get("wirePaths", []),
            "annotations": resolved_annotations,
            "lampGlows": shot.get("lampGlows", []),
            "stateEvents": resolved_events,
            "principleOverlay": shot.get("principleOverlay"),
            "dimOpacity": float(shot.get("dimOpacity", 0.46)),
            "minimap": bool(shot.get("minimap", True)),
            "callout": shot.get("callout"),
            "cardData": shot.get("cardData"),
            "lessonState": resolved_lesson_state,
            "subtitles": subtitles,
        }
        base_hash_payload = {
            "v": "4.3-lesson-bt709" if is_lesson else "4.0-bt709",
            "id": sid,
            "kind": shot_payload["kind"],
            "chapter": shot["chapter"],
            "audioKey": audio_key,
            "lessonHtmlHash": lesson_html_hash,
            "durationFrames": dur_frames,
            "cameraRect": cam_rect,
            "zoomEndMultiplier": shot_payload["zoomEndMultiplier"],
            "highlightStyle": shot_payload["highlightStyle"],
            "highlightRects": hl_rects,
            "spotlights": resolved_spotlights,
            "wirePaths": shot_payload["wirePaths"],
            "annotations": resolved_annotations,
            "lampGlows": shot_payload["lampGlows"],
            "stateEvents": resolved_events,
            "principleOverlay": shot_payload["principleOverlay"],
            "dimOpacity": shot_payload["dimOpacity"],
            "minimap": shot_payload["minimap"],
            "callout": shot_payload["callout"],
            "cardData": shot_payload["cardData"],
            "lessonState": resolved_lesson_state,
        }
        shot_payload["cleanShotHash"] = sha256_str(
            json.dumps(base_hash_payload, sort_keys=True, ensure_ascii=False)
        )
        shot_payload["shotHash"] = sha256_str(
            json.dumps({**base_hash_payload, "subtitles": subtitles}, sort_keys=True, ensure_ascii=False)
        )
        timeline_shots.append(shot_payload)
        global_frame += dur_frames
        global_sec += actual_dur

    timeline = {
        "schemaVersion": "2.0",
        "slug": sb["slug"],
        "title": sb["title"],
        "subtitle": sb.get("subtitle", ""),
        "fps": fps,
        "canvas": {"width": canvas_w, "height": canvas_h},
        "totalFrames": global_frame,
        "totalDurationSec": round(global_sec, 2),
        "chapters": list(dict.fromkeys(s["chapter"] for s in timeline_shots)),
        "shots": timeline_shots,
    }
    cache_dir.mkdir(parents=True, exist_ok=True)
    srt_path = cache_dir / f"{sb['slug']}.srt"
    srt_path.write_text("\n".join(srt_lines), encoding="utf-8")
    ass_path = cache_dir / f"{sb['slug']}.ass"
    write_ass_subtitles(ass_path, sb["title"], canvas_w, canvas_h, ass_dialogues)

    if is_lesson:
        timeline["lessonHtml"] = str(lesson_html_abs)
        timeline["lessonHtmlHash"] = lesson_html_hash
        timeline["sceneId"] = sb.get("sceneId", "convex-lens")
        timeline["minimalHud"] = bool(sb.get("minimalHud", False))
        timeline["stageOnly"] = bool(sb.get("stageOnly", sb.get("minimalHud", False)))
        timeline["subtitleMode"] = sb.get("subtitleMode", "dom")
    else:
        timeline["imagePath"] = str((sb_dir / sb["imagePath"]).resolve())
    timeline["srtFile"] = str(srt_path.resolve())
    timeline["assFile"] = str(ass_path.resolve())

    tl_path = cache_dir / "timeline.json"
    tl_path.write_text(json.dumps(timeline, ensure_ascii=False, indent=2), encoding="utf-8")

    print(
        f"[OK] Timeline V2 built: {len(timeline_shots)} shots, "
        f"{timeline['totalDurationSec']:.1f}s ({global_frame} frames @ {fps}fps) [backend={backend}, voice={voice}]"
    )
    print(f"     timeline -> {tl_path}")
    print(f"     srt      -> {srt_path}")
    print(f"     ass      -> {ass_path}")
    return tl_path


def main() -> int:
    parser = argparse.ArgumentParser(description="Synthesize TTS and build deterministic video timeline (V2).")
    parser.add_argument("--storyboard", required=True, help="Path to storyboard.json")
    parser.add_argument("--cache-dir", help="Cache output directory (default: _external/video-cache/<slug>)")
    parser.add_argument("--backend", choices=["edge", "gemini"], help="Override TTS backend")
    parser.add_argument("--force-tts", action="store_true", help="Re-synthesize all TTS audio ignoring cache")
    parser.add_argument("--ignore-html-hash", action="store_true", help="Do not include lessonHtml SHA-256 in shotHash")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Run static schema/atCue/pacing preflight validation without calling TTS or writing files",
    )
    parser.add_argument(
        "--align-model",
        default="base",
        choices=["tiny", "base", "small", "none"],
        help="Optional faster-whisper CPU model for Gemini/audioOverride forced alignment (default: base; 'none' disables)",
    )
    args = parser.parse_args()

    sb_path = pathlib.Path(args.storyboard).resolve()
    sb = json.loads(sb_path.read_text(encoding="utf-8"))
    if args.dry_run:
        errors, warnings, summary = validate_storyboard(sb, sb_path.parent)
        for line in summary:
            print(line)
        for w in warnings:
            print(f"[WARN] {w}")
        for e in errors:
            print(f"[ERR]  {e}", file=sys.stderr)
        if errors:
            print(f"[DRY-RUN FAIL] {len(errors)} error(s), {len(warnings)} warning(s)", file=sys.stderr)
            return 1
        print(f"[DRY-RUN PASS] 0 errors, {len(warnings)} warning(s)")
        return 0

    cache_dir = (
        pathlib.Path(args.cache_dir).resolve()
        if args.cache_dir
        else (REPO_ROOT / "_external" / "video-cache" / sb["slug"]).resolve()
    )
    asyncio.run(
        build_timeline(sb_path, cache_dir, args.backend, args.force_tts, args.ignore_html_hash, args.align_model)
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
