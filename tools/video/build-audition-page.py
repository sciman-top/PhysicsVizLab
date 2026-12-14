#!/usr/bin/env python3
"""
Generate Edge-TTS baseline + 1 strict-directive Gemini 3.8 Flash TTS sample,
then build an interactive HTML audition player for direct side-by-side listening.
"""

from __future__ import annotations

import json
import pathlib
import subprocess
import sys

from tts_providers import EdgeTTSProvider, GeminiTTSProvider

OUT_DIR = pathlib.Path(r"D:\CODE\PhysicsVizLab\_external\tts-audition\household-wiring-2")
PRONUNCIATION_PATH = pathlib.Path(__file__).resolve().parent / "pronunciation.json"

SAMPLE_SCRIPT = (
    "按下开关，灯就亮了；插上插头，空调吹出凉风。"
    "你有没有想过，墙后面藏着的这套家庭电路，到底是怎么分工协作的？"
    "记住一个高频考点：电器正常工作时，黄绿双色的保护线里是没有电流的！"
    "它就像一位沉默的保镖，只有当金属外壳意外漏电时，它才立刻把电流安全导入大地，"
    "并在0.1秒内触发30毫安漏电保护跳闸，替我们挡下致命一击！"
)


def apply_pronunciation(text: str) -> str:
    rules = json.loads(PRONUNCIATION_PATH.read_text(encoding="utf-8")).get("replacements", [])
    for r in rules:
        text = text.replace(r["from"], r["to"])
    return text


def ffprobe_dur(p: pathlib.Path) -> float:
    out = subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(p)],
        text=True,
    ).strip()
    return round(float(out), 2)


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    spoken = apply_pronunciation(SAMPLE_SCRIPT)
    report_path = OUT_DIR / "audition_report.json"
    report = json.loads(report_path.read_text(encoding="utf-8"))
    records = list(report.get("records", []))

    # 1. Generate free Edge-TTS baseline for direct comparison
    edge_path = OUT_DIR / "00_edge_Xiaoxiao_对照组.mp3"
    if not edge_path.exists():
        edge = EdgeTTSProvider()
        res = edge.synthesize(spoken, edge_path, voice="zh-CN-XiaoxiaoNeural", rate="+12%")
        edge_dur = ffprobe_dur(edge_path)
        records.insert(
            0,
            {
                "file": edge_path.name,
                "model": "edge-tts (免费对照)",
                "voice": "zh-CN-XiaoxiaoNeural (+12%)",
                "elapsedSec": res.elapsed_sec,
                "audioDurationSec": edge_dur,
                "promptTokens": 0,
                "outputTokens": 0,
                "estCostUsd": 0.0,
                "estCostRmb": 0.0,
                "status": "OK",
                "note": "免费神经语音基准对照",
            },
        )
        print(f"[EDGE OK] dur={edge_dur}s gen={res.elapsed_sec}s")

    # 2. Generate 1 strict English-directive Gemini 3.8 Flash sample (prevents reading Chinese prompt aloud)
    strict_path = OUT_DIR / "07_38flash_Aoede_精准英文指令防误读.wav"
    if not strict_path.exists():
        gem = GeminiTTSProvider()
        directive = (
            "Speak in Mandarin Chinese warmly, naturally, and expressively like a favorite middle-school physics "
            "teacher hosting an engaging NotebookLM-style science podcast, with rising curiosity on questions, "
            "lively rhythm, and gentle emphasis on key physics facts"
        )
        res = gem.synthesize(
            text=spoken,
            out_wav=strict_path,
            model="gemini-3.8-flash-tts",
            voice="Aoede",
            style_prompt=directive,
        )
        rmb = round(res.est_cost_usd * 7.25, 4)
        records.append(
            {
                "file": strict_path.name,
                "model": "gemini-3.8-flash-tts",
                "voice": "Aoede (英文精准指令)",
                "elapsedSec": res.elapsed_sec,
                "audioDurationSec": res.audio_duration_sec,
                "promptTokens": res.prompt_tokens,
                "outputTokens": res.output_tokens,
                "estCostUsd": res.est_cost_usd,
                "estCostRmb": rmb,
                "status": "OK",
                "note": "官方推荐：英文简短风格指令+冒号隔离，严防误读指令文本",
            }
        )
        report["totalEstUsd"] = round(report["totalEstUsd"] + res.est_cost_usd, 6)
        report["totalEstRmb"] = round(report["totalEstUsd"] * 7.25, 4)
        print(f"[GEMINI STRICT OK] dur={res.audio_duration_sec}s gen={res.elapsed_sec}s ~¥{rmb:.4f}")

    report["records"] = records
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    # 3. Build standalone HTML audition player
    rows_html = []
    for r in records:
        if r.get("status") != "OK":
            continue
        mime = "audio/mpeg" if r["file"].endswith(".mp3") else "audio/wav"
        note = r.get("note", "")
        rows_html.append(
            f"""
            <div class="card">
              <div class="card-head">
                <div class="title">{r['file']}</div>
                <div class="meta">
                  <span class="tag">{r['model']}</span>
                  <span class="tag accent">{r['voice']}</span>
                  <span>时长 <b>{r['audioDurationSec']}s</b></span>
                  <span>生成耗时 <b>{r['elapsedSec']}s</b></span>
                  <span>估算成本 <b>¥{r['estCostRmb']:.4f}</b></span>
                </div>
              </div>
              {f'<div class="note">{note}</div>' if note else ''}
              <audio controls preload="metadata" src="{r['file']}" type="{mime}"></audio>
            </div>
            """
        )

    html = f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<title>PhysicsVizLab Gemini 3.8 TTS 语音盲听对比台</title>
<style>
  body {{ font-family: "Microsoft YaHei UI", sans-serif; background: #0b1120; color: #f8fafc; max-width: 980px; margin: 32px auto; padding: 0 20px; }}
  h1 {{ font-size: 24px; margin-bottom: 8px; }}
  .sub {{ color: #94a3b8; font-size: 14px; margin-bottom: 20px; line-height: 1.6; }}
  .script-box {{ background: #1e293b; border-left: 4px solid #38bdf8; padding: 14px 18px; border-radius: 8px; margin-bottom: 24px; font-size: 15px; line-height: 1.7; color: #e2e8f0; }}
  .card {{ background: #131c31; border: 1px solid #26344f; border-radius: 12px; padding: 16px 20px; margin-bottom: 14px; }}
  .card-head {{ display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px; }}
  .title {{ font-size: 16px; font-weight: 700; color: #ffffff; }}
  .meta {{ display: flex; flex-wrap: wrap; gap: 10px; font-size: 13px; color: #cbd5e1; align-items: center; }}
  .tag {{ background: #1e293b; border: 1px solid #334155; padding: 2px 8px; border-radius: 999px; font-size: 12px; }}
  .tag.accent {{ border-color: #38bdf8; color: #7dd3fc; }}
  .note {{ font-size: 12px; color: #fde047; margin-bottom: 8px; }}
  audio {{ width: 100%; height: 40px; }}
</style>
</head>
<body>
  <h1>PhysicsVizLab · Gemini 3.8 TTS 语音试听对比台</h1>
  <div class="sub">
    本轮总实测费用：<b>${report['totalEstUsd']:.5f}（约 ¥{report['totalEstRmb']:.4f} 人民币）</b>，远低于 ¥5 预算上限。<br/>
    建议重点对比 <b>07（英文精准指令防误读）</b>、<b>03（Leda）</b>、<b>05（3.8 Flash-Lite Aoede）</b> 与 <b>00（免费 Edge 晓晓对照）</b>。
  </div>
  <div class="script-box"><b>统一测试讲解稿（134 字）：</b><br/>{SAMPLE_SCRIPT}</div>
  {''.join(rows_html)}
</body>
</html>"""

    html_path = OUT_DIR / "试听对比台.html"
    html_path.write_text(html, encoding="utf-8")
    print(f"[HTML READY] {html_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
