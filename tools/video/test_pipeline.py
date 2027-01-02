#!/usr/bin/env python3
"""Lightweight unit tests for tools/video/tts-and-timing.py core validation, cues, and ASS output."""

from __future__ import annotations

import importlib.util
import pathlib
import tempfile
import unittest

SCRIPT_PATH = pathlib.Path(__file__).resolve().parent / "tts-and-timing.py"
SPEC = importlib.util.spec_from_file_location("tts_and_timing", SCRIPT_PATH)
assert SPEC is not None and SPEC.loader is not None
MOD = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MOD)


class VideoTimelineUnitTests(unittest.TestCase):
    def test_highlight_markup_stripped_from_tts_and_cue_matching(self) -> None:
        raw = "就在==二倍焦距附近==成像，敲黑板：不是==二倍焦距==！"
        self.assertEqual(MOD.strip_highlight_markup(raw), "就在二倍焦距附近成像，敲黑板：不是二倍焦距！")
        self.assertEqual(MOD.strip_punct(raw), "就在二倍焦距附近成像敲黑板不是二倍焦距")

        subtitles = [{"text": raw, "startSec": 0.0, "endSec": 10.0}]
        r1 = MOD.resolve_cue_ratio("s1", "二倍焦距", "start", 0.0, subtitles, 10.0, cue_occurrence=1)
        r2 = MOD.resolve_cue_ratio("s1", "二倍焦距", "start", 0.0, subtitles, 10.0, cue_occurrence=2)
        self.assertGreater(r2, r1)
        # Crossing == boundary still matches
        r_cross = MOD.resolve_cue_ratio("s1", "就在二倍焦距附近", "start", 0.0, subtitles, 10.0)
        self.assertAlmostEqual(r_cross, 0.0, places=3)

    def test_validate_storyboard_catches_typos_invalid_easing_and_ambiguous_cues(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            dummy_html = root / "demo.html"
            dummy_html.write_text("<html></html>", encoding="utf-8")

            bad_sb = {
                "slug": "demo",
                "title": "Demo",
                "lessonHtml": "demo.html",
                "sceneId": "rheostat",
                "shots": [
                    {
                        "id": "s1",
                        "chapter": "c1",
                        "narration": "先看二倍焦距，再看二倍焦距。",
                        "lessonState": {
                            "onceEvent": [],
                            "tracks": {
                                "u": [
                                    {"atCue": "二倍焦距", "value": 20, "easing": "bogus"},
                                    {"atCue": "二倍焦距", "cueOccurrence": 3, "value": 10},
                                ]
                            },
                        },
                    }
                ],
            }
            errors, warnings, _ = MOD.validate_storyboard(bad_sb, root)
            joined_err = "\n".join(errors)
            joined_warn = "\n".join(warnings)
            self.assertIn("typo key 'onceEvent'", joined_err)
            self.assertIn("invalid easing 'bogus'", joined_err)
            self.assertIn("cueOccurrence=3 exceeds match count (2)", joined_err)
            self.assertIn("matches 2 places", joined_warn)

    def test_split_display_clauses_balances_highlight_across_punctuation(self) -> None:
        narration = "记住最核心的实像口诀：==物近、像远、像变大，物远、像近、像变小==，千万别记反！"
        clauses = MOD.split_display_clauses(narration)
        self.assertGreaterEqual(len(clauses), 2)
        for clause in clauses:
            self.assertEqual(clause.count("==") % 2, 0, f"Unbalanced highlight in clause: {clause!r}")
            ass_line = MOD.format_ass_text(clause)
            self.assertNotIn("==", ass_line)

    def test_write_ass_subtitles_converts_highlight_markup(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            ass_path = pathlib.Path(td) / "demo.ass"
            MOD.write_ass_subtitles(
                ass_path,
                "Demo",
                1920,
                1080,
                [(1.25, 3.5, "重点是==正立放大虚像==！")],
            )
            content = ass_path.read_text(encoding="utf-8-sig")
            self.assertIn("Dialogue: 0,0:00:01.25,0:00:03.50,Default,,0,0,0,,重点是{\\c&H0047E0FD&\\b1}正立放大虚像{\\r}！", content)

    def test_resolve_cue_ratio_prefers_acoustic_boundaries_and_resolves_overlays(self) -> None:
        subtitles = [{"text": "先慢慢推，然后暂停一下看结果。", "startSec": 0.0, "endSec": 10.0}]
        # Non-uniform speech: "先慢慢推" takes 0..1s, long pause, "然后暂停一下" starts at 6.0s
        boundaries = [
            {"offsetSec": 0.0, "durationSec": 1.0, "text": "先慢慢推"},
            {"offsetSec": 5.5, "durationSec": 0.5, "text": "然后"},
            {"offsetSec": 6.0, "durationSec": 1.0, "text": "暂停一下"},
            {"offsetSec": 7.0, "durationSec": 1.0, "text": "看结果"},
        ]
        r_boundary = MOD.resolve_cue_ratio(
            "s1", "暂停一下", "start", 0.0, subtitles, 10.0, boundaries=boundaries, pad_start=0.2
        )
        # 0.2 + 6.0 = 6.2s / 10.0s = 0.62 (instead of uniform ~0.46)
        self.assertAlmostEqual(r_boundary, 0.62, places=3)

        overlays = [
            {"shape": "circle", "center": [0.5, 0.5], "startCue": "暂停一下", "endCue": "看结果"}
        ]
        resolved = MOD.resolve_director_overlays_cues("s1", overlays, subtitles, 10.0, boundaries, 0.2)
        self.assertAlmostEqual(resolved[0]["startRatio"], 0.612, places=3)
        self.assertAlmostEqual(resolved[0]["endRatio"], 0.832, places=3)

    def test_detect_tts_audio_anomalies_catches_prompt_leak_and_leading_hallucination(self) -> None:
        style = "Warm, lively, conversational Mandarin middle-school physics teacher tone."
        ref = "看这两条特殊光线从烛尖出发经凸透镜折射后精准碰头汇出对应的像点"
        # Clean audio passes
        self.assertEqual(
            MOD.detect_tts_audio_anomalies(ref, ref, 0.12, 0, 7.2, style),
            [],
        )
        # English prompt leak caught
        leak_issues = MOD.detect_tts_audio_anomalies(
            "Warm lively conversational Mandarin middle school physics teacher tone " + ref,
            ref,
            8.4,
            20,
            16.0,
            style,
        )
        self.assertTrue(any("prompt_leak" in s for s in leak_issues))
        self.assertTrue(any("leading_offset" in s for s in leak_issues))
        # Chinese leading hallucination caught
        hall_issues = MOD.detect_tts_audio_anomalies(
            "我们来看最基本的眼底参数" + ref,
            ref,
            2.1,
            11,
            10.0,
            style,
        )
        self.assertTrue(any("leading_offset" in s for s in hall_issues))
        # Trailing hallucination caught
        tail_issues = MOD.detect_tts_audio_anomalies(ref, ref, 0.1, 0, 10.0, style, tail_gap_sec=3.1)
        self.assertTrue(any("trailing_hallucination" in s for s in tail_issues))

    def test_split_clauses_preserves_highlights_and_splits_em_dash(self) -> None:
        nar = "看起来就像是从边缘点自己发出来的——这就是==等效发光点==！拉出==正立、放大的虚像==；"
        clauses = MOD.split_display_clauses(nar)
        self.assertTrue(any("等效发光点" in c and "看起来" not in c for c in clauses))
        self.assertTrue(any("==正立、放大的虚像==" in c for c in clauses))

    def test_map_clauses_never_produces_negative_duration(self) -> None:
        clauses = ["第一句字幕", "第二句核心结论", "第三句收尾"]
        # Deliberately inverted boundary timestamps
        boundaries = [
            {"offsetSec": 0.0, "durationSec": 2.0, "text": "第一句字幕"},
            {"offsetSec": 2.1, "durationSec": 0.1, "text": "第二句核心结论"},
            {"offsetSec": 1.9, "durationSec": 2.0, "text": "第三句收尾"},
        ]
        timed = MOD.map_clauses_to_timings(clauses, boundaries, 4.5, 0.14)
        for i, sub in enumerate(timed):
            self.assertGreater(sub["endSec"], sub["startSec"])
            if i > 0:
                self.assertGreaterEqual(sub["startSec"], timed[i - 1]["endSec"])


if __name__ == "__main__":
    unittest.main()
