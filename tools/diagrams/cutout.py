#!/usr/bin/env python3
"""Precise foreground RGBA cutout CLI using rembg + BiRefNet/ISNet (Windows Unicode-safe).

Usage (run inside the locked tools/diagrams environment):
  uv run --project tools/diagrams python tools/diagrams/cutout.py --src input.png --dst fg_object.png [--crop x0 y0 x1 y1] [--model birefnet-general-lite] [--alpha-matting]
"""

import argparse
import os
import sys
from pathlib import Path
from PIL import Image


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract transparent RGBA foreground cutout via rembg/BiRefNet.")
    parser.add_argument("--src", required=True, help="Source image path (Unicode-safe).")
    parser.add_argument("--dst", required=True, help="Output RGBA PNG path.")
    parser.add_argument(
        "--crop",
        nargs=4,
        type=int,
        metavar=("X0", "Y0", "X1", "Y1"),
        help="Optional crop box before segmentation so only the target fixture/appliance is isolated.",
    )
    parser.add_argument(
        "--model",
        default="birefnet-general-lite",
        help="rembg model name (default: birefnet-general-lite; alternatives: birefnet-general, isnet-general-use, u2net).",
    )
    parser.add_argument(
        "--alpha-matting",
        action="store_true",
        help="Enable PyMatting edge refinement for soft halos or thin wires.",
    )
    args = parser.parse_args()

    try:
        from rembg import new_session, remove
    except ImportError as exc:
        print(
            f"[cutout] ERROR: rembg is not importable in this interpreter ({exc}).",
            "Use the locked environment:",
            "  uv run --project tools/diagrams python tools/diagrams/cutout.py ...",
            file=sys.stderr,
        )
        return 1

    src_path = Path(args.src)
    dst_path = Path(args.dst)
    if not src_path.exists():
        print(f"[cutout] ERROR: source not found: {src_path}", file=sys.stderr)
        return 1

    img = Image.open(src_path).convert("RGBA")
    if args.crop:
        x0, y0, x1, y1 = args.crop
        img = img.crop((x0, y0, x1, y1))

    session = new_session(args.model)
    out = remove(img, session=session, alpha_matting=args.alpha_matting)

    dst_path.parent.mkdir(parents=True, exist_ok=True)
    out.save(dst_path, format="PNG")
    print(f"[cutout] Saved RGBA cutout ({out.size[0]}x{out.size[1]}, model={args.model}) -> {dst_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
