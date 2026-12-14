#!/usr/bin/env python3
"""
Gemini TTS connectivity probe & structured voice audition tool for PhysicsVizLab.
- Zero auto-retries (fail-closed per live API discipline)
- Strict budget guard (hard cap in USD, default $0.50 << RMB 5)
- Applies shared pronunciation.json dictionary
- Never prints or logs API keys
"""

from __future__ import annotations

import argparse
import json
import pathlib
import sys

from tts_providers import GeminiTTSProvider

PRONUNCIATION_PATH = pathlib.Path(__file__).resolve().parent / "pronunciation.json"

SAMPLE_SCRIPT = (
    "按下开关，灯就亮了；插上插头，空调吹出凉风。"
    "你有没有想过，墙后面藏着的这套家庭电路，到底是怎么分工协作的？"
    "记住一个高频考点：电器正常工作时，黄绿双色的保护线里是没有电流的！"
    "它就像一位沉默的保镖，只有当金属外壳意外漏电时，它才立刻把电流安全导入大地，"
    "并在0.1秒内触发30毫安漏电保护跳闸，替我们挡下致命一击！"
)

STYLE_NOTEBOOK_WARM = (
    "你是一位深受初中生喜爱的物理科普女老师，像 NotebookLM 播客一样自然、生动、亲切、有故事感。"
    "请用日常聊天讲故事的口吻朗读下面这段讲解，彻底避免新闻播音腔和机械背书感；"
    "在设问句处语调自然上扬并稍作停顿，在核心物理规律处放慢一点、柔和加重语气，整体节奏明快、有抑扬顿挫："
)

STYLE_LIVELY_STORY = (
    "你是一位活力满满、充满好奇心的科学频道女主播。请用轻快、有趣、富有画面感和情绪起伏的语调讲述下面这段物理科普，"
    "遇到“没有电流”“沉默的保镖”等关键转折时带一点惊喜和强调，停顿自然像真人面对面聊天："
)

STYLE_CALM_DOC = (
    "你是一位温和沉稳、专业可信的科学纪录片女旁白。请用清晰舒缓、富有质感与节奏层次的声音讲解下面这段内容，"
    "在重点数据（0.1秒、30毫安）前略作气口停顿，娓娓道来、不急不躁："
)


def apply_pronunciation(text: str) -> str:
    if not PRONUNCIATION_PATH.exists():
        return text
    rules = json.loads(PRONUNCIATION_PATH.read_text(encoding="utf-8")).get("replacements", [])
    out = text
    for r in rules:
        out = out.replace(r["from"], r["to"])
    return out


def cmd_probe() -> int:
    provider = GeminiTTSProvider()
    models = provider.list_tts_models()
    print(f"[PROBE OK] Found {len(models)} TTS model(s) on this API key:")
    for m in models:
        print(f"  - {m['name']} | {m['displayName']}")
    return 0


def cmd_audition(out_dir: pathlib.Path, models_filter: list[str] | None, max_usd: float) -> int:
    provider = GeminiTTSProvider()
    spoken = apply_pronunciation(SAMPLE_SCRIPT)
    out_dir.mkdir(parents=True, exist_ok=True)

    # Curated 6-sample audition matrix: prioritize 3.8-flash-tts & 3.8-flash-lite-tts across 4 top female voices & 3 styles
    jobs = [
        ("01_38flash_Aoede_自然科普女师", "gemini-3.8-flash-tts", "Aoede", STYLE_NOTEBOOK_WARM),
        ("02_38flash_Zephyr_明快活泼主播", "gemini-3.8-flash-tts", "Zephyr", STYLE_LIVELY_STORY),
        ("03_38flash_Leda_年轻亲切女师", "gemini-3.8-flash-tts", "Leda", STYLE_NOTEBOOK_WARM),
        ("04_38flash_Kore_沉稳纪录片女声", "gemini-3.8-flash-tts", "Kore", STYLE_CALM_DOC),
        ("05_38lite_Aoede_自然科普女师", "gemini-3.8-flash-lite-tts", "Aoede", STYLE_NOTEBOOK_WARM),
        ("06_38lite_Zephyr_明快活泼主播", "gemini-3.8-flash-lite-tts", "Zephyr", STYLE_LIVELY_STORY),
    ]
    if models_filter:
        jobs = [j for j in jobs if j[1] in models_filter]

    total_usd = 0.0
    records: list[dict] = []

    for slug, model, voice, style in jobs:
        if total_usd >= max_usd:
            print(f"[BUDGET STOP] Reached cap ${max_usd:.3f}, stopping.")
            break
        wav_path = out_dir / f"{slug}.wav"
        print(f"[GEN] {slug} ({model} / {voice})...", flush=True)
        try:
            res = provider.synthesize(
                text=spoken,
                out_wav=wav_path,
                model=model,
                voice=voice,
                style_prompt=style,
            )
            total_usd += res.est_cost_usd
            rec = {
                "file": wav_path.name,
                "model": model,
                "voice": voice,
                "elapsedSec": res.elapsed_sec,
                "audioDurationSec": res.audio_duration_sec,
                "promptTokens": res.prompt_tokens,
                "outputTokens": res.output_tokens,
                "estCostUsd": res.est_cost_usd,
                "estCostRmb": round(res.est_cost_usd * 7.25, 4),
                "status": "OK",
            }
            records.append(rec)
            print(
                f"  -> OK | dur={res.audio_duration_sec}s | gen={res.elapsed_sec}s "
                f"| tok={res.prompt_tokens}/{res.output_tokens} | ~¥{rec['estCostRmb']:.4f}",
                flush=True,
            )
        except Exception as exc:
            err_msg = f"{type(exc).__name__}: {str(exc)[:220]}"
            records.append({"file": wav_path.name, "model": model, "voice": voice, "status": "ERROR", "error": err_msg})
            print(f"  -> FAIL (fail-closed, no retry): {err_msg}", flush=True)

    summary = {
        "sampleText": SAMPLE_SCRIPT,
        "totalEstUsd": round(total_usd, 6),
        "totalEstRmb": round(total_usd * 7.25, 4),
        "records": records,
    }
    (out_dir / "audition_report.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n[DONE] Total estimated cost: ${total_usd:.5f} (~¥{total_usd * 7.25:.4f} RMB) | Dir: {out_dir}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Probe Gemini TTS models and generate voice audition samples.")
    parser.add_argument("--probe", action="store_true", help="List available TTS models only")
    parser.add_argument("--out-dir", default="_external/tts-audition/household-wiring-2", help="Output folder for WAV samples")
    parser.add_argument("--models", help="Comma-separated model IDs to test (overrides default list)")
    parser.add_argument("--max-usd", type=float, default=0.50, help="Hard USD budget cap (default $0.50)")
    args = parser.parse_args()

    if args.probe:
        return cmd_probe()
    m_filter = [x.strip() for x in args.models.split(",") if x.strip()] if args.models else None
    return cmd_audition(pathlib.Path(args.out_dir).resolve(), m_filter, args.max_usd)


if __name__ == "__main__":
    sys.exit(main())
