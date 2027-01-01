#!/usr/bin/env python3
"""Subset the two film typefaces to exactly the glyphs this repository prints.

Why a script and not `import '@fontsource-variable/noto-sans-sc'`:

  * the Noto Sans SC package is ~75 MB across 116 unicode-range chunks. Vite
    emits every URL referenced by imported CSS, so importing the package ships
    the whole family and still lets the browser decide *at paint time* which
    chunks to fetch — a first frame can therefore render with a partial face;
  * the delivered lessons have a closed corpus. Nothing in `src/` or
    `scenes/` changes at runtime, so the set of glyphs a frame can contain is
    knowable at build time.

The subset is derived from the actual text of the repository, so a new Chinese
sentence in a scene automatically enters the corpus on the next run. The build
gate `pnpm fonts:check` fails if the checked-in subsets are stale, which is what
makes "no missing glyph in the film" a testable property instead of a hope.

Licences: Inter and Noto Sans SC are both OFL-1.1. Subsetting is a modification
of the font software; both families are distributed without a Reserved Font Name
that this tool would need to honour, and the OFL text is retained in
`THIRD_PARTY_NOTICES.md`. See docs/07.

Usage (uv-locked env, provisioned by `uv sync --project tools/fonts`):
    pnpm fonts:build                # regenerate
    pnpm fonts:check                # fail if stale

Dependencies: pinned in `tools/fonts/pyproject.toml` — `fontTools` with woff2
support (`brotli`).
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "src" / "design" / "fonts"
MANIFEST = OUT_DIR / "subset-manifest.json"

# Latin/symbol text comes from Inter (one variable file, already minimal).
# Latin plus the Greek the physics captions need (θ / ω / τ / π / Δ / Σ / Ω):
# `ctx.font` names one family, so the Greek must live in the *same* file or the
# browser falls through to whatever the host has.
INTER_SOURCES = (
    ROOT / "node_modules" / "@fontsource-variable" / "inter" / "files" / "inter-latin-wght-normal.woff2",
    ROOT / "node_modules" / "@fontsource-variable" / "inter" / "files" / "inter-greek-wght-normal.woff2",
)

# CJK + everything non-ASCII comes from Noto Sans SC. We subset the per-weight
# "chinese-simplified" files, which already carry Hanzi plus the Latin/Greek/
# symbol coverage a mixed teaching caption needs.
#
# Both source packages are devDependencies only: nothing from them is imported by
# application code, they exist so this script can rebuild the committed subsets.
NOTO_DIR = ROOT / "node_modules" / "@fontsource" / "noto-sans-sc" / "files"

# The `chinese-simplified` file carries Hanzi but *not* the arrows, ∝, ∫, ≈, ≤ and
# ≥ that the captions and the Q–t label print. Noto splits those into unicode-range
# chunks (`noto-sans-sc-90-*` holds ⇒ ∝ ∫ ≈). Each weight therefore gets two
# sources: the Hanzi chunk plus the symbol chunk.
NOTO_SYMBOL_CHUNKS = ("noto-sans-sc-90", "noto-sans-sc-100", "noto-sans-sc-105", "noto-sans-sc-109")
NOTO_WEIGHTS = (400, 600, 700, 800)

# Fonts are shipped as one file per weight for the CJK face because the Canvas
# text API cannot vary a weight axis; the family still renders as one typeface.
#
# The corpus is *exactly what a renderer can print*: source modules (they hold
# every caption literal), scene manifests, and the storyboard text. Docs and
# READMEs are deliberately excluded — they are never painted into a frame, and
# including them pulled Cyrillic and Hebrew glyphs from prose into a Han font and
# made coverage impossible to satisfy.
#
# Files whose text is painted by a canvas — that is what needs a bundled glyph.
#
# Discovered via globs so every new lesson under `src/render/` or `src/domain/`
# (e.g. `ConvexLensCanvas.tsx`, `optics/optics2d.ts`) automatically enters the
# corpus without maintaining a fragile hand-edited file list.
#
# The rest of `src/` is DOM, and the browser's own fallback chain renders it
# (`App.tsx` draws `∿` as the brand mark, which no canvas ever paints). Bundling
# a glyph for DOM-only text would make the subset chase the browser's job.
CANVAS_TEXT_GLOBS = (
    "src/render/**/*.ts",
    "src/render/**/*.tsx",
    "src/domain/**/*.ts",
    "src/scenes/**/*Canvas*.tsx",
    "src/scenes/**/*Quad2D*.tsx",
    "src/design/tokens.ts",
)

# Everything else that carries captions the canvas receives as data.
#
# Pure Markdown review notes (`storyboard/*.md`) are excluded (ADR-043): they
# are prose for human reviewers and are never painted into a Stage frame;
# including them inflated the four Noto Sans SC WOFF2 subsets by >120 KiB and
# caused false `fonts:check` failures whenever review prose changed.
CANVAS_DATA_GLOBS = (
    "scenes/**/*.json",
)

CORPUS_EXCLUDE_DIRS = ("src/design/fonts",)
TEST_FILE_SUFFIXES = (".test.ts", ".test.tsx", ".spec.ts", ".spec.tsx")

# Characters the renderers compose at runtime or through template literals, so no
# single source literal contains them: unit symbols, arrows and the superscript
# two used by "Q = I²Rt".
#
# Excluded on purpose: `∿` (the brand mark) is rendered by the browser in the DOM,
# not by a canvas, so the DOM font stack handles it; `ₖ` appears only inside a
# doc comment and is never painted.
EXTRA_CHARS = "Ω²·×÷≈≤≥∝⇒←→°θωτπΔΣμ—–…「」『』、。，：；！？（）【】±↑↓"

# Characters that must never be silently dropped: if the subsetter cannot find
# one of these the film would render a tofu box.
REQUIRED_PROBES = "滑动变阻器焦耳热直流电动机有效段触点安培力磁场电流电阻热量牛顿欧姆伏特"


def strip_comments(text: str) -> str:
    """Drop block and line comments before harvesting glyphs.

    A doc comment is not painted. `joule.ts` explains the closed form as
    `Q = Σ Iₖ² Rₖ Δtₖ`; harvesting that demanded a subscript `ₖ` from a font that
    does not carry it, and the only way to satisfy it would have been to ship a
    glyph no frame uses.
    """
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    text = re.sub(r"(?m)^\s*//.*$", "", text)
    return text


def iter_canvas_text_files() -> list[Path]:
    seen: dict[str, Path] = {}
    for pattern in CANVAS_TEXT_GLOBS:
        for path in sorted(ROOT.glob(pattern)):
            if not path.is_file():
                continue
            rel = path.relative_to(ROOT).as_posix()
            if any(rel.startswith(f"{excluded}/") for excluded in CORPUS_EXCLUDE_DIRS):
                continue
            if rel.endswith(TEST_FILE_SUFFIXES):
                continue
            seen[rel] = path
    if not seen:
        raise SystemExit("no canvas source files matched CANVAS_TEXT_GLOBS")
    return [seen[key] for key in sorted(seen)]


def read_corpus() -> str:
    chunks: list[str] = []

    for path in iter_canvas_text_files():
        chunks.append(strip_comments(path.read_text(encoding="utf-8")))

    for pattern in CANVAS_DATA_GLOBS:
        for path in sorted(ROOT.glob(pattern)):
            if path.is_file():
                chunks.append(path.read_text(encoding="utf-8"))

    chunks.append(EXTRA_CHARS)
    chunks.append(REQUIRED_PROBES)
    return "\n".join(chunks)


def rendered_codepoints(corpus: str) -> set[int]:
    """Codepoints the film can actually paint.

    ASCII is always included so a Latin word that starts a Chinese caption still
    has a glyph even if the Inter face failed. Non-ASCII is filtered to the blocks
    a Chinese physics caption plus its symbols can use — CJK, CJK punctuation,
    fullwidth forms, Greek (θ/ω/τ), superscripts and arrows. Anything outside
    those blocks (Cyrillic, Hebrew, private use) comes from prose, not from a
    frame, and demanding it would only bloat the subset.
    """
    points = set(range(0x20, 0x7F))
    allowed_ranges = (
        (0x00B0, 0x00FF),   # Latin-1 symbols: ° ± × ÷
        (0x0370, 0x03FF),   # Greek: θ ω τ π Δ μ
        (0x2000, 0x206F),   # General punctuation: — – … “ ”
        (0x2070, 0x209F),   # Super/subscripts: ²
        (0x2190, 0x21FF),   # Arrows
        (0x2200, 0x22FF),   # Math operators: ≈ ≤ ≥ ∝
        (0x3000, 0x303F),   # CJK punctuation: 、。「」
        (0x4E00, 0x9FFF),   # CJK unified ideographs
        (0xFF00, 0xFFEF),   # Fullwidth forms
    )
    for character in corpus:
        code = ord(character)
        if character == "\n":
            continue
        if any(start <= code <= end for start, end in allowed_ranges):
            points.add(code)
    return points




def subset_bytes_many(sources: tuple[Path, ...], codepoints: set[int]) -> bytes:
    """Merge several same-family variable fonts and subset the union.

    Inter distributes its glyphs across per-script variable files (latin, greek).
    A single `ctx.font` family cannot name two files unless they are declared as
    separate `@font-face` rules over disjoint unicode ranges — which works, but
    makes the weight axis and the fallback order two things to keep in sync.
    Merging at build time is simpler and keeps one file per family.
    """
    from fontTools.merge import Merger
    from fontTools.ttLib import TTFont

    if len(sources) == 1:
        return subset_bytes(sources[0], codepoints)
    merged = Merger().merge([str(source) for source in sources])
    buffer = io.BytesIO()
    merged.save(buffer)
    return subset_bytes_from_font(buffer.getvalue(), codepoints)


def subset_bytes_from_font(font_data: bytes, codepoints: set[int]) -> bytes:
    from fontTools import subset
    from fontTools.ttLib import TTFont

    font = TTFont(io.BytesIO(font_data))
    options = subset.Options()
    options.flavor = "woff2"
    options.desubroutinize = True
    options.drop_tables += ["DSIG"]
    options.layout_features = ["*"]
    options.name_IDs = ["*"]
    options.notdef_outline = True
    options.recalc_bounds = True
    sub = subset.Subsetter(options=options)
    sub.populate(unicodes=sorted(codepoints))
    sub.subset(font)
    buffer = io.BytesIO()
    font.save(buffer, reorderTables=True)
    return buffer.getvalue()


def subset_bytes(source: Path, codepoints: set[int]) -> bytes:
    return subset_bytes_from_font(source.read_bytes(), codepoints)


def coverage_of(data: bytes) -> set[int]:
    """Codepoints a font file can actually render."""
    from fontTools.ttLib import TTFont

    return set(TTFont(io.BytesIO(data)).getBestCmap())


def FONT_OUTPUTS():
    """Every shipped font file in the stack."""
    return sorted(path for path in OUT_DIR.glob("*.woff2"))


def stack_coverage() -> set[int]:
    """Codepoints renderable by the shipped font *stack*, not one family.

    A canvas `ctx.font` names a stack. When Inter lacks a glyph the browser falls
    through to Noto Sans SC, and vice versa — that is why the assertions must be
    made against the union. Demanding every symbol from each family separately
    asked the Chinese face to carry Greek and math operators, which is not what
    the stack promises and not what any frame relies on.
    """
    covered: set[int] = set()
    for path in sorted(FONT_OUTPUTS()):
        covered |= coverage_of(path.read_bytes())
    return covered


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="verify without writing")
    args = parser.parse_args()

    corpus = read_corpus()
    points = rendered_codepoints(corpus)

    expected_files = {
        "inter-latin-var.woff2",
        "inter-greek-var.woff2",
        *(f"noto-sans-sc-{weight}.woff2" for weight in NOTO_WEIGHTS),
    }

    if args.check:
        shipped = FONT_OUTPUTS()
        shipped_names = {path.name for path in shipped}
        stale: list[str] = []
        missing_files = sorted(expected_files - shipped_names)
        if missing_files:
            stale.append(f"missing font file(s): {', '.join(missing_files)}")
        empty_files = sorted(path.name for path in shipped if path.stat().st_size == 0)
        if empty_files:
            stale.append(f"empty font file(s): {', '.join(empty_files)}")
        if not MANIFEST.exists():
            stale.append("missing subset-manifest.json")
        else:
            try:
                manifest_data = json.loads(MANIFEST.read_text(encoding="utf-8"))
                manifest_files = set((manifest_data.get("files") or {}).keys())
                missing_in_manifest = sorted(expected_files - manifest_files)
                if missing_in_manifest:
                    stale.append(f"manifest omits: {', '.join(missing_in_manifest)}")
            except (OSError, json.JSONDecodeError) as exc:
                stale.append(f"invalid subset-manifest.json ({exc})")
        if not missing_files and not empty_files:
            covered = stack_coverage()
            missing = points - covered
            if missing:
                rendered = "".join(chr(code) for code in sorted(missing)[:20])
                stale.append(f"shipped stack lacks {rendered}")
        if stale:
            print("font subsets are stale: " + "; ".join(stale), file=sys.stderr)
            print("run `corepack pnpm fonts:build` and commit the result", file=sys.stderr)
            return 1
        print(f"font subsets are current ({len(shipped)} files, {len(points)} codepoints)")
        return 0

    for source in INTER_SOURCES:
        if not source.exists():
            raise SystemExit(f"missing source font: {source}\nrun `corepack pnpm install` first")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    outputs: dict[str, bytes] = {}

    # Inter ships per-script variable files. Merging them makes fontTools choke on
    # the variable `VarStore`, and merging is unnecessary anyway: two `@font-face`
    # rules over disjoint unicode ranges give one family name with correct
    # fallback, which is exactly how fontsource itself splits them.
    outputs["inter-latin-var.woff2"] = subset_bytes(INTER_SOURCES[0], points)
    outputs["inter-greek-var.woff2"] = subset_bytes(INTER_SOURCES[1], points)

    for weight in NOTO_WEIGHTS:
        sources = [NOTO_DIR / f"noto-sans-sc-chinese-simplified-{weight}-normal.woff2"]
        sources += [NOTO_DIR / f"{chunk}-{weight}-normal.woff2" for chunk in NOTO_SYMBOL_CHUNKS]
        for source in sources:
            if not source.exists():
                raise SystemExit(f"missing source font: {source}")
        outputs[f"noto-sans-sc-{weight}.woff2"] = subset_bytes_many(tuple(sources), points)

    manifest = {
        "note": "Generated by tools/fonts/build-subset.py; do not edit by hand.",
        "corpusCharacters": len(corpus),
        "codepoints": len(points),
        "files": {
            name: {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
            for name, data in sorted(outputs.items())
        },
        # The gate compares *coverage*, not bytes.
        #
        # fontTools' woff2 output is not byte-stable across runs (it embeds a
        # build counter and reorders tables), so a hash comparison made
        # `fonts:check` fail on a freshly built tree — a gate that always fires is
        # a gate nobody reads. What must actually hold is: every codepoint the
        # film can print is present, and nothing else needs rebuilding.
        "coverageSha256": {
            name: hashlib.sha256(
                ",".join(str(code) for code in sorted(coverage_of(data))).encode("ascii")
            ).hexdigest()
            for name, data in sorted(outputs.items())
        },
    }
    manifest_bytes = (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode("utf-8")

    for name, data in outputs.items():
        target = OUT_DIR / name
        target.write_bytes(data)
        print(f"wrote {target.relative_to(ROOT)} ({len(data) / 1024:.1f} KiB)")

    covered: set[int] = set()
    for data in outputs.values():
        covered |= coverage_of(data)
    missing = points - covered
    if missing:
        rendered = "".join(chr(code) for code in sorted(missing)[:40])
        raise SystemExit(f"font stack cannot render {len(missing)} required glyph(s): {rendered}")

    MANIFEST.write_bytes(manifest_bytes)
    print(f"wrote {MANIFEST.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
