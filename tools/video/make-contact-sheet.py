#!/usr/bin/env python3
"""Combine per-shot keyframes into a 3-column visual QA contact sheet."""

from __future__ import annotations

import argparse
import math
import pathlib
import sys
from PIL import Image


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate keyframe QA contact sheet.")
    parser.add_argument("--keyframes-dir", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--cols", type=int, default=3)
    parser.add_argument("--tile-w", type=int, default=640)
    parser.add_argument("--tile-h", type=int, default=360)
    args = parser.parse_args()

    kf_dir = pathlib.Path(args.keyframes_dir).resolve()
    imgs = sorted(kf_dir.glob("*.png"))
    if not imgs:
        print(f"[ERR] No PNG keyframes found in {kf_dir}", file=sys.stderr)
        return 1

    cols = max(1, args.cols)
    rows = math.ceil(len(imgs) / cols)
    grid = Image.new("RGB", (cols * args.tile_w, rows * args.tile_h), (11, 17, 32))
    for i, p in enumerate(imgs):
        im = Image.open(p).convert("RGB").resize((args.tile_w, args.tile_h), Image.Resampling.LANCZOS)
        grid.paste(im, ((i % cols) * args.tile_w, (i // cols) * args.tile_h))

    out_path = pathlib.Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    grid.save(out_path)
    print(f"[OK] Contact sheet ({len(imgs)} shots, {cols}x{rows}) -> {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
