#!/usr/bin/env python3
"""Closed-loop pixel verification, object-whitelist gating & comparison report for diagram retouching.

Supports three complementary modes (can be combined):
1. Spec-driven retouch verification (`--spec`):
   - `text_regions`: compares ink bounding boxes of `orig` vs `final` relative to `base_clean`.
   - `protected_zones`: verifies kept structures between `orig` and `base_clean`.
   - `clean_zones`: flags residual ink halos in `base_clean`.
2. Object-whitelist boundary gate (`--diagram` + `--allow-ids`):
   - Locks all pixels outside the `bbox` of allowed component/wireRepair IDs in `diagram.json`,
     failing when non-target pixels exceed `--max-outside-diff`.
3. Visual fidelity comparison report (`--report` / `--heatmap`):
   - Computes global and per-component SSIM, PSNR, mean abs diff, and changed-pixel ratio
     between `--orig` and `--final`, plus an optional colorized difference heatmap PNG.

Usage:
  uv run --project tools/diagrams python tools/diagrams/verify-retouch.py \
    --orig <orig.png> --final <final.png> --diagram <diagram.json> \
    --report <comparison-report.md> --heatmap <diff-heatmap.png>
"""

from __future__ import annotations

import argparse
import datetime
import json
import math
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image


def load_rgb(path: Path) -> np.ndarray:
    return np.array(Image.open(path).convert("RGB"))


def save_rgb(arr: np.ndarray, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr).save(path)


def compute_ssim(gray_a: np.ndarray, gray_b: np.ndarray) -> float:
    """Standard luminance SSIM (Wang et al. 2004) via OpenCV Gaussian window."""
    a = gray_a.astype(np.float64)
    b = gray_b.astype(np.float64)
    c1 = (0.01 * 255.0) ** 2
    c2 = (0.03 * 255.0) ** 2
    mu1 = cv2.GaussianBlur(a, (11, 11), 1.5)
    mu2 = cv2.GaussianBlur(b, (11, 11), 1.5)
    mu1_sq = mu1 * mu1
    mu2_sq = mu2 * mu2
    mu1_mu2 = mu1 * mu2
    sigma1_sq = cv2.GaussianBlur(a * a, (11, 11), 1.5) - mu1_sq
    sigma2_sq = cv2.GaussianBlur(b * b, (11, 11), 1.5) - mu2_sq
    sigma12 = cv2.GaussianBlur(a * b, (11, 11), 1.5) - mu1_mu2
    num = (2.0 * mu1_mu2 + c1) * (2.0 * sigma12 + c2)
    den = (mu1_sq + mu2_sq + c1) * (sigma1_sq + sigma2_sq + c2)
    return float(np.mean(num / np.maximum(den, 1e-12)))


def compute_psnr(rgb_a: np.ndarray, rgb_b: np.ndarray) -> float:
    mse = float(np.mean((rgb_a.astype(np.float64) - rgb_b.astype(np.float64)) ** 2))
    if mse <= 1e-12:
        return float("inf")
    return 10.0 * math.log10((255.0 * 255.0) / mse)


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


def render_heatmap(orig: np.ndarray, final: np.ndarray, out_path: Path) -> None:
    diff_mag = np.max(np.abs(orig.astype(np.float32) - final.astype(np.float32)), axis=2)
    scaled = np.clip(diff_mag * 4.0, 0, 255).astype(np.uint8)
    heat_bgr = cv2.applyColorMap(scaled, cv2.COLORMAP_INFERNO)
    heat_rgb = cv2.cvtColor(heat_bgr, cv2.COLOR_BGR2RGB)
    gray_bg = cv2.cvtColor(final, cv2.COLOR_RGB2GRAY)
    bg_rgb = np.stack([gray_bg, gray_bg, gray_bg], axis=2).astype(np.float32) * 0.45
    alpha = np.clip(diff_mag / 25.0, 0.0, 0.88)[..., None]
    blended = np.clip(bg_rgb * (1.0 - alpha) + heat_rgb.astype(np.float32) * alpha, 0, 255).astype(np.uint8)
    save_rgb(blended, out_path)


def run_whitelist_gate(
    orig: np.ndarray,
    final: np.ndarray,
    diagram: dict,
    allow_ids: list[str],
    pad: int,
    max_outside_diff: float,
) -> tuple[bool, dict]:
    h, w = orig.shape[:2]
    allowed_mask = np.zeros((h, w), dtype=bool)
    lookup: dict[str, list[int]] = {}
    for c in diagram.get("components", []):
        lookup[c["id"]] = c["bbox"]
    for wr in diagram.get("wireRepairs", []):
        lookup[wr["id"]] = wr["bbox"]

    missing = [cid for cid in allow_ids if cid not in lookup]
    if missing:
        return False, {"error": f"Unknown object ID(s) in --allow-ids: {missing}"}

    for cid in allow_ids:
        x1, y1, x2, y2 = lookup[cid]
        allowed_mask[max(0, y1 - pad):min(h, y2 + pad), max(0, x1 - pad):min(w, x2 + pad)] = True

    diff = np.max(np.abs(orig.astype(np.float32) - final.astype(np.float32)), axis=2)
    outside = np.where(~allowed_mask, diff, 0.0)
    worst_diff = float(outside.max())
    outside_changed = int(np.sum(outside > max_outside_diff))
    wy, wx = np.unravel_index(int(np.argmax(outside)), outside.shape)
    passed = outside_changed == 0
    return passed, {
        "allow_ids": allow_ids,
        "pad": pad,
        "max_outside_diff_limit": max_outside_diff,
        "worst_outside_diff": round(worst_diff, 2),
        "worst_xy": [int(wx), int(wy)],
        "outside_changed_pixels": outside_changed,
        "passed": passed,
    }


def write_comparison_report(
    report_path: Path,
    orig_path: Path,
    final_path: Path,
    orig: np.ndarray,
    final: np.ndarray,
    diagram: dict | None,
    whitelist_info: dict | None,
    heatmap_path: Path | None,
) -> None:
    g_orig = cv2.cvtColor(orig, cv2.COLOR_RGB2GRAY)
    g_final = cv2.cvtColor(final, cv2.COLOR_RGB2GRAY)
    ssim_val = compute_ssim(g_orig, g_final)
    psnr_val = compute_psnr(orig, final)
    diff_rgb = np.abs(orig.astype(np.float32) - final.astype(np.float32))
    mean_diff = float(diff_rgb.mean())
    max_diff_px = np.max(diff_rgb, axis=2)
    changed_pct = float(np.mean(max_diff_px > 5.0) * 100.0)
    h, w = final.shape[:2]
    now = datetime.datetime.now().astimezone().isoformat(timespec="seconds")

    lines = [
        f"# 视觉保真度对比报告 — {diagram['title'] if diagram else final_path.stem}",
        "",
        f"- **生成时间**: `{now}`",
        f"- **基线原图**: `{orig_path.name}` ({orig.shape[1]}×{orig.shape[0]})",
        f"- **当前定稿**: `{final_path.name}` ({w}×{h})",
    ]
    if heatmap_path:
        lines.append(f"- **差异热力图**: `{heatmap_path.name}`")
    lines += [
        "",
        "## 1. 全局保真度指标",
        "",
        "| 指标 | 数值 | 说明 |",
        "| :--- | ---: | :--- |",
        f"| **全局 SSIM** | `{ssim_val:.4f}` | 结构相似度（1.0 为完全一致；含 4×SSAA 超分与文字矢量精修） |",
        f"| **全局 PSNR** | `{'∞' if math.isinf(psnr_val) else f'{psnr_val:.2f} dB'}` | 峰值信噪比 |",
        f"| **平均像素差 (MAE)** | `{mean_diff:.2f} / 255` | 全图三通道平均绝对差 |",
        f"| **显著变更像素占比 (Δ>5)** | `{changed_pct:.2f}%` | 包含超分锐化、去噪及定向精修区域 |",
        "",
    ]

    if whitelist_info is not None:
        lines += [
            "## 2. 对象白名单越界检测",
            "",
            f"- **允许修改对象**: `{', '.join(whitelist_info.get('allow_ids', []))}` (pad={whitelist_info.get('pad', 0)} px)",
            f"- **结论**: `{'PASS' if whitelist_info.get('passed') else 'FAIL'}`",
            f"- **非目标区最大像素差**: `{whitelist_info.get('worst_outside_diff')}` @ `{whitelist_info.get('worst_xy')}`（阈值 `{whitelist_info.get('max_outside_diff_limit')}`）",
            f"- **非目标区越界像素数**: `{whitelist_info.get('outside_changed_pixels')}`",
            "",
        ]

    if diagram is not None:
        lines += [
            "## 3. 分器材局部保真度明细",
            "",
            "| 器材 ID | 名称 | 局部 SSIM | 平均差 | Δ>5 像素占比 | 核验状态 |",
            "| :--- | :--- | ---: | ---: | ---: | :--- |",
        ]
        for c in diagram.get("components", []):
            x1, y1, x2, y2 = c["bbox"]
            sub_o = g_orig[y1:y2, x1:x2]
            sub_f = g_final[y1:y2, x1:x2]
            c_ssim = compute_ssim(sub_o, sub_f)
            c_mae = float(diff_rgb[y1:y2, x1:x2].mean())
            c_chg = float(np.mean(max_diff_px[y1:y2, x1:x2] > 5.0) * 100.0)
            lines.append(
                f"| `{c['id']}` | {c['name']} | `{c_ssim:.4f}` | `{c_mae:.2f}` | `{c_chg:.1f}%` | `{c['verificationStatus']}` |"
            )
        lines.append("")

    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text("\n".join(lines), encoding="utf-8", newline="\n")


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify diagram retouch alignment, whitelist bounds & fidelity report.")
    parser.add_argument("--orig", required=True, type=Path, help="Original/baseline PNG")
    parser.add_argument("--base", type=Path, help="Cleaned base plate PNG (Layer 0; required when --spec is used)")
    parser.add_argument("--final", required=True, type=Path, help="Rendered final PNG")
    parser.add_argument("--spec", type=Path, help="Optional JSON spec with text_regions / protected_zones / clean_zones")
    parser.add_argument("--diagram", type=Path, help="Optional diagram.json for object-whitelist gating & per-component report")
    parser.add_argument("--allow-ids", help="Comma-separated allowed component/wireRepair IDs for strict whitelist gate")
    parser.add_argument("--pad", type=int, default=4, help="Padding pixels around allowed bboxes (default: 4)")
    parser.add_argument("--max-outside-diff", type=float, default=2.0, help="Max allowed RGB diff outside whitelist (default: 2.0)")
    parser.add_argument("--report", type=Path, help="Output Markdown comparison report path")
    parser.add_argument("--heatmap", type=Path, help="Optional output colorized difference heatmap PNG path")
    args = parser.parse_args()

    orig = load_rgb(args.orig)
    final = load_rgb(args.final)
    if orig.shape != final.shape:
        print(f"ERROR: shape mismatch orig={orig.shape} vs final={final.shape}", file=sys.stderr)
        return 2

    diagram = json.loads(args.diagram.read_text(encoding="utf-8")) if args.diagram else None
    failures = 0

    if args.spec:
        if not args.base:
            print("ERROR: --base is required when --spec is specified", file=sys.stderr)
            return 2
        spec = json.loads(args.spec.read_text(encoding="utf-8"))
        base = load_rgb(args.base)
        g_orig = cv2.cvtColor(orig, cv2.COLOR_RGB2GRAY)
        g_base = cv2.cvtColor(base, cv2.COLOR_RGB2GRAY)
        g_final = cv2.cvtColor(final, cv2.COLOR_RGB2GRAY)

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
                if not ok:
                    failures += 1
                print(
                    f"{name:<18} ({bo[0]:6.1f},{bo[1]:6.1f},{bo[2]:3d},{bo[3]:2d})  "
                    f"({bf[0]:6.1f},{bf[1]:6.1f},{bf[2]:3d},{bf[3]:2d})  "
                    f"{dcx:+6.1f} {dcy:+6.1f}  {'PASS' if ok else 'FAIL'}"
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

    whitelist_info = None
    if args.allow_ids:
        if not diagram:
            print("ERROR: --diagram is required when --allow-ids is specified", file=sys.stderr)
            return 2
        allow_list = [s.strip() for s in args.allow_ids.split(",") if s.strip()]
        ok, whitelist_info = run_whitelist_gate(orig, final, diagram, allow_list, args.pad, args.max_outside_diff)
        print("\n=== Object-Whitelist Boundary Gate ===")
        if "error" in whitelist_info:
            print(f"  [FAIL] {whitelist_info['error']}", file=sys.stderr)
            failures += 1
        else:
            status = "PASS" if ok else "FAIL"
            if not ok:
                failures += 1
            print(
                f"  [{status}] allow={allow_list} | outside_changed={whitelist_info['outside_changed_pixels']} "
                f"| worst_diff={whitelist_info['worst_outside_diff']} @ {whitelist_info['worst_xy']} "
                f"(limit {args.max_outside_diff})"
            )

    if args.heatmap:
        render_heatmap(orig, final, args.heatmap)
        print(f"Heatmap -> {args.heatmap}")

    if args.report:
        write_comparison_report(args.report, args.orig, args.final, orig, final, diagram, whitelist_info, args.heatmap)
        print(f"Comparison report -> {args.report}")

    print(f"\nSummary: {'ALL PASSED' if failures == 0 else f'{failures} CHECK(S) FAILED'}")
    return 0 if failures == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
