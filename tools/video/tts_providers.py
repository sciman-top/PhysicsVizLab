#!/usr/bin/env python3
"""
Model-agnostic TTS Provider abstraction for PhysicsVizLab (ADR-067).
Supports:
- GeminiTTSProvider (official google-genai SDK, zero-retry fail-closed, token & cost accounting)
- EdgeTTSProvider (free local-friendly neural TTS with WordBoundary timestamps)

Security: API keys are read strictly from process environment or Windows HKCU\\Environment
and are NEVER logged, printed, or written to disk.
"""

from __future__ import annotations

import asyncio
import dataclasses
import os
import pathlib
import platform
import time
import wave
from typing import Any


def _read_dotenv_key(env_names: tuple[str, ...]) -> str:
    """Read key from repo-root .env file without logging or printing."""
    dotenv_path = pathlib.Path(__file__).resolve().parents[2] / ".env"
    if not dotenv_path.is_file():
        return ""
    try:
        for raw_line in dotenv_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k = k.strip()
            if k in env_names:
                v = v.strip().strip('"').strip("'")
                if v:
                    return v
    except OSError:
        return ""
    return ""


def resolve_gemini_api_key() -> str:
    """Safely read PHYSICSVIZLAB_GEMINI_API_KEY (or fallback GEMINI_API_KEY) from process env, repo .env, or Windows User env."""
    env_names = ("PHYSICSVIZLAB_GEMINI_API_KEY", "GEMINI_API_KEY")
    for env_name in env_names:
        key = os.environ.get(env_name, "").strip()
        if key:
            return key
    dotenv_key = _read_dotenv_key(env_names)
    if dotenv_key:
        return dotenv_key
    if platform.system() == "Windows":
        try:
            import winreg

            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Environment") as reg:
                for env_name in env_names:
                    try:
                        val, _ = winreg.QueryValueEx(reg, env_name)
                        if isinstance(val, str) and val.strip():
                            return val.strip()
                    except OSError:
                        continue
        except OSError:
            pass
    return ""


@dataclasses.dataclass
class SynthesisResult:
    audio_path: pathlib.Path
    provider: str
    model: str
    voice: str
    elapsed_sec: float
    audio_duration_sec: float
    prompt_tokens: int = 0
    output_tokens: int = 0
    est_cost_usd: float = 0.0
    boundaries: list[dict[str, Any]] = dataclasses.field(default_factory=list)


# Official USD per 1M tokens (verified 2026-12-14 against ai.google.dev/gemini-api/docs/pricing)
GEMINI_TTS_PRICING_USD_PER_1M: dict[str, tuple[float, float]] = {
    "gemini-3.8-flash-tts": (0.50, 9.00),
    "gemini-3.8-flash-lite-tts": (0.50, 6.00),
    "gemini-3.1-flash-tts-preview": (0.50, 10.00),
    "gemini-2.5-flash-preview-tts": (0.50, 10.00),
    "gemini-2.5-pro-preview-tts": (1.00, 20.00),
}


def estimate_gemini_cost_usd(model: str, prompt_tokens: int, output_tokens: int) -> float:
    clean_model = model.removeprefix("models/")
    in_rate, out_rate = GEMINI_TTS_PRICING_USD_PER_1M.get(clean_model, (0.50, 10.00))
    return (prompt_tokens / 1_000_000.0) * in_rate + (output_tokens / 1_000_000.0) * out_rate


def _write_wav_from_inline(raw_bytes: bytes, mime_type: str, out_wav: pathlib.Path) -> float:
    """Write WAV file from Gemini inline_data (either RIFF WAV or raw 24kHz s16le mono PCM)."""
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    if raw_bytes[:4] == b"RIFF":
        out_wav.write_bytes(raw_bytes)
        with wave.open(str(out_wav), "rb") as wf:
            return wf.getnframes() / float(wf.getframerate())
    # Default Gemini L16 PCM: 24000 Hz, 1 channel, 16-bit signed little-endian
    sample_rate = 24000
    if "rate=" in (mime_type or ""):
        try:
            sample_rate = int(mime_type.split("rate=")[1].split(";")[0].strip())
        except ValueError:
            sample_rate = 24000
    with wave.open(str(out_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(raw_bytes)
    return (len(raw_bytes) / 2.0) / float(sample_rate)


class GeminiTTSProvider:
    """Official google-genai SDK TTS provider with strict fail-closed behavior (no auto-retries)."""

    def __init__(self, api_version: str = "v1beta") -> None:
        api_key = resolve_gemini_api_key()
        if not api_key:
            raise RuntimeError("PHYSICSVIZLAB_GEMINI_API_KEY (or GEMINI_API_KEY) is not set in Process or Windows User environment.")
        from google import genai

        self._client = genai.Client(api_key=api_key, http_options={"api_version": api_version})

    def list_tts_models(self) -> list[dict[str, Any]]:
        """Single minimal models.list() probe returning TTS-capable models."""
        out: list[dict[str, Any]] = []
        for m in self._client.models.list():
            name = getattr(m, "name", "") or ""
            if "tts" in name.lower():
                out.append(
                    {
                        "name": name,
                        "displayName": getattr(m, "display_name", ""),
                        "description": (getattr(m, "description", "") or "")[:160],
                    }
                )
        return out

    def synthesize(
        self,
        text: str,
        out_wav: pathlib.Path,
        model: str = "gemini-3.8-flash-tts",
        voice: str = "Aoede",
        style_prompt: str = "",
    ) -> SynthesisResult:
        import re
        from google.genai import types

        # Use official SpeechMetadata.style instead of prepending style_prompt to text,
        # because Gemini TTS treats Part.text strictly as a verbatim transcript.
        clean_style = re.sub(
            r"\s*Read ONLY the exact transcript\.?", "", style_prompt or "", flags=re.IGNORECASE
        ).strip()
        part = (
            types.Part(text=text, speech_metadata=types.SpeechMetadata(style=clean_style))
            if clean_style
            else types.Part(text=text)
        )
        contents = [types.Content(role="user", parts=[part])]
        config = types.GenerateContentConfig(
            response_modalities=["AUDIO"],
            speech_config=types.SpeechConfig(
                voice_config=types.VoiceConfig(
                    prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=voice)
                )
            ),
        )
        t0 = time.perf_counter()
        response = self._client.models.generate_content(
            model=model,
            contents=contents,
            config=config,
        )
        elapsed = time.perf_counter() - t0

        part = response.candidates[0].content.parts[0]
        inline = part.inline_data
        raw = inline.data if isinstance(inline.data, (bytes, bytearray)) else bytes(inline.data)
        dur_sec = _write_wav_from_inline(raw, getattr(inline, "mime_type", ""), out_wav)

        usage = getattr(response, "usage_metadata", None)
        p_tok = int(getattr(usage, "prompt_token_count", 0) or 0)
        o_tok = int(getattr(usage, "candidates_token_count", 0) or 0)
        cost = estimate_gemini_cost_usd(model, p_tok, o_tok)

        return SynthesisResult(
            audio_path=out_wav,
            provider="gemini",
            model=model,
            voice=voice,
            elapsed_sec=round(elapsed, 2),
            audio_duration_sec=round(dur_sec, 2),
            prompt_tokens=p_tok,
            output_tokens=o_tok,
            est_cost_usd=round(cost, 6),
        )


class EdgeTTSProvider:
    """Free edge-tts neural provider with WordBoundary timestamps."""

    async def _synth_async(
        self, text: str, out_mp3: pathlib.Path, voice: str, rate: str, pitch: str
    ) -> list[dict[str, Any]]:
        import edge_tts

        communicate = edge_tts.Communicate(
            text=text, voice=voice, rate=rate, pitch=pitch, boundary="WordBoundary"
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

    def synthesize(
        self,
        text: str,
        out_mp3: pathlib.Path,
        voice: str = "zh-CN-XiaoxiaoNeural",
        rate: str = "+12%",
        pitch: str = "+0Hz",
    ) -> SynthesisResult:
        t0 = time.perf_counter()
        boundaries = asyncio.run(self._synth_async(text, out_mp3, voice, rate, pitch))
        elapsed = time.perf_counter() - t0
        return SynthesisResult(
            audio_path=out_mp3,
            provider="edge",
            model="edge-tts",
            voice=voice,
            elapsed_sec=round(elapsed, 2),
            audio_duration_sec=0.0,
            boundaries=boundaries,
        )
