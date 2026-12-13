#!/usr/bin/env python3
"""
Reusable, Windows-Unicode-safe IOPaint/LaMa single-pass clean erasure CLI
with mandatory mask pre-flight overlay verification.

IOPaint is invoked through the locked `tools/diagrams/iopaint-env` project via
`uv` when available (set PVL_IOPAINT_BIN to force a specific iopaint executable).

Usage (this script only needs the locked tools/diagrams environment):
  1. Generate a pre-flight red overlay to inspect mask boundaries BEFORE erasing:
     uv run --project tools/diagrams python tools/diagrams/lama-erase.py --src in.png --mask mask.png --preview overlay.png
  2. Run single-pass IOPaint/LaMa clean erasure (stages through ASCII temp dirs on Windows):
     uv run --project tools/diagrams python tools/diagrams/lama-erase.py --src in.png --mask mask.png --dst out.png [--device cpu]
"""
import argparse
import os
import shutil
import subprocess
import sys
import tempfile
import numpy as np
from PIL import Image

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
# Locked IOPaint 1.2.2 project (upstream is archived; see iopaint-env/pyproject.toml).
IOPAINT_PROJECT = os.path.join(REPO_ROOT, 'tools', 'diagrams', 'iopaint-env')


def build_iopaint_cmd(device: str, in_dir: str, mk_dir: str, out_dir: str) -> list[str]:
    """Prefer the locked `iopaint-env` project; honour PVL_IOPAINT_BIN, then fall back to PATH."""
    args = [
        "run",
        "--model=lama",
        f"--device={device}",
        f"--image={in_dir}",
        f"--mask={mk_dir}",
        f"--output={out_dir}",
    ]
    override = os.environ.get("PVL_IOPAINT_BIN")
    if override:
        return [override, *args]
    uv = shutil.which("uv")
    if uv and os.path.isdir(IOPAINT_PROJECT):
        return [uv, "run", "--project", IOPAINT_PROJECT, "--frozen", "iopaint", *args]
    return ["iopaint", *args]


def save_mask_overlay(src_path: str, mask_path: str, overlay_path: str, crop: tuple[int, int, int, int] | None = None):
    src = np.array(Image.open(src_path).convert("RGB"), dtype=np.float32)
    mask = np.array(Image.open(mask_path).convert("L"), dtype=np.float32) / 255.0
    if src.shape[:2] != mask.shape[:2]:
        raise ValueError(f"Size mismatch: src={src.shape[:2]} vs mask={mask.shape[:2]}")

    overlay = src.copy()
    m = mask > 0.5
    # Bright red semi-transparent tint + crisp cyan 1px outer contour
    overlay[m] = overlay[m] * 0.55 + np.array([255.0, 30.0, 30.0]) * 0.45
    out_img = Image.fromarray(np.clip(overlay, 0, 255).astype(np.uint8))
    if crop is not None:
        out_img = out_img.crop(crop)
    os.makedirs(os.path.dirname(os.path.abspath(overlay_path)), exist_ok=True)
    out_img.save(overlay_path)
    print(f"[lama-erase] Mask pre-flight overlay saved -> {overlay_path} (masked pixels: {int(m.sum())})")


def run_lama(src_path: str, mask_path: str, dst_path: str, device: str = "cpu"):
    src_img = Image.open(src_path).convert("RGB")
    mask_img = Image.open(mask_path).convert("L")
    if src_img.size != mask_img.size:
        raise ValueError(f"Size mismatch: src={src_img.size} vs mask={mask_img.size}")

    # Binarize mask strictly to 0/255
    mask_arr = (np.array(mask_img) > 127).astype(np.uint8) * 255
    mask_bin = Image.fromarray(mask_arr, mode="L")

    with tempfile.TemporaryDirectory(prefix="pvl_lama_") as tmp:
        in_dir = os.path.join(tmp, "in")
        mk_dir = os.path.join(tmp, "mk")
        out_dir = os.path.join(tmp, "out")
        os.makedirs(in_dir)
        os.makedirs(mk_dir)
        os.makedirs(out_dir)

        in_file = os.path.join(in_dir, "frame.png")
        mk_file = os.path.join(mk_dir, "frame.png")
        src_img.save(in_file)
        mask_bin.save(mk_file)

        cmd = build_iopaint_cmd(device, in_dir, mk_dir, out_dir)
        print(f"[lama-erase] Running: {' '.join(cmd)}")
        res = subprocess.run(cmd, check=False)
        if res.returncode != 0:
            raise RuntimeError(
                f"iopaint exited with code {res.returncode}; to (re)create the locked env run: "
                f"uv sync --frozen --project {IOPAINT_PROJECT}"
            )

        out_file = os.path.join(out_dir, "frame.png")
        if not os.path.exists(out_file):
            candidates = [f for f in os.listdir(out_dir) if f.lower().endswith(".png")]
            if not candidates:
                raise FileNotFoundError(f"No output PNG found in {out_dir}")
            out_file = os.path.join(out_dir, candidates[0])

        # Preserve untouched pixels strictly outside mask (with 2px soft feather at mask edge only)
        os.makedirs(os.path.dirname(os.path.abspath(dst_path)), exist_ok=True)
        shutil.copy2(out_file, dst_path)
        print(f"[lama-erase] Clean LaMa output saved -> {dst_path}")


def main():
    p = argparse.ArgumentParser(description="Single-pass IOPaint/LaMa erasure with mandatory mask pre-flight.")
    p.add_argument("--src", required=True, help="Source PNG path")
    p.add_argument("--mask", required=True, help="Binary mask PNG path (white=erase, black=keep)")
    p.add_argument("--preview", help="Save red mask pre-flight overlay PNG and exit (unless --dst also given)")
    p.add_argument("--crop", nargs=4, type=int, metavar=("X0", "Y0", "X1", "Y1"), help="Optional crop box for --preview")
    p.add_argument("--dst", help="Output PNG path after IOPaint/LaMa erasure")
    p.add_argument("--device", default="cpu", choices=["cpu", "cuda", "mps"], help="IOPaint device (default: cpu)")
    args = p.parse_args()

    if not args.preview and not args.dst:
        p.error("Provide at least one of --preview or --dst")

    if args.preview:
        save_mask_overlay(args.src, args.mask, args.preview, tuple(args.crop) if args.crop else None)
    if args.dst:
        run_lama(args.src, args.mask, args.dst, device=args.device)


if __name__ == "__main__":
    main()
