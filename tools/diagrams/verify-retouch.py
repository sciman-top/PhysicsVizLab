#!/usr/bin/env python3
"""Closed-loop pixel verification for diagram retouching.

Checks three common retouch failure modes against a JSON spec:
1. Text alignment (`text_regions`): compares ink bounding boxes of `orig` vs `final`
   relative to `base_clean`, flagging centroid drift `(dCx, dCy)` beyond tolerance.
2. Protected structure integrity (`protected_zones`): verifies kept structures
   (adjacent digits, bezel grooves, wires, hardware buttons) were not damaged
   between `orig` and `base_clean` (`max_pixel_diff <= max_diff`).
3. Residual-ink check (`clean_zones`): flags high-frequency leftover ink halos in
   `base_clean` inside erased flat panels (`max |sub - GaussianBlur(sub)|`).

Usage:
  uv run --project tools/diagrams python tools/diagrams/verify-retouch.py \
    --orig <orig.png> --base <base_clean.png> --final <final.png> --spec <spec.json>
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image


def load_rgb(path: Path) -> np.ndarray:
    return np.array(Image.open(path).convert("RGB"))


def measure_ink_bbox(
    gray_img: np.ndarray,
    gray_base: np.ndarray,
    box: tuple[int, int, int, int],
    thresh: float,
) -> tuple[float, float, int, int] | None:
    x1, y1, x2, y2 = box
    sub_img = gray_img[y1:y2, x1:x2].astype(np.float32)
    sub_base = gray_base[y1:y2, x1:x2].astype(np.float32)
    mask = (sub_base - sub_img) > thresh if thresh > 0 else (sub_img - sub_base) > (-thresh)
    ys, xs = np.where(mask)
    if len(xs) == 0:
        return None
    ax1, ax2 = int(xs.min()) + x1, int(xs.max()) + x1
    ay1, ay2 = int(ys.min()) + y1, int(ys.max()) + y1
    return ((ax1 + ax2) / 2.0, (ay1 + ay2) / 2.0, ax2 - ax1 + 1, ay2 - ay1 + 1)


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify diagram retouch alignment & structure integrity.")
    parser.add_argument("--orig", required=True, type=Path, help="Original unedited source PNG")
    parser.add_argument("--base", required=True, type=Path, help="Cleaned base plate PNG (Layer 0)")
    parser.add_argument("--final", required=True, type=Path, help="Rendered final PNG")
    parser.add_argument("--spec", required=True, type=Path, help="JSON spec with text_regions / protected_zones / clean_zones")
    args = parser.parse_args()

    spec = json.loads(args.spec.read_text(encoding="utf-8"))
    orig = load_rgb(args.orig)
    base = load_rgb(args.base)
    final = load_rgb(args.final)

    g_orig = cv2.cvtColor(orig, cv2.COLOR_RGB2GRAY)
    g_base = cv2.cvtColor(base, cv2.COLOR_RGB2GRAY)
    g_final = cv2.cvtColor(final, cv2.COLOR_RGB2GRAY)

    failures = 0

    text_regions = spec.get("text_regions", [])
    if text_regions:
        print("=== 1. Closed-Loop Text Ink-BBox Alignment (Orig vs Final) ===")
        print(f"{'Region':<18} {'Orig (cx,cy,w,h)':<26} {'Final (cx,cy,w,h)':<26} {'dCx':>6} {'dCy':>6} {'Status'}")
        print("-" * 92)
        for item in text_regions:
            name = item["name"]
            box = tuple(item["box"])
            thresh = float(item.get("thresh", 50.0))
            tol_x = float(item.get("tol_x", 2.5))
            tol_y = float(item.get("tol_y", 2.0))
            bo = measure_ink_bbox(g_orig, g_base, box, thresh)
            bf = measure_ink_bbox(g_final, g_base, box, thresh)
            if bo is None or bf is None:
                print(f"{name:<18} orig={bo} final={bf}  FAIL (missing ink)")
                failures += 1
                continue
            dcx, dcy = bf[0] - bo[0], bf[1] - bo[1]
            ok = abs(dcx) <= tol_x and abs(dcy) <= tol_y
            status = "PASS" if ok else "FAIL"
            if not ok:
                failures += 1
            print(
                f"{name:<18} ({bo[0]:6.1f},{bo[1]:6.1f},{bo[2]:3d},{bo[3]:2d})  "
                f"({bf[0]:6.1f},{bf[1]:6.1f},{bf[2]:3d},{bf[3]:2d})  "
                f"{dcx:+6.1f} {dcy:+6.1f}  {status}"
            )

    protected_zones = spec.get("protected_zones", [])
    if protected_zones:
        print("\n=== 2. Protected Structure Integrity (Orig vs Base) ===")
        for item in protected_zones:
            name = item["name"]
            x1, y1, x2, y2 = item["box"]
            max_diff = float(item.get("max_diff", 1.0))
            diff = float(np.abs(orig[y1:y2, x1:x2].astype(np.float32) - base[y1:y2, x1:x2].astype(np.float32)).max())
            ok = diff <= max_diff
            if not ok:
                failures += 1
            print(f"  [{'PASS' if ok else 'FAIL'}] {name:<26}: max pixel diff = {diff:.1f} (limit {max_diff:.1f})")

    clean_zones = spec.get("clean_zones", [])
    if clean_zones:
        print("\n=== 3. Residual-Ink Gate (Base Cleanliness) ===")
        for item in clean_zones:
            name = item["name"]
            x1, y1, x2, y2 = item["box"]
            max_resid = float(item.get("max_resid", 16.0))
            sub = base[y1:y2, x1:x2].astype(np.float32)
            blur = cv2.GaussianBlur(sub, (15, 15), 0)
            resid = float(np.abs(sub - blur).max())
            ok = resid <= max_resid
            if not ok:
                failures += 1
            print(f"  [{'PASS' if ok else 'FAIL'}] {name:<26}: max local residual = {resid:.1f} (limit {max_resid:.1f})")

    print(f"\nSummary: {'ALL PASSED' if failures == 0 else f'{failures} CHECK(S) FAILED'}")
    return 0 if failures == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
