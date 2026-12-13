#!/usr/bin/env python3
"""Structure-locked texture, micro-contrast, and Vulkan GPU upscale helper for diagram retouching.

Preserves exact component geometry, wiring topology, and alpha channels while improving
surface realism and sharpness. Safe for Windows Unicode paths.

Run inside the locked tools/diagrams environment:
  uv run --project tools/diagrams python tools/diagrams/enhance-texture.py {micro-detail|upscale} ...
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import tempfile

import cv2
import numpy as np
from PIL import Image

UPSCAYL_BIN = r'C:\Program Files\Upscayl\resources\bin\upscayl-bin.exe'
UPSCAYL_MODELS = r'C:\Program Files\Upscayl\resources\models'


def load_rgba_or_rgb(path: str) -> tuple[np.ndarray, np.ndarray | None]:
    """Load an image via PIL (Unicode-safe) and return (BGR uint8, optional alpha uint8)."""
    img = Image.open(path)
    if img.mode == 'RGBA':
        arr = np.array(img)
        bgr = cv2.cvtColor(arr[:, :, :3], cv2.COLOR_RGB2BGR)
        alpha = arr[:, :, 3]
        return bgr, alpha
    rgb = img.convert('RGB')
    bgr = cv2.cvtColor(np.array(rgb), cv2.COLOR_RGB2BGR)
    return bgr, None


def save_bgr_with_alpha(path: str, bgr: np.ndarray, alpha: np.ndarray | None) -> None:
    """Save BGR (+ optional alpha) using PIL (Unicode-safe)."""
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    if alpha is not None:
        rgba = np.dstack([rgb, alpha])
        Image.fromarray(rgba, mode='RGBA').save(path)
    else:
        Image.fromarray(rgb, mode='RGB').save(path)


def enhance_micro_detail(
    src: str,
    dst: str,
    clahe_clip: float = 1.6,
    clahe_strength: float = 0.55,
    fine_amount: float = 0.35,
    depth_amount: float = 0.18,
) -> None:
    """Enhance surface micro-texture and local lighting depth on luminance only (zero topology shift)."""
    bgr, alpha = load_rgba_or_rgb(src)

    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB)
    l_chan, a_chan, b_chan = cv2.split(lab)

    # 1. Luminance-only CLAHE for subtle local micro-contrast without shifting wire colors
    clahe = cv2.createCLAHE(clipLimit=clahe_clip, tileGridSize=(8, 8))
    l_clahe = clahe.apply(l_chan)
    l_blend = cv2.addWeighted(l_chan, 1.0 - clahe_strength, l_clahe, clahe_strength, 0)

    # 2. Multi-scale high-pass detail boost (fine surface grain + bezel/hardware depth)
    l_f = l_blend.astype(np.float32)
    blur_fine = cv2.GaussianBlur(l_f, (0, 0), sigmaX=1.2)
    blur_depth = cv2.GaussianBlur(l_f, (0, 0), sigmaX=4.0)

    detail_fine = l_f - blur_fine
    detail_depth = blur_fine - blur_depth

    l_out = np.clip(l_f + fine_amount * detail_fine + depth_amount * detail_depth, 0, 255).astype(np.uint8)

    merged_lab = cv2.merge([l_out, a_chan, b_chan])
    out_bgr = cv2.cvtColor(merged_lab, cv2.COLOR_LAB2BGR)
    save_bgr_with_alpha(dst, out_bgr, alpha)
    print(f'Enhanced micro-detail -> {dst}')


def run_upscayl(
    src: str,
    dst: str,
    model: str = 'high-fidelity-4x',
    target_scale: float = 4.0,
    gpu_id: str = '0',
) -> None:
    """Run Upscayl Vulkan CLI via ASCII temp staging to support Windows Unicode paths."""
    if not os.path.exists(UPSCAYL_BIN):
        raise FileNotFoundError(f'upscayl-bin.exe not found at {UPSCAYL_BIN}')

    with tempfile.TemporaryDirectory(prefix='pvl_upscale_') as tmpdir:
        tmp_in = os.path.join(tmpdir, 'in.png')
        tmp_out = os.path.join(tmpdir, 'out.png')

        # Normalize to PNG in ASCII temp dir
        Image.open(src).save(tmp_in)

        cmd = [
            UPSCAYL_BIN,
            '-i', tmp_in,
            '-o', tmp_out,
            '-m', UPSCAYL_MODELS,
            '-n', model,
            '-s', '4',
            '-g', gpu_id,
            '-f', 'png',
        ]
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0 or not os.path.exists(tmp_out):
            raise RuntimeError(f'upscayl-bin failed ({res.returncode}): {res.stderr.strip() or res.stdout.strip()}')

        os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
        if target_scale != 4.0:
            src_w, src_h = Image.open(tmp_in).size
            new_size = (max(1, round(src_w * target_scale)), max(1, round(src_h * target_scale)))
            Image.open(tmp_out).resize(new_size, Image.Resampling.LANCZOS).save(dst)
        else:
            shutil.copyfile(tmp_out, dst)

    print(f'Upscaled ({model}, {target_scale}x) -> {dst}')


def main() -> int:
    parser = argparse.ArgumentParser(description='Structure-locked diagram texture & upscale enhancer.')
    sub = parser.add_subparsers(dest='cmd', required=True)

    p_micro = sub.add_parser('micro-detail', help='Zero-hallucination luminance micro-texture & depth boost')
    p_micro.add_argument('--src', required=True, help='Input image path')
    p_micro.add_argument('--dst', required=True, help='Output image path')
    p_micro.add_argument('--clahe-clip', type=float, default=1.6, help='CLAHE clip limit (default: 1.6)')
    p_micro.add_argument('--clahe-strength', type=float, default=0.55, help='CLAHE blend weight 0..1 (default: 0.55)')
    p_micro.add_argument('--fine', type=float, default=0.35, help='Fine texture boost (default: 0.35)')
    p_micro.add_argument('--depth', type=float, default=0.18, help='Local shadow/bezel depth boost (default: 0.18)')

    p_up = sub.add_parser('upscale', help='Vulkan GPU 4x upscale via Upscayl (Unicode-safe)')
    p_up.add_argument('--src', required=True, help='Input image path')
    p_up.add_argument('--dst', required=True, help='Output image path')
    p_up.add_argument('--model', default='high-fidelity-4x', help='Model name in Upscayl models dir (default: high-fidelity-4x; also remacri-4x, digital-art-4x)')
    p_up.add_argument('--target-scale', type=float, default=4.0, help='Final scale factor, e.g. 2 or 4 (default: 4.0)')
    p_up.add_argument('--gpu-id', default='0', help='Vulkan GPU index (default: 0)')

    args = parser.parse_args()
    if args.cmd == 'micro-detail':
        enhance_micro_detail(
            args.src,
            args.dst,
            clahe_clip=args.clahe_clip,
            clahe_strength=args.clahe_strength,
            fine_amount=args.fine,
            depth_amount=args.depth,
        )
    elif args.cmd == 'upscale':
        run_upscayl(
            args.src,
            args.dst,
            model=args.model,
            target_scale=args.target_scale,
            gpu_id=args.gpu_id,
        )
    return 0


if __name__ == '__main__':
    sys.exit(main())
